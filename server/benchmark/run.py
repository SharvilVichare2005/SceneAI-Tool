"""Run from server with python -m benchmark.run. No network or downloads."""
import hashlib
import json
import os
from importlib.metadata import distribution, version
from pathlib import Path
from statistics import mean, median
from time import perf_counter

from evaluation import Region

ROOT = Path(__file__).resolve().parent
# v1 visible extents in original pixel coordinates, manually marked.
BUS = [("bus", 2, 229, 808, 732), ("person", 47, 398, 246, 902),
       ("person", 222, 407, 344, 860), ("person", 0, 555, 79, 873),
       ("person", 669, 391, 810, 878)]
SIDELINE = [("person", 115, 201, 1154, 720), ("person", 748, 42, 1140, 720)]


def verify(path, digest):
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Unexpected v1 input: {path}")


def cases():
    import cv2
    import numpy as np

    assets = distribution("ultralytics").locate_file("ultralytics/assets")
    verify(assets / "bus.jpg", "c02019c4979c191eb739ddd944445ef408dad5679acab6fd520ef9d434bfbc63")
    verify(assets / "zidane.jpg", "16d73869e3267a7d4ed00de8e860833bd1657c1b252e94c0c348277adc7b6edb")
    bus = cv2.imread(str(assets / "bus.jpg"))
    side = cv2.imread(str(assets / "zidane.jpg"))
    yield "street", bus, BUS, ""
    yield "low_light", cv2.convertScaleAbs(bus, alpha=0.16), BUS, ""
    yield "blur", cv2.GaussianBlur(bus, (45, 45), 10), BUS, ""
    small = np.full_like(bus, 110)
    small[500:554, 350:391] = cv2.resize(bus, (41, 54), interpolation=cv2.INTER_AREA)
    yield "small", small, [(label, 350+x*41/810, 500+y/20, 350+r*41/810, 500+b/20)
                           for label, x, y, r, b in BUS], ""
    crowd = np.tile(bus, (2, 2, 1))
    yield "crowd", crowd, [(label, x+i, y+j, r+i, b+j) for i in (0, 810)
                           for j in (0, 1080) for label, x, y, r, b in BUS], ""
    yield "sideline", side, SIDELINE, ""
    yield "absent_bus", side, [], "bus"
    yield "absent_person", bus[:200].copy(), [], "person"


def score(frames, label, threshold):
    remaining = [[box for box in truth if box.label == label] for truth, _ in frames]
    count = sum(map(len, remaining))
    ranked = [(i, box) for i, (_, preds) in enumerate(frames) for box in preds
              if box.label == label]
    ranked.sort(key=lambda pair: pair[1].confidence, reverse=True)
    hits = 0
    curve = []
    for rank, (i, pred) in enumerate(ranked, 1):
        best = max(remaining[i], key=pred.overlap, default=None)
        if best and pred.overlap(best) >= threshold:
            remaining[i].remove(best)
            hits += 1
            curve.append((hits, hits / rank))
    ap = mean(max((p for h, p in curve if h*100 >= t*count), default=0)
              for t in range(101)) if count else None
    return dict(truth=count, predictions=len(ranked), tp=hits, ap=ap,
                precision=hits/max(len(ranked), 1), recall=hits/max(count, 1),
                f1=2*hits/max(count+len(ranked), 1))


def sweep(frames):
    # Re-score the returned detections without tuning on the test images.
    table = {}
    for label in ("person", "bus"):
        rows = []
        for threshold in (.15, .2, .25, .3, .4, .5, .6, .7, .8, .9):
            selected = [(truth, [b for b in predictions if b.confidence >= threshold])
                        for truth, predictions in frames]
            row = score(selected, label, .5)
            rows.append(dict(threshold=threshold, precision=row["precision"],
                             recall=row["recall"], f1=row["f1"]))
        best = max(rows, key=lambda row: (row["f1"], -abs(row["threshold"]-.2)))
        table[label] = dict(candidate=best["threshold"], results=rows)
    return table


def run(verifier=None):
    os.chdir(ROOT.parent)
    os.environ.update(CUDA_VISIBLE_DEVICES="-1", YOLO_MODEL="yolo26n", YOLO_OFFLINE="true")
    if Path("yolo26n.onnx").exists():
        raise RuntimeError("v1 requires PT without an ONNX override")
    verify(Path("yolo26n.pt"), "9b09cc8bf347f0fc8a5f7657480587f25db09b34bf33b0652110fb03a8ad4fef")
    from models import ModelManager

    detector = ModelManager()
    samples = list(cases())
    warm, _ = detector.detect(samples[0][1], conf=0.15)
    if verifier:
        verifier(detector, samples[0][1], "", warm)
    frames, details = [], {}
    for name, image, boxes, query in samples:
        height, width = image.shape[:2]
        truth = [Region(label=k, x_min=x/width, y_min=y/height, x_max=r/width, y_max=b/height)
                 for k, x, y, r, b in boxes]
        start = perf_counter()
        raw, _ = detector.detect(image, class_name=query, conf=0.15)
        if verifier:
            raw = verifier(detector, image, query, raw)
        elapsed = round(1000*(perf_counter()-start), 2)
        preds = [Region(**{**box, "label": query or box["label"]}) for box in raw
                 if query or box["label"] in ("person", "bus")]
        frames.append((truth, preds))
        details[name] = dict(query=query, truth=len(truth), predictions=len(preds),
                             tp50=sum(score(frames[-1:], k, .5)["tp"] for k in ("person", "bus")),
                             latency_ms=elapsed)
    classes = {}
    for k in ("person", "bus"):
        metrics = score(frames, k, .5)
        metrics["ap50"] = metrics.pop("ap")
        metrics["ap50_95"] = mean(score(frames, k, t/100)["ap"] for t in range(50, 96, 5))
        classes[k] = metrics
    report = dict(suite="v1", model="yolo26n.pt", device="cpu", requested_conf=0.15,
                  packages={p: version(p) for p in ("ultralytics", "torch", "numpy", "opencv-python")},
                  mAP50=mean(c["ap50"] for c in classes.values()),
                  mAP50_95=mean(c["ap50_95"] for c in classes.values()),
                  median_ms=median(c["latency_ms"] for c in details.values()),
                  classes=classes, cases=details)
    if verifier:
        report["verifier"] = "yolo26n-seg.pt"
        report["stage"] = "confidence below 0.5 triggers full-frame verification"
    else:
        (ROOT / "thresholds.json").write_text(json.dumps(sweep(frames), indent=2)+"\n")
    output = json.dumps(report, indent=2)
    (ROOT / ("ablation.json" if verifier else "latest.json")).write_text(output+"\n", encoding="utf-8")
    print(output)


if __name__ == "__main__":
    run()

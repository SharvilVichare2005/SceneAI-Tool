"""Optional CPU verification with installed weights only."""
from pathlib import Path
from evaluation import Region
from matching import matches, parse


def available():
    return all(any(Path(name + ext).is_file() for ext in (".pt", ".onnx"))
               for name in ("yolo26n", "yolo26n-seg"))


def auto_detect(manager, image, query, conf):
    query = query.strip().lower()
    boxes, _ = manager.detect(image, query, conf, "yolo26n")
    # A box-only second pass cannot confirm a requested colour.
    if parse(query)[1]:
        return fuse(boxes, [])
    return recheck(manager, image, query, boxes, conf)


def fuse(primary, secondary):
    """Equal source weights because the two scores are not cross-calibrated."""
    remaining = list(secondary)
    output = []
    for first in sorted(primary, key=lambda b: -b["confidence"]):
        row = dict(first, sources=["yolo26n"], status="uncertain")
        output.append(row)
        box = Region(**first)
        candidates = [(box.overlap(Region(**b)), i) for i, b in enumerate(remaining)
                      if b["label"] == box.label]
        overlap, index = max(candidates, default=(0, -1))
        if overlap < .5:
            continue
        other = remaining.pop(index)
        for key in ("x_min", "x_max", "y_min", "y_max"):
            row[key] = (first[key] + other[key]) / 2
        row["sources"].append("yolo26n-seg")
        row["status"] = "confirmed"
    return output


def recheck(detector, image, query, primary, conf=.15):
    if not any(b["confidence"] < .5 for b in primary):
        return fuse(primary, [])
    result = detector._load_seg("yolo26n")(image, conf=conf, verbose=False)[0]
    secondary = []
    for b in result.boxes:
        label = result.names[int(b.cls.item())]
        if not matches(label, parse(query)[0]):
            continue
        x, y, r, bottom = b.xyxyn[0].tolist()
        secondary.append(dict(label=f"{label} ({query})" if query and query != 'all' else label,
                              x_min=x, y_min=y, x_max=r, y_max=bottom))
    return fuse(primary, secondary)

"""
Model manager: lazy-loaded singletons for YOLO (detect + segment) and
BLIP (caption + VQA). All inference runs on CPU.

  - YOLOv8 / YOLO11      -> /detect, /point   (closed-set, COCO 80 classes)
  - <model>-seg          -> /segment          (closed-set, COCO 80 classes)
  - BLIP caption         -> /caption          (image -> text, NLP generation)
  - BLIP-VQA             -> /query            (image + question -> answer, NLP)

The detection model is hot-swappable at runtime via POST /model (no restart
needed). Default is YOLOv8s (balanced). For the highest accuracy on arbitrary
images pick "yolov8x" or "yolo11x"; for speed pick "yolov8n". Set the
YOLO_MODEL env var to change the default before startup. Weights download
automatically on first use (ultralytics & HuggingFace).

NOTE: ultralytics assumes numpy inputs are BGR and flips them to RGB
internally (engine/predictor.py preprocess). We therefore pass BGR arrays
here so the model sees the correct colors.
"""

import os
import threading

import numpy as np

from collections import OrderedDict
from matching import matches, parse, score_color_crop, merge


class LockedModel:
    def __init__(self, model):
        self.model = model
        self.lock = threading.Lock()

    @property
    def names(self):
        with self.lock:
            return self.model.names

    def __call__(self, *args, **kwargs):
        with self.lock:
            kwargs.setdefault("device", "cpu")
            return self.model(*args, **kwargs)


DETECT_MODELS = [
    "yolov8n",
    "yolov8s",
    "yolov8m",
    "yolov8l",
    "yolov8x",
    "yolo11n",
    "yolo11s",
    "yolo11m",
    "yolo11l",
    "yolo11x",
    *("yolo26" + size for size in "nsmlx"),
]


class ModelManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._detect_model = os.environ.get("YOLO_MODEL", "yolov8s").strip().lower()
        if self._detect_model not in DETECT_MODELS:
            self._detect_model = "yolov8s"
        self._cache = OrderedDict()
        self._cap_proc = None
        self._cap_model = None
        self._vqa_proc = None
        self._vqa_model = None

    # -- loaders ------------------------------------------------------------
    def _load(self, requested, suffix):
        with self._lock:
            key = str(requested or "").strip().lower()
            name = (key if key in DETECT_MODELS else self._detect_model) + suffix
            if key == "onnx" and not suffix:
                name = "exports/yolo26n"
            if name not in self._cache:
                from ultralytics import YOLO
                path = name + (".onnx" if os.path.isfile(name + ".onnx") else ".pt")
                if key == "onnx" and not suffix:
                    if not os.path.isfile(name + ".onnx"):
                        raise FileNotFoundError("ONNX export not installed")
                    self._cache[name] = LockedModel(YOLO(path, task="detect"))
                else:
                    self._cache[name] = LockedModel(YOLO(path))
                if len(self._cache) > 3:
                    self._cache.popitem(last=False)
            self._cache.move_to_end(name)
            return self._cache[name]

    def _load_detect(self, model=None):
        return self._load(model, "")

    def _load_seg(self, model=None):
        return self._load(model, "-seg")

    def _load_caption(self):
        if self._cap_model is None:
            with self._lock:
                if self._cap_model is None:
                    from transformers import (
                        BlipProcessor,
                        BlipForConditionalGeneration,
                    )
                    print("[models] loading BLIP caption ...")
                    self._cap_proc = BlipProcessor.from_pretrained(
                        "Salesforce/blip-image-captioning-base"
                    )
                    self._cap_model = BlipForConditionalGeneration.from_pretrained(
                        "Salesforce/blip-image-captioning-base"
                    )
        return self._cap_proc, self._cap_model

    def _load_vqa(self):
        if self._vqa_model is None:
            with self._lock:
                if self._vqa_model is None:
                    from transformers import BlipProcessor, BlipForQuestionAnswering
                    print("[models] loading BLIP-VQA ...")
                    self._vqa_proc = BlipProcessor.from_pretrained(
                        "Salesforce/blip-vqa-base"
                    )
                    self._vqa_model = BlipForQuestionAnswering.from_pretrained(
                        "Salesforce/blip-vqa-base"
                    )
        return self._vqa_proc, self._vqa_model

    # -- model switching ----------------------------------------------------
    @property
    def _seg_model(self):
        return self._detect_model + "-seg"

    def set_model(self, model):
        """Hot-swap the detection (+ segment) model at runtime. No restart."""
        model = str(model).strip().lower()
        if model not in DETECT_MODELS:
            raise ValueError(
                f"Unknown model '{model}'. Options: {', '.join(DETECT_MODELS)}"
            )
        if model != self._detect_model:
            with self._lock:
                self._detect_model = model
        return self.model_info()

    def model_info(self):
        return {
            "model": self._detect_model,
            "seg_model": self._detect_model + "-seg",
            "options": list(DETECT_MODELS),
        }

    # -- public API ---------------------------------------------------------
    def coco_names(self):
        return self._load_detect().names

    def detect(self, img_np, class_name="", conf=0.15, model=None):
        """Detect on the full image and overlapping tiles at the requested threshold."""
        d = self._load_detect(model)
        H, W = img_np.shape[:2]
        query, color = parse(class_name)

        # 1. Full Image High-Res Inference (imgsz=1280)
        res = d(img_np, conf=conf, imgsz=1280 if (W >= 800 or H >= 800) else 640, verbose=False)[0]
        names = d.names

        base_detections = []
        for i, cls in enumerate(res.boxes.cls.tolist()):
            raw_name = names[int(cls)]
            x1, y1, x2, y2 = res.boxes.xyxy[i].tolist()
            base_detections.append({
                "x_min": max(0.0, min(1.0, x1 / W)),
                "y_min": max(0.0, min(1.0, y1 / H)),
                "x_max": max(0.0, min(1.0, x2 / W)),
                "y_max": max(0.0, min(1.0, y2 / H)),
                "label": raw_name,
                "confidence": round(float(res.boxes.conf[i].item()), 3),
            })

        # 2. Multi-Scale Sliced Quadrant Tiling (SAHI) for Small / Distant / Shadowed Objects
        if (W >= 600 or H >= 450):
            crop_w = int(W * 0.55)
            crop_h = int(H * 0.55)
            tiles = [
                (0, 0),
                (W - crop_w, 0),
                (0, H - crop_h),
                (W - crop_w, H - crop_h),
                (int((W - crop_w) / 2), int((H - crop_h) / 2)), # Center tile (chalets/valley)
            ]
            for ox, oy in tiles:
                tile_np = img_np[oy:oy+crop_h, ox:ox+crop_w]
                tile_res = d(tile_np, conf=conf, imgsz=640, verbose=False)[0]
                for i, cls in enumerate(tile_res.boxes.cls.tolist()):
                    raw_name = names[int(cls)]
                    tx1, ty1, tx2, ty2 = tile_res.boxes.xyxy[i].tolist()
                    gx1 = max(0.0, min(1.0, (ox + tx1) / W))
                    gy1 = max(0.0, min(1.0, (oy + ty1) / H))
                    gx2 = max(0.0, min(1.0, (ox + tx2) / W))
                    gy2 = max(0.0, min(1.0, (oy + ty2) / H))
                    tconf = round(float(tile_res.boxes.conf[i].item()), 3)

                    cut = ((ox > 0 and tx1 <= 3) or (oy > 0 and ty1 <= 3)
                           or (ox + crop_w < W and tx2 >= crop_w - 3)
                           or (oy + crop_h < H and ty2 >= crop_h - 3))
                    base_detections.append({
                        "_cut": cut,
                        "x_min": gx1,
                        "y_min": gy1,
                        "x_max": gx2,
                        "y_max": gy2,
                        "label": raw_name,
                        "confidence": tconf,
                    })

        out = []
        for box in merge(base_detections):
            if not matches(box["label"], query):
                continue
            if color:
                crop = img_np[int(box["y_min"]*H):int(box["y_max"]*H),
                              int(box["x_min"]*W):int(box["x_max"]*W)]
                box["color_score"] = score_color_crop(crop, color, box["label"])
                if box["color_score"] < .12:
                    continue
            if query and query != "all":
                box["label"] += f" ({class_name.strip().lower()})"
            out.append(box)
        return out, (W, H)

    def points(self, img_np, class_name="", conf=0.15, model=None):
        boxes, _ = self.detect(img_np, class_name, conf, model=model)
        pts = []
        for b in boxes:
            pts.append(
                {
                    "x": (b["x_min"] + b["x_max"]) / 2,
                    "y": (b["y_min"] + b["y_max"]) / 2,
                    "label": b.get("label"),
                }
            )
        return pts

    def segment(self, img_np, class_name, conf=0.15, model=None):
        """Return (polygon_px, bbox_px, (W,H)) for the best matching instance with color-attribute awareness."""
        d = self._load_seg(model)
        query, target_color = parse(class_name)
        res = d(img_np, conf=conf, verbose=False)[0]
        H, W = img_np.shape[:2]

        if res.masks is None or not len(res.masks):
            return None
        names = d.names
        candidates = []

        for i, cls in enumerate(res.boxes.cls.tolist()):
            raw_name = names[int(cls)]
            if not matches(raw_name, query):
                continue
            x1, y1, x2, y2 = res.boxes.xyxy[i].tolist()
            ix1, iy1, ix2, iy2 = int(max(0, x1)), int(max(0, y1)), int(min(W, x2)), int(min(H, y2))
            crop = img_np[iy1:iy2, ix1:ix2]

            color_score = 0.0
            if target_color and crop.size > 0:
                color_score = score_color_crop(crop, target_color, raw_name)
            if target_color and color_score < .12:
                continue

            area = (x2 - x1) * (y2 - y1)
            poly = res.masks.xy[i]
            candidates.append({
                "poly": poly,
                "bbox": (x1, y1, x2, y2),
                "area": area,
                "color_score": color_score,
                "conf": float(res.boxes.conf[i].item()),
            })

        if not candidates:
            return None

        # If color was requested, sort by color_score first, then area
        if target_color:
            candidates.sort(key=lambda c: (c["color_score"], c["area"]), reverse=True)
        else:
            candidates.sort(key=lambda c: c["area"], reverse=True)

        best = candidates[0]
        return (best["poly"], best["bbox"]), (W, H)

    def caption(self, pil_img, length="normal"):
        proc, mdl = self._load_caption()
        max_len = {"short": 25, "normal": 55, "long": 85}.get(length, 55)
        inputs = proc(pil_img, return_tensors="pt")
        out = mdl.generate(**inputs, max_length=max_len, num_beams=5, repetition_penalty=1.15)
        return proc.decode(out[0], skip_special_tokens=True).strip()

    def query(self, pil_img, question, mode_tier="high", model=None):
        q = str(question).strip()

        # Step 1: Generate rich scene description for context
        cap = ""
        try:
            cap = self.caption(pil_img, length="long")
        except Exception:
            pass

        # Step 2: Beam-search VQA inference
        raw_ans = ""
        try:
            proc, mdl = self._load_vqa()
            inputs = proc(pil_img, q, return_tensors="pt")
            if mode_tier == "fast":
                out = mdl.generate(**inputs, max_length=50)
            else:
                out = mdl.generate(
                    **inputs,
                    max_length=90,
                    num_beams=5,
                    repetition_penalty=1.2,
                    early_stopping=True,
                )
            raw_ans = proc.decode(out[0], skip_special_tokens=True).strip()
        except Exception:
            raw_ans = ""

        if raw_ans:
            return raw_ans
        if cap:
            return f"No direct answer available. Image caption: {cap}"
        raise RuntimeError("No vision model returned an answer")


manager = ModelManager()

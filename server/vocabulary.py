"""CPU YOLOE inference. Mutable prompt embeddings are isolated by the model lock."""
from functools import lru_cache
from pathlib import Path
from threading import Lock
from fastapi import HTTPException

lock = Lock()


def options():
    result = []
    if all(Path(file).is_file() for file in ("yoloe-26s-seg.pt","yoloe-26s-seg-pf.pt","mobileclip2_b.ts")):
        result.append("yoloe")
    if Path("exports/yolo26n.onnx").is_file():
        result.append("onnx")
    return result


@lru_cache(maxsize=2)
def load(name):
    from ultralytics import YOLOE
    return YOLOE(name)


def detect(image, query, conf):
    classes = list(dict.fromkeys(s.strip() for s in query.split(",") if s.strip()))
    if classes in (["all"], ["everything"], ["any"]):
        classes = []
    if len(classes)>16 or any(len(s)>60 for s in classes):
        raise HTTPException(422,"Use up to 16 short object names, separated by commas")
    name = "yoloe-26s-seg.pt" if classes else "yoloe-26s-seg-pf.pt"
    if not Path(name).is_file() or (classes and not Path("mobileclip2_b.ts").is_file()):
        raise HTTPException(503,"YOLOE weights unavailable. Run install_vision.py on the local server.")
    if classes:
        try:
            from clip import clip
        except ImportError as exc:
            raise HTTPException(503,"Install the SceneAI vision tokenizer before text search.") from exc
    with lock:
        model = load(name)
        if classes:
            model.set_classes(classes)
        result = model.predict(image,device="cpu",conf=conf,verbose=False,max_det=100)[0]
        masks = result.masks.xyn if result.masks is not None else []
        output = []
        for i, b in enumerate(result.boxes):
            x,y,r,bottom = b.xyxyn[0].tolist()
            row = dict(label=result.names[int(b.cls.item())], x_min=x,y_min=y,x_max=r,y_max=bottom,
                       confidence=float(b.conf.item()),sources=[name[:-3]],status="uncertain")
            if i<len(masks) and len(masks[i])>=3:
                row["polygon"]=masks[i].clip(0,1).reshape(-1).tolist()
            output.append(row)
        return output

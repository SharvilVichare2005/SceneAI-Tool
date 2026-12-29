"""CPU-only inference for small web deployments, using the verified YOLO26n export."""
import ast
from functools import lru_cache
from threading import Lock

import cv2
import numpy as np
from fastapi import HTTPException
from matching import matches, parse, score_color_crop

_guard = Lock()


@lru_cache(maxsize=1)
def engine():
    import onnxruntime as ort
    config = ort.SessionOptions()
    config.intra_op_num_threads = 1
    config.inter_op_num_threads = 1
    session = ort.InferenceSession("exports/yolo26n.onnx", config, providers=["CPUExecutionProvider"])
    names = ast.literal_eval(session.get_modelmeta().custom_metadata_map["names"])
    return session, names


def detect(image, query, conf, model):
    if model not in ("", "auto", "onnx", "yolo26n"):
        raise HTTPException(422, "This host supports YOLO26n ONNX. Select ONNX or use a local GPU.")
    with _guard:
        session, names = engine()
        h, w = image.shape[:2]
        scale = 640 / max(h, w)
        nw, nh = max(1, round(w*scale)), max(1, round(h*scale))
        x, y = (640-nw)//2, (640-nh)//2
        canvas = np.full((640,640,3),114,np.uint8)
        canvas[y:y+nh,x:x+nw] = cv2.resize(image,(nw,nh))
        tensor = cv2.dnn.blobFromImage(canvas,1/255,swapRB=True)
        raw = session.run(None,{session.get_inputs()[0].name:tensor})[0][0].T
        scores = raw[:,4:].max(axis=1)
        ids = raw[:,4:].argmax(axis=1)
        valid = scores > max(conf,0.01)
        if not valid.any():
            return []
        boxes = raw[valid,:4].copy()
        boxes[:,:2] -= boxes[:,2:]/2
        scores, ids = scores[valid], ids[valid]
        keep = cv2.dnn.NMSBoxesBatched(boxes.tolist(),scores.tolist(),ids.tolist(),float(conf),0.45)
        target,color = parse(query.strip().lower())
        rows = []
        for i in keep[:300]:
            label = names[int(ids[i])]
            if not matches(label,target):
                continue
            a,b,bw,bh = boxes[i]
            left,top,right,bottom = np.clip([(a-x)/nw,(b-y)/nh,(a+bw-x)/nw,(b+bh-y)/nh],0,1).tolist()
            if right<=left or bottom<=top:
                continue
            if color and score_color_crop(image[int(top*h):int(bottom*h),int(left*w):int(right*w)],color,label)<.12:
                continue
            rows.append(dict(label=label,x_min=left,y_min=top,x_max=right,y_max=bottom,
                             confidence=float(scores[i]),sources=["onnx"],status="uncertain"))
        return rows

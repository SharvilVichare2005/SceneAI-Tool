"""CPU-only inference for small web deployments, using the verified YOLO26n export."""
import ast
from functools import lru_cache
from threading import Lock

import cv2
import numpy as np
from fastapi import HTTPException
from matching import matches, parse, score_color_crop, merge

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


def _scan(session, names, image, target, conf, origin, frame):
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
    keep = cv2.dnn.NMSBoxesBatched(boxes.tolist(),scores.tolist(),ids.tolist(),float(conf),0.53)
    rows = []
    for i in keep[:300]:
        label = names[int(ids[i])]
        if not matches(label,target):
            continue
        a,b,bw,bh = boxes[i]
        left,top,right,bottom = np.clip([(a-x)/nw,(b-y)/nh,(a+bw-x)/nw,(b+bh-y)/nh],0,1).tolist()
        if right<=left or bottom<=top:
            continue
        ox, oy = origin
        height, width = frame
        cut = ((left < .015 and ox > 0) or (top < .015 and oy > 0) or
               (right > .985 and ox+w < width) or (bottom > .985 and oy+h < height))
        rows.append(dict(label=label, x_min=(ox+left*w)/width, y_min=(oy+top*h)/height,
                         x_max=(ox+right*w)/width, y_max=(oy+bottom*h)/height,
                         confidence=float(scores[i]), sources=["onnx"], status="uncertain", _cut=cut))
    return rows


def detect(image, query, conf, model):
    if model not in ("", "auto", "onnx", "yolo26n"):
        raise HTTPException(422, "Select YOLO26n ONNX on this server.")
    target, color = parse(query)
    h, w = image.shape[:2]
    with _guard:
        session, names = engine()
        rows = _scan(session, names, image, target, conf, (0, 0), (h,w))
        vehicles = sum(r["label"] in ("car","truck","bus") for r in rows)
        if min(h,w) >= 240 and (matches("car",target) and target not in ("","all","any","everything") or vehicles >= 5):
            # Every interior object has context on both sides of a tile seam.
            tw, th = round(w*.34), round(h*.34)
            for y in np.linspace(0,h-th,4,dtype=int).tolist():
                for x in np.linspace(0,w-tw,4,dtype=int).tolist():
                    patch = image[y:y+th,x:x+tw]
                    extra = _scan(session,names,patch,target,conf,(x,y),(h,w))
                    rows.extend(r for r in extra if not r["_cut"])
    candidates = merge(rows)[:500]
    return filter_color(image,candidates,color) if color else candidates


def filter_color(image, candidates, color):
    h,w = image.shape[:2]
    result = []
    for r in candidates:
        if color:
            crop = image[int(r["y_min"]*h):int(r["y_max"]*h),int(r["x_min"]*w):int(r["x_max"]*w)]
            if score_color_crop(crop,color,r["label"]) < .12:
                continue
        result.append(r)
    return result[:500]


def outline(image, box):
    """Refine a detector proposal on a bounded crop, returning image pixels."""
    h,w = image.shape[:2]
    x,y = int(box["x_min"]*w), int(box["y_min"]*h)
    r,b = int(box["x_max"]*w), int(box["y_max"]*h)
    if min(r-x,b-y)<5:
        raise HTTPException(422,"Object too small for a reliable outline.")
    pad = max(4,round(max(r-x,b-y)*.12))
    left,top = max(0,x-pad),max(0,y-pad)
    patch = image[top:b+pad,left:r+pad]
    scale = min(1,512/max(patch.shape[:2]))
    small = cv2.resize(patch,None,fx=scale,fy=scale)
    mask = np.zeros(small.shape[:2],np.uint8)
    rect = (max(1,round((x-left)*scale)),max(1,round((y-top)*scale)),
            max(2,round((r-x)*scale)-2),max(2,round((b-y)*scale)-2))
    with _guard:
        cv2.grabCut(small,mask,rect,None,None,3,cv2.GC_INIT_WITH_RECT)
    contours = cv2.findContours(mask & 1,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)[0]
    if not contours or max(map(cv2.contourArea,contours)) < 5:
        raise HTTPException(422,"Could not separate this object from its background.")
    poly = max(contours,key=cv2.contourArea).reshape(-1,2)/scale+[left,top]
    return poly.tolist(), [*poly.min(axis=0),*poly.max(axis=0)]


@lru_cache(maxsize=1)
def ocr_engine():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1)


def read_text(pil):
    # Bundled PaddleOCR PP-OCRv4 models run on the authenticated CPU worker.
    pil.thumbnail((1600,1600))
    with _guard:
        rows,_ = ocr_engine()(np.asarray(pil.convert("RGB"))[:,:,::-1].copy())
    return "\n".join(row[1] for row in (rows or []) if row[2]>=.5) or "No readable text found."

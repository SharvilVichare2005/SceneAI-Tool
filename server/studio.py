"""Owner-scoped dataset revisions, quality measurements and trained inference."""
import csv
import hashlib
import math
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from functools import lru_cache
from threading import Lock
from uuid import uuid4

import cv2
from fastapi import HTTPException
from pydantic import BaseModel, Field
from training import root


class Revision(BaseModel):
    project: str = Field(min_length=1,max_length=128)
    name: str = Field(default="",max_length=100)
    revision: str | None = Field(default=None,pattern=r"^[a-f0-9]{32}$")
    assets: list[dict] | None = Field(default=None,max_length=5000)


def revisions(owner, req):
    root.mkdir(parents=True,exist_ok=True)
    with closing(sqlite3.connect(root/"versions.db")) as db, db:
        db.row_factory=sqlite3.Row
        db.execute("""CREATE TABLE IF NOT EXISTS revisions (
            owner TEXT, project TEXT, id TEXT PRIMARY KEY, name TEXT,
            created TEXT, images INTEGER, assets TEXT)""")
        db.execute("CREATE INDEX IF NOT EXISTS revision_owner ON revisions(owner,project,created)")
        scope=(owner,req.project)
        if req.revision:
            found=db.execute("SELECT assets FROM revisions WHERE owner=? AND project=? AND id=?",(*scope,req.revision)).fetchone()
            if not found:
                raise HTTPException(404,"Version not found")
            return {"assets":Revision.model_validate_json(found["assets"]).assets}
        if req.assets is not None:
            if not req.name.strip() or not req.assets:
                raise HTTPException(422,"Name and images required")
            db.execute("INSERT INTO revisions VALUES(?,?,?,?,?,?,?)",
                       (*scope,uuid4().hex,req.name.strip(),datetime.now(timezone.utc).isoformat(),len(req.assets),req.model_dump_json()))
        return {"items":[dict(r) for r in db.execute(
            "SELECT id,name,created,images FROM revisions WHERE owner=? AND project=? ORDER BY created DESC",scope)]}


def quality(image):
    gray=cv2.cvtColor(image,cv2.COLOR_BGR2GRAY)
    sample=cv2.resize(gray,(256,256),interpolation=cv2.INTER_AREA)
    tiny=cv2.resize(gray,(9,8),interpolation=cv2.INTER_AREA)
    bits=sum(int(bit)<<i for i,bit in enumerate((tiny[:,1:]>tiny[:,:-1]).flat))
    return {"sha":hashlib.sha256(image.tobytes()).hexdigest(),"hash":f"{bits:016x}",
            "brightness":round(float(gray.mean()),1),
            "sharpness":round(float(cv2.Laplacian(sample,cv2.CV_64F).var()),1)}


def metrics(run):
    path=root/run["id"]/"results.csv"
    if not path.is_file():
        return run
    with path.open(encoding="utf8") as stream:
        points=[]
        for row in csv.DictReader(stream,skipinitialspace=True):
            try:
                point={k:float(row[v]) for k,v in {"epoch":"epoch","precision":"metrics/precision(B)",
                       "recall":"metrics/recall(B)","map":"metrics/mAP50-95(B)","loss":"train/box_loss"}.items()}
                if all(math.isfinite(n) for n in point.values()):
                    points.append(point)
            except (TypeError,ValueError,KeyError):
                continue
    return {**run,"curve":points}


@lru_cache(maxsize=2)
def load_checkpoint(path):
    from ultralytics import YOLO
    return YOLO(str(path))


predict_lock=Lock()


def predict(run_id, runs, image, confidence):
    if not any(r["id"]==run_id and r["status"]=="completed" for r in runs):
        raise HTTPException(404,"Unknown trained model")
    head=root/run_id/"weights"/"head.npz"
    if head.is_file():
        from fast_head import predict as classify
        return classify(head,image,confidence)
    path=root/run_id/"weights"/"best.pt"
    if not path.is_file():
        raise HTTPException(404,"Weights unavailable")
    with predict_lock:
        result=load_checkpoint(path)(image,conf=confidence,verbose=False)[0]
        return {"objects":[dict(zip(("x_min","y_min","x_max","y_max"),box.xyxyn[0].tolist()),
                                label=result.names[int(box.cls.item())],confidence=box.conf.item())
                           for box in result.boxes]}

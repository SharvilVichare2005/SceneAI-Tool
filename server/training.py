"""Bounded single-worker detector training. Never accept filesystem paths or weights from clients."""
import json
from hashlib import sha256
import logging
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore, Event, RLock
from uuid import uuid4
from datetime import datetime, timezone
from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, Field, model_validator
from image_utils import decode_image

pool = ThreadPoolExecutor(max_workers=1)
slots = BoundedSemaphore(3)
root = Path("runs/scene").resolve()


class Label(BaseModel):
    label: str = Field(min_length=1, max_length=80)
    x_min: float = Field(ge=0, lt=1)
    x_max: float = Field(gt=0, le=1)
    y_min: float = Field(ge=0, lt=1)
    y_max: float = Field(gt=0, le=1)

    @model_validator(mode="after")
    def valid(self):
        if not self.label.strip() or self.x_min >= self.x_max or self.y_min >= self.y_max:
            raise ValueError("Labels require a name and a positive area")
        return self


class Sample(BaseModel):
    image_url: str = Field(max_length=5000000)
    boxes: list[Label] = Field(min_length=1, max_length=500)


class Job(BaseModel):
    project_id: str = Field(min_length=1, max_length=128)
    model: Literal["yolo26n","yolo11n","yolov8n","scene-fast"] = "yolo26n"
    epochs: int = Field(default=3, ge=1, le=50)
    batch_size: int = Field(default=2,ge=1,le=8)
    image_size: int = Field(default=416,ge=128,le=640,multiple_of=32)
    validation: float = Field(default=0.2,ge=0.1,le=0.5)
    learning_rate: float = Field(default=0.001,gt=0,le=0.1)
    device: Literal["cpu","cuda"] = "cpu"
    samples: list[Sample] = Field(min_length=2,max_length=100)


def prepare(job, directory):
    names = list(dict.fromkeys(b.label for sample in job.samples for b in sample.boxes))
    split = max(1,min(len(job.samples)-1,round(len(job.samples)*(1-job.validation))))
    for index, sample in enumerate(job.samples):
        part = "train" if index<split else "val"
        for kind in ("images","labels"):
            (directory/kind/part).mkdir(exist_ok=True,parents=True)
        image,_ = decode_image(sample.image_url)
        image.thumbnail((1280,1280))
        image.save(directory/"images"/part/f"{index}.jpg")
        labels=[]
        for b in sample.boxes:
            labels.append(f"{names.index(b.label)} {(b.x_min+b.x_max)/2} {(b.y_min+b.y_max)/2} {b.x_max-b.x_min} {b.y_max-b.y_min}")
        (directory/"labels"/part/f"{index}.txt").write_text("\n".join(labels))
    path=directory/"dataset.yaml"
    path.write_text(json.dumps(dict(path=str(directory),train="images/train",val="images/val",names=names)),encoding="utf8")
    return path


def persist(owner,run):
    import hashlib
    directory=root/"history"/hashlib.sha256(owner.encode()).hexdigest()
    directory.mkdir(parents=True,exist_ok=True)
    path=directory/(run["id"]+".json")
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(run),encoding="utf8")
    tmp.replace(path)


def previous():
    import hashlib
    history={}
    for path in (root/"history").glob("*/*.json"):
        run=json.loads(path.read_text(encoding="utf8"))
        if run["status"] in ("queued","running","cancelling"):
            run.update(status="interrupted",error="Server restarted. Start a new run.")
        history.setdefault(path.parent.name,[]).append(run)
    for items in history.values():
        items.sort(key=lambda r:r["created_at"],reverse=True)
    return history


active = {}
state = RLock()


def cancel(history, run_id):
    with state:
        run = next((r for r in history if r["id"] == run_id), None)
        if not run:
            raise HTTPException(404, "Unknown training run")
        if run["status"] in ("cancelled", "cancelling"):
            return run
        if run_id not in active or run["status"] not in ("queued", "running"):
            raise HTTPException(409, "Run already finished")
        event, future = active[run_id]
        event.set()
        run["status"] = "cancelling"
        future.cancel()
        return run


def finished(owner, run, event, future):
    with state:
        active.pop(run["id"], None)
        slots.release()
        if event.is_set() or future.cancelled():
            run.update(status="cancelled")
        persist(owner, run)


def train(job, run, owner, event):
    from tempfile import TemporaryDirectory
    try:
        def checkpoint(*args):
            if event.is_set():
                raise InterruptedError("Training cancelled")
        with state:
            checkpoint()
            run["status"]="running"
        if job.model == "scene-fast":
            from fast_head import fit
            fit(job, run, root/run["id"], checkpoint)
            return
        from ultralytics import YOLO
        with TemporaryDirectory() as temp:
            config=prepare(job,Path(temp))
            checkpoint()
            model=YOLO(job.model+".pt")
            checkpoint()
            for hook in ("on_train_batch_start","on_val_batch_start","on_train_epoch_start"):
                model.add_callback(hook,checkpoint)
            def progress(trainer):
                run["epoch"]=trainer.epoch+1
            model.add_callback("on_train_epoch_end",progress)
            model.train(data=str(config),project=str(root),name=run["id"],epochs=job.epochs,
                        batch=job.batch_size,imgsz=job.image_size,device=job.device,lr0=job.learning_rate,
                        optimizer="AdamW",workers=0,amp=job.device=="cuda",plots=False,verbose=False)
            with state:
                checkpoint()
                run.update(status="completed",map50=float(model.metrics.box.map50),
                           map50_95=float(model.metrics.box.map))
    except InterruptedError:
        run.update(status="cancelled" if event.is_set() else "failed")
    except Exception:
        logging.exception("Training failed for %s",run["id"])
        run.update(status="failed",error="Check image data, installed weights and server logs.")



def enqueue(job, history, owner):
    if not slots.acquire(blocking=False):
        raise HTTPException(429,"Training queue full")
    run=dict(id=uuid4().hex,project_id=job.project_id,model=job.model,epochs=job.epochs,
             epoch=0,status="queued",images=len(job.samples),validation=job.validation,batch=job.batch_size,resolution=job.image_size,created_at=datetime.now(timezone.utc).isoformat())
    # Preserve the exact ordered manifest digest without saving raw images.
    digest = sha256()
    for sample in job.samples:
        digest.update(sha256(sample.model_dump_json().encode()).digest())
    run.update(data_sha256=digest.hexdigest(), settings=job.model_dump(exclude={"samples"}),
               classes=sorted({box.label for sample in job.samples for box in sample.boxes}))
    event = Event()
    with state:
        try:
            persist(owner,run)
            future = pool.submit(train, job, run, owner, event)
        except Exception:
            slots.release()
            raise
        history.insert(0,run)
        active[run["id"]] = event, future
        future.add_done_callback(lambda f: finished(owner,run,event,f))
    return run

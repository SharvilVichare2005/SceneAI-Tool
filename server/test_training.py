import base64
import io
import json

from PIL import Image
import pytest
from pydantic import ValidationError
from training import Job, prepare


def example():
    out=io.BytesIO()
    Image.new("RGB",(40,40),"blue").save(out,"PNG")
    return dict(image_url=base64.b64encode(out.getvalue()).decode(),
                boxes=[dict(label="square",x_min=0,y_min=0,x_max=1,y_max=1)])


def test_training_layout(tmp_path):
    job=Job(project_id="test",samples=[example(),example()])
    config=prepare(job,tmp_path)
    assert json.loads(config.read_text())["names"]==["square"]
    assert (tmp_path/"images/train/0.jpg").is_file()
    assert (tmp_path/"labels/val/1.txt").read_text()=="0 0.5 0.5 1.0 1.0"


def test_reject_unknown_weights_and_bad_boxes():
    with pytest.raises(ValidationError):
        Job(project_id="test",samples=[example(),example()],model="unknown.pt")
    bad=example()
    bad["boxes"][0]["x_max"]=0
    with pytest.raises(ValidationError):
        Job(project_id="test",samples=[bad,example()])


def test_owner_scoped_cancellation(tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from fastapi import HTTPException
    import training
    import sys
    from types import SimpleNamespace
    start,release=Event(),Event()
    class Fake:
        def __init__(self,*args):
            self.hooks={}
        def add_callback(self,name,fn):
            self.hooks[name]=fn
        def train(self,**kwargs):
            start.set()
            assert release.wait(5)
            self.hooks["on_train_batch_start"]()
            raise AssertionError("Cancellation was ignored")
    monkeypatch.setitem(sys.modules,"ultralytics",SimpleNamespace(YOLO=Fake))
    monkeypatch.setattr(training,"root",tmp_path)
    history=[]
    job=Job(project_id="test",samples=[example(),example()])
    with ThreadPoolExecutor(max_workers=1) as pool:
        monkeypatch.setattr(training,"pool",pool)
        first=training.enqueue(job,history,"owner")
        assert start.wait(5)
        second=training.enqueue(job,history,"owner")
        with pytest.raises(HTTPException) as denied:
            training.cancel([],first["id"])
        assert denied.value.status_code==404
        assert training.cancel(history,second["id"])["status"]=="cancelled"
        assert training.cancel(history,first["id"])["status"]=="cancelling"
        release.set()
    assert first["status"]=="cancelled"
    assert not training.active
    assert all(run["status"]=="cancelled" for runs in training.previous().values() for run in runs)

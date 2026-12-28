from types import SimpleNamespace
import numpy as np
import pytest
from models import ModelManager

IMAGE = np.zeros((100, 100, 3), dtype=np.uint8)


class Masks(list):
    @property
    def xy(self):
        return self


class Boxes(SimpleNamespace):
    def __len__(self):
        return len(self.cls)


class Fake:
    def __init__(self, label):
        self.names = {0: label}
        self.calls = []

    def __call__(self, image, **kwargs):
        self.calls.append(kwargs["conf"])
        h, w = image.shape[:2]
        box = [0, 0, w, h]
        boxes = Boxes(cls=np.array([0]), xyxy=np.array([box]), conf=np.array([.99]))
        return [SimpleNamespace(boxes=boxes, masks=Masks([np.array([[0,0],[w,0],[w,h]])]))]


def fixture(label="car"):
    manager = ModelManager()
    fake = Fake(label)
    manager._load_detect = manager._load_seg = lambda *args: fake
    return manager, fake


def test_no_unrelated_mask():
    assert fixture()[0].segment(IMAGE, "dog") is None


def test_wrong_color():
    assert fixture()[0].detect(IMAGE, "red car")[0] == []
    assert fixture()[0].segment(IMAGE, "red car") is None


@pytest.mark.parametrize("label,query", [("carrot","car"), ("hot dog","dog")])
def test_exact(label, query):
    assert not fixture(label)[0].detect(IMAGE, query)[0]


def test_request_isolation():
    manager, _ = fixture()
    before = manager.model_info()
    other = "yolo11n" if before["model"] != "yolo11n" else "yolo26n"
    manager.detect(IMAGE, model=other)
    manager.segment(IMAGE, "car", model=other)
    assert manager.model_info() == before


@pytest.mark.parametrize("label,conf", [("car",.04), ("horse",.68)])
def test_threshold(label, conf):
    manager, fake = fixture(label)
    manager.detect(IMAGE, label, conf)
    assert fake.calls == [conf]


def test_tiles():
    boxes, _ = fixture()[0].detect(np.zeros((600,600,3), np.uint8))
    assert len(boxes) == 1

def test_verification_keeps_scores_and_matches_once():
    from verification import fuse
    a = dict(label="person", confidence=.4, x_min=0, y_min=0, x_max=.8, y_max=1)
    b = dict(a, x_max=1, confidence=.97)
    result = fuse([a, a], [b])
    assert result[0]["confidence"] == .4
    assert result[0]["x_max"] == .9
    assert result[0]["status"] == "confirmed"
    assert result[1]["status"] == "uncertain"
    assert fuse([a], [dict(b, label="bus")])[0]["status"] == "uncertain"


def test_cache_bounded_and_thread_safe(monkeypatch):
    import sys
    from concurrent.futures import ThreadPoolExecutor
    monkeypatch.setitem(sys.modules, "ultralytics", SimpleNamespace(YOLO=Fake))
    manager = ModelManager()
    with ThreadPoolExecutor(4) as pool:
        models = list(pool.map(manager._load_detect, ["yolo26n"] * 12))
    assert all(model is models[0] for model in models)
    for name in ["yolo11n", "yolo11s", "yolo26s"]:
        manager._load_detect(name)
    assert len(manager._cache) == 3
    assert "yolo26n" not in manager._cache


def test_auto_without_weights(monkeypatch, tmp_path):
    from verification import available
    monkeypatch.chdir(tmp_path)
    assert not available()

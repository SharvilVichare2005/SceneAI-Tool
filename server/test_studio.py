import numpy as np
import pytest
from fastapi import HTTPException
import studio


def test_revisions_are_immutable_and_owner_scoped(tmp_path,monkeypatch):
    monkeypatch.setattr(studio,"root",tmp_path)
    create=studio.Revision(project="p",name="baseline",assets=[{"path":"a","boxes":[]}])
    version=studio.revisions("first",create)["items"][0]["id"]
    create.assets.clear()
    lookup=studio.Revision(project="p",revision=version)
    assert studio.revisions("first",lookup)["assets"][0]["path"]=="a"
    with pytest.raises(HTTPException):
        studio.revisions("other",lookup)
    assert not studio.revisions("other",studio.Revision(project="p"))["items"]


def test_flat_photo_and_checkpoint_permissions():
    image=np.zeros((40,40,3),dtype=np.uint8)
    assert studio.quality(image)["sharpness"]==0
    with pytest.raises(HTTPException):
        studio.predict("../weights",[],image,0.2)

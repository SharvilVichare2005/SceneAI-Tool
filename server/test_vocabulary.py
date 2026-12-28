import pytest
from fastapi import HTTPException
from install_vision import download
import vocabulary


def test_missing_assets_fail_closed(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    assert not vocabulary.options()
    with pytest.raises(HTTPException) as error:
        vocabulary.detect(None, "parachute", .25)
    assert error.value.status_code == 503


def test_reject_large_prompt():
    with pytest.raises(HTTPException) as error:
        vocabulary.detect(None, ",".join(map(str,range(17))), .2)
    assert error.value.status_code == 422


def test_corrupt_file_never_replaced(tmp_path):
    path=tmp_path/"model"
    path.write_bytes(b"bad")
    with pytest.raises(ValueError):
        download("unused",path,3,"wrong")
    assert path.read_bytes()==b"bad"

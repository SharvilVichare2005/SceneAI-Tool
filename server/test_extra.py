from pathlib import Path
import pytest
from fastapi import HTTPException
import extra_models


def test_missing_optional_weights_fail_closed(tmp_path,monkeypatch):
    monkeypatch.setattr(extra_models,"ROOT",tmp_path)
    extra_models.load.cache_clear()
    for name in ("sam3","qwen35","rf","det","rec"):
        with pytest.raises(HTTPException) as error:
            extra_models.load(name)
        assert error.value.status_code==503


@pytest.mark.skipif(not all(extra_models.ready(k) for k in ("det","rec","rf")),reason="local weights required")
def test_local_ocr_and_detector():
    from PIL import Image,ImageDraw,ImageFont
    from benchmark.run import cases
    im=Image.fromarray(next(cases())[1][:,:,::-1])
    results=extra_models.detect(im,"bus",.4,"rf")
    assert results and all(r["label"]=="bus" for r in results)
    img=Image.new("RGB",(650,180),"white")
    font=ImageFont.truetype("arial.ttf",65) if Path("C:/Windows/Fonts/arial.ttf").exists() else ImageFont.load_default(size=65)
    ImageDraw.Draw(img).text((35,40),"SCENE 2026",font=font,fill="black")
    assert extra_models.read_text(img).strip()=="SCENE 2026"


def test_missing_sam_weights_are_not_a_sam2_prediction(tmp_path, monkeypatch):
    monkeypatch.setattr(extra_models,"ROOT",tmp_path)
    extra_models.load.cache_clear()
    with pytest.raises(HTTPException) as error:
        extra_models.load("sam3")
    assert error.value.status_code==503
    assert "facebook/sam3" in error.value.detail

def test_sam_install_never_publishes_unverified_weights(tmp_path,monkeypatch):
    import hashlib
    import sys
    from types import SimpleNamespace
    import install_sam3
    monkeypatch.setattr(install_sam3,"ROOT",tmp_path)
    monkeypatch.setenv("HF_XET_CACHE",str(tmp_path/"cache"))
    weight=SimpleNamespace(rfilename="model.safetensors",lfs=SimpleNamespace(sha256="incorrect"))
    api=SimpleNamespace(auth_check=lambda *a,**kw:None,
                        model_info=lambda *a,**kw:SimpleNamespace(siblings=[weight]))
    def fetch(*args,local_dir,**kwargs):
        local_dir.mkdir(exist_ok=True)
        for file in ("model.safetensors","config.json","processor_config.json","tokenizer.json"):
            (local_dir/file).write_bytes(b"test")
    hub=SimpleNamespace(HfApi=lambda:api,get_token=lambda:"test",snapshot_download=fetch)
    monkeypatch.setitem(sys.modules,"huggingface_hub",hub)
    monkeypatch.setitem(sys.modules,"huggingface_hub.errors",SimpleNamespace(GatedRepoError=PermissionError,HfHubHTTPError=ConnectionError))
    with pytest.raises(SystemExit,match="checksum mismatch"):
        install_sam3.install()
    assert not (tmp_path/"sam3").exists()
    weight.lfs.sha256=hashlib.sha256(b"test").hexdigest()
    install_sam3.install()
    assert (tmp_path/"sam3"/weight.rfilename).is_file()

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

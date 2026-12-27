import pytest
from pydantic import ValidationError
from evaluation import Evaluation, evaluate

def test_one_to_one_and_wrong_class():
    box=dict(label="car",x_min=0,y_min=0,x_max=1,y_max=1)
    wrong=dict(box,label="bus")
    sample=dict(index=0,truth=[box,wrong],predictions=[box,box])
    result=evaluate(Evaluation(frames=[sample]))
    assert result["overall"]==dict(tp=1,fp=1,fn=1,precision=.5,recall=.5,f1=.5)
    assert result["images"][0]["missed"][0].label=="bus"
    assert result["classes"][0]["precision"] is None

def test_overlap_and_empty():
    box=dict(label="bike",x_min=0,y_min=0,x_max=1,y_max=1)
    frame=dict(index=0,truth=[box],predictions=[dict(box,x_max=.5)])
    assert evaluate(Evaluation(frames=[frame]))["overall"]["tp"]==1
    assert evaluate(Evaluation(frames=[frame],iou=.6))["overall"]["tp"]==0
    with pytest.raises(ValidationError):
        Evaluation(frames=[dict(frame,truth=[dict(box,x_min=1)])])

import base64
import time
import cv2
import numpy as np
from fastapi.testclient import TestClient
import compact
import main
import studio
import training
from matching import parse, score_color_crop


def test_plural_and_occluded_body():
    assert parse("Blue cars") == ("car","blue")
    assert parse("cars") == ("car",None)
    car = np.full((100,100,3),180,np.uint8)
    car[50:79,12:39] = car[50:79,61:88] = (180,60,15)
    assert score_color_crop(car,"blue","car") >= .12
    car[50:79,61:88] = 200
    assert score_color_crop(car,"blue","car") == 0


def test_scan_seams_and_coordinate_mapping(monkeypatch):
    monkeypatch.setattr(compact,"engine",lambda: (None,None))
    calls=[]
    def scan(session,names,image,target,conf,origin,frame):
        calls.append(origin)
        if origin != (0,0):
            return []
        return [dict(label="car",confidence=.9,x_min=.1,y_min=.2,x_max=.5,y_max=.6,_cut=False)]
    monkeypatch.setattr(compact,"_scan",scan)
    assert len(compact.detect(np.zeros((600,900,3),np.uint8),"car",.2,"onnx"))==1
    assert len(calls)==17 and calls[-1]==(594,396)


def test_fast_cloud_training(monkeypatch,tmp_path):
    monkeypatch.setattr(main,"compact_mode",True)
    monkeypatch.setattr(main,"hosted_training",True)
    monkeypatch.setattr(main,"service_role","inference")
    monkeypatch.setattr(main,"runs_by_user",{})
    monkeypatch.setattr(main,"training_root",tmp_path)
    monkeypatch.setattr(training,"root",tmp_path)
    monkeypatch.setattr(studio,"root",tmp_path)
    box=dict(label="vehicle",x_min=.1,y_min=.2,x_max=.8,y_max=.8)
    monkeypatch.setattr(compact,"detect",lambda *args:[dict(box,label="car",confidence=.9)])
    def sample(value):
        image=np.full((48,64,3),value,np.uint8)
        data=base64.b64encode(cv2.imencode(".png",image)[1]).decode()
        return dict(image_url="data:image/png;base64,"+data,boxes=[box])
    samples=[sample(i) for i in (125,130,128)]
    client=TestClient(main.app)
    url="/api/training/runs"
    response=client.post(url,json=dict(project_id="example",model="scene-fast",samples=samples))
    assert response.status_code==202,response.text
    rid=response.json()["id"]
    for _ in range(100):
        run=client.get(url).json()["items"][0]
        if run["status"] in ("completed","failed"):
            break
        time.sleep(.01)
    assert run["status"]=="completed" and run["crop_accuracy"]==1
    assert client.get(f"{url}/{rid}/weights").content.startswith(b"PK")
    payload=dict(image_url=samples[-1]["image_url"],model=rid)
    assert client.post("/checkpoint",json=payload).json()["objects"][0]["label"]=="vehicle"
    monkeypatch.setattr(main,"identity",lambda request:"different-user")
    assert client.get(f"{url}/{rid}/weights").status_code==404
    assert client.post("/checkpoint",json=payload).status_code==404

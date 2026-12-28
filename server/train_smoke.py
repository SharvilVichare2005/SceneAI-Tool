"""Reproducible local smoke training. No workspace or production checkpoint is changed."""
from pathlib import Path
from zipfile import ZipFile
from hashlib import sha256
import json
import os
from install_vision import download

ROOT = Path(__file__).resolve().parent / "local-data"
SHA = "61e5e3028863d8ffc3b81d6a514603954889f0edd5e4b44c4ce60b2da99aeb8e"


def prepare():
    from ultralytics.utils import YAML, ROOT as package
    ROOT.mkdir(exist_ok=True)
    archive = ROOT/"coco128.zip"
    download("https://github.com/ultralytics/assets/releases/download/v0.0.0/coco128.zip",
             archive, 6983030, SHA)
    manifest = {}
    with ZipFile(archive) as z:
        for item in sorted(z.namelist()):
            if not item.startswith("coco128/images/train2017/") or not item.endswith(".jpg"):
                continue
            image = z.read(item)
            digest = sha256(image).hexdigest()
            if digest in manifest:
                continue
            split = "train" if len(manifest)<96 else "val" if len(manifest)<112 else "test"
            manifest[digest] = split
            labels = item.replace("/images/","/labels/").replace(".jpg",".txt")
            for kind, name, data in (("images",item,image),("labels",labels,z.read(labels) if labels in z.namelist() else b"")):
                path = ROOT/kind/split/Path(name).name
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_bytes(data)
    assert len(manifest)==128
    names=YAML.load(package/"cfg/datasets/coco.yaml")["names"]
    config=ROOT/"coco.yaml"
    YAML.save(config,dict(path=str(ROOT),train="images/train",val="images/val",test="images/test",names=names))
    (ROOT/"manifest.json").write_text(json.dumps(manifest,indent=2))
    return config


def run():
    os.environ.update(YOLO_OFFLINE="true",YOLO_AUTOINSTALL="false",CUDA_VISIBLE_DEVICES="-1")
    from ultralytics import YOLO
    config=prepare()
    settings=dict(imgsz=320,batch=4,device="cpu",workers=0,plots=False,verbose=False,
                  project=str(ROOT/"runs"),data=str(config))
    def evaluate(model, name):
        metrics=YOLO(str(model)).val(**settings,split="test",name=name)
        return {"map50":float(metrics.box.map50),"map50_95":float(metrics.box.map)}
    original=Path(__file__).parent/"yolo26n.pt"
    before=evaluate(original,"before")
    model=YOLO(str(original))
    model.train(**settings,name="smoke",epochs=1,seed=42,amp=False,freeze=10,
                optimizer="AdamW",lr0=.0001)
    best=model.trainer.best
    after=evaluate(best,"after")
    report=dict(dataset_sha256=SHA,train=96,val=16,test=16,epochs=1,seed=42,
                before=before,after=after,improved=after["map50_95"]>before["map50_95"],
                promoted=False,weights_sha256=sha256(best.read_bytes()).hexdigest())
    (best.parent.parent/"comparison.json").write_text(json.dumps(report,indent=2))
    print(report)


if __name__=="__main__":
    run()

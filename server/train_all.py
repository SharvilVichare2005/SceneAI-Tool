"""Train an entire local YOLO-format dataset, excluding validation and test splits."""
from pathlib import Path
import argparse
import json
import hashlib
import os
import yaml


def inspect(config):
    spec = yaml.safe_load(config.read_text(encoding="utf8"))
    if "download" in spec or not spec.get("names"):
        raise ValueError("Provide local data and a class list, without executable download instructions.")
    base=(config.parent/spec.get("path",".")).resolve()
    hashes=set()
    counts={}
    digest=hashlib.sha256(json.dumps(spec["names"],sort_keys=True).encode())
    clean=dict(path=str(base), names=spec["names"])
    for split in ("train","val","test"):
        directory=(base/spec[split]).resolve()
        if not directory.is_relative_to(base) or not directory.is_dir():
            raise ValueError(f"Missing local {split} directory")
        clean[split]=str(directory)
        counts[split]=0
        for file in sorted(directory.rglob("*")):
            if file.suffix.lower() not in {".jpg",".jpeg",".png",".webp",".bmp",".tif",".tiff"}:
                continue
            if not file.resolve().is_relative_to(base):
                raise ValueError("Image outside dataset")
            with file.open("rb") as stream:
                key=hashlib.file_digest(stream,"sha256").digest()
            if key in hashes:
                raise ValueError("Duplicate image or split overlap: "+file.name)
            hashes.add(key)
            parts=list(file.relative_to(base).parts)
            parts[parts.index("images")]="labels"
            label=base.joinpath(*parts).with_suffix(".txt")
            if not label.exists():
                raise ValueError("Missing labels: "+file.name)
            digest.update(split.encode()+key+hashlib.sha256(label.read_bytes()).digest())
            counts[split]+=1
        if not counts[split]:
            raise ValueError("Empty "+split)
    return clean,counts,digest.hexdigest()


def run(config,epochs):
    from uuid import uuid4
    os.environ.update(YOLO_OFFLINE="true",YOLO_AUTOINSTALL="false",CUDA_VISIBLE_DEVICES="-1")
    from ultralytics import YOLO
    spec,counts,version=inspect(config.resolve())
    dest=Path("local-data/runs").resolve()/("full-"+uuid4().hex[:10])
    dest.mkdir(parents=True)
    data=dest/"split.yaml"
    data.write_text(yaml.safe_dump(spec),encoding="utf8")
    settings=dict(data=str(data),device="cpu",batch=4,workers=0,imgsz=320,verbose=False,
                  plots=False,project=str(dest))
    def evaluate(weights,name):
        result=YOLO(str(weights)).val(**settings,split="test",name=name)
        return dict(map50=float(result.box.map50),map50_95=float(result.box.map))
    weights=Path("yolo26n.pt")
    if not weights.exists():
        raise FileNotFoundError(weights)
    baseline=evaluate(weights,"baseline")
    model=YOLO(str(weights))
    model.train(**settings,name="candidate",epochs=epochs,amp=False,seed=42,optimizer="AdamW",lr0=.0001)
    best=model.trainer.best
    result=evaluate(best,"heldout")
    report=dict(counts=counts,data_sha256=version,epochs=epochs,seed=42,
                weights_sha256=hashlib.sha256(best.read_bytes()).hexdigest(),
                baseline=baseline,candidate=result,promoted=False,
                improved=result["map50_95"]>baseline["map50_95"])
    (dest/"comparison.json").write_text(json.dumps(report,indent=2))
    print(dest,report)


if __name__=="__main__":
    cli=argparse.ArgumentParser()
    cli.add_argument("config",type=Path)
    cli.add_argument("--epochs",type=int,default=3)
    args=cli.parse_args()
    if args.epochs<1:
        cli.error("epochs must be positive")
    run(args.config,args.epochs)

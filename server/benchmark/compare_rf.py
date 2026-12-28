"""Run the same v1 closed-class evaluation on RF-DETR and YOLO26n."""
from pathlib import Path
from statistics import mean, median
from time import perf_counter
import json
from PIL import Image
from evaluation import Region
from benchmark.run import cases,score
from extra_models import detect
from models import ModelManager


def compare():
    samples=list(cases())
    manager=ModelManager()
    report={}
    for name in ("yolo26n","rf"):
        frames=[]
        times=[]
        for index,(_,image,labels,query) in enumerate([samples[0]]+samples):
            h,w=image.shape[:2]
            start=perf_counter()
            if name=="rf":
                raw=detect(Image.fromarray(image[:,:,::-1]),query,.15,name)
            else:
                raw,_=manager.detect(image,query,.15,name)
            if not index:
                continue
            times.append((perf_counter()-start)*1000)
            truth=[Region(label=k,x_min=x/w,y_min=y/h,x_max=r/w,y_max=b/h)
                   for k,x,y,r,b in labels]
            pred=[Region(**{**box,"label":query or box["label"]}) for box in raw
                  if query or box["label"] in ("bus","person")]
            frames.append((truth,pred))
        aps=[mean(score(frames,label,t/100)["ap"] for label in ("bus","person"))
             for t in range(50,96,5)]
        report[name]=dict(mAP50=aps[0],mAP50_95=mean(aps),median_ms=median(times))
    print(report)
    Path(__file__).with_name("rf-comparison.json").write_text(json.dumps(report,indent=2))


if __name__=="__main__":
    compare()

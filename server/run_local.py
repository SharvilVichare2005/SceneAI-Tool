"""Loopback-only launcher. Initialize installed CPU engines before serving requests."""
import os
from pathlib import Path


def run():
    os.chdir(Path(__file__).resolve().parent)
    import sys
    from dotenv import load_dotenv
    load_dotenv(".env")
    os.environ.setdefault("OMP_NUM_THREADS","4")
    os.environ.setdefault("YOLO_AUTOINSTALL","false")
    cuda = Path("local-data/cuda").resolve()
    if os.getenv("SCENE_DEVICE","auto") != "cpu" and (cuda/"torch/__init__.py").exists():
        sys.path.insert(0,str(cuda))
    import uvicorn
    import extra_models
    from main import app, manager
    from PIL import Image
    import numpy as np
    # Serialize native library initialization instead of racing first requests.
    sample=Image.new("RGB",(320,160),"white")
    if Path("yolo26n.pt").is_file():
        manager.detect(np.asarray(sample),model="yolo26n")
    if extra_models.ready("rf"):
        extra_models.detect(sample,"",.5,"rf")
    if extra_models.ready("det") and extra_models.ready("rec"):
        extra_models.read_text(sample)
    uvicorn.run(app,host="127.0.0.1",port=8017)


if __name__=="__main__":
    run()

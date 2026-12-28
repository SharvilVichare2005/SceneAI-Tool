"""Fetch only pinned weights and config. No repository code or implicit large downloads."""
import json
from pathlib import Path
import sys
from urllib.request import urlopen
from install_vision import download

MODELS = {
    "rf": ("Roboflow/rf-detr-nano","9f201577d9415f0378084748d27e68586e6b3600"),
    "det": ("PaddlePaddle/PP-OCRv5_mobile_det_safetensors","c5041d225cf951ff06900ab81a3c7d543c45e2ad"),
    "rec": ("PaddlePaddle/PP-OCRv5_mobile_rec_safetensors","485a9a9781535ad477de3b1eea5f96a2e7300d8d"),
    "qwen35": ("Qwen/Qwen3.5-2B","15852e8c16360a2fea060d615a32b45270f8a8fc"),
}
ROOT = Path(__file__).parent/"local-data"/"models"


def fetch(key):
    repo,rev=MODELS[key]
    path=ROOT/key
    path.mkdir(parents=True,exist_ok=True)
    with urlopen(f"https://huggingface.co/api/models/{repo}/revision/{rev}?blobs=true",timeout=30) as r:
        files=json.load(r)["siblings"]
    for f in files:
        name=f["rfilename"]
        if "/" in name or not name.endswith((".json",".safetensors",".jinja",".txt")):
            continue
        url=f"https://huggingface.co/{repo}/resolve/{rev}/{name}"
        if name.endswith(".safetensors"):
            download(url,path/name,f["size"],f["lfs"]["sha256"])
        elif f["size"]<32_000_000:
            with urlopen(url,timeout=45) as r:
                data=r.read(f["size"]+1)
            if len(data)!=f["size"]:
                raise ValueError(name)
            (path/name).write_bytes(data)
    print(key,"ready",flush=True)


if __name__=="__main__":
    for key in sys.argv[1:] or ("rf","det","rec"):
        fetch(key)

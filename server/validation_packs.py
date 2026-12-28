"""Tiny, isolated validation packs. Never use missing dataset labels as negatives."""
import csv
import json
from pathlib import Path
from hashlib import sha256
from urllib.request import Request, urlopen
from zipfile import ZipFile
import tarfile
import ijson
from PIL import Image
from io import BytesIO
from install_vision import download
from train_smoke import ROOT

O365 = "https://dorc.ks3-cn-beijing.ksyun.com/data-set/2020Objects365%E6%95%B0%E6%8D%AE%E9%9B%86/val/"
OI = "https://storage.googleapis.com/openimages/"
FILES = {
    "lvis.zip": ("https://dl.fbaipublicfiles.com/LVIS/lvis_v1_val.json.zip",64026968,
                 "5cae9a3c79aadb667550c2b5dcf7f4d86e059a41ec91ef690225b667e28e9ba5"),
    "boxes.csv": (OI+"v5/validation-annotations-bbox.csv",25105048,
                  "d8bbd59410af14835d7733165a7bb8a3f0213981b22dd5077b0b9f7878991ff2"),
    "classes.csv": (OI+"v7/oidv7-class-descriptions-boxable.csv",12064,
                    "1839e0e7e84130ae281f7f67413768601b031581c0c42e7fc17527b8e2a99aa9"),
    "objects.json": (O365+"zhiyuan_objv2_val.json",269422006,
                     "b5b6a043f3b36c1865240a3e23fc4cbbf627052d72b6a4428a993bf2549d4424"),
}
PACK = ROOT/"validation-v1"
LIMIT = 3
PIN = Path(__file__).with_name("validation-hashes.json")


def fetch(name):
    url,size,digest=FILES[name]
    download(url, ROOT/name, size, digest)


def photo(url):
    with urlopen(url,timeout=25) as response:
        data=response.read(8_000_001)
    if len(data)>8_000_000:
        raise ValueError("Unexpected image size")
    return data


def add(rows, source, uid, data):
    digest=sha256(data).hexdigest()
    name=f"{source}-{uid}.jpg"
    if PIN.exists() and json.loads(PIN.read_text()).get(name)!=digest:
        raise ValueError(f"Image changed: {name}")
    with Image.open(BytesIO(data)) as img:
        width,height=img.size
        img.verify()
    (PACK/name).write_bytes(data)
    rows[uid]=dict(source=source,file=name,sha256=digest,width=width,height=height,
                   split="validation",exhaustive=False,boxes=[])


def box(row, category, values):
    raw=category.strip().lower().replace("_"," ")
    label={"aeroplane":"airplane","motorbike":"motorcycle","sofa":"couch"}.get(raw,raw)
    coords=[min(1,max(0,float(x))) for x in values]
    if coords[0]<coords[2] and coords[1]<coords[3]:
        row["boxes"].append(dict(label=label,original=category,xyxy=coords))


def openimages():
    fetch("boxes.csv")
    fetch("classes.csv")
    with (ROOT/"classes.csv").open(encoding="utf8") as f:
        names={r["LabelName"]:r["DisplayName"] for r in csv.DictReader(f)}
    rows={}
    with (ROOT/"boxes.csv").open() as f:
        for r in csv.DictReader(f):
            uid=r["ImageID"]
            if uid not in rows:
                if len(rows)>=LIMIT:
                    continue
                if len(uid)!=16 or not uid.isalnum():
                    raise ValueError("Invalid image ID")
                add(rows,"openimages",uid,photo("https://open-images-dataset.s3.amazonaws.com/validation/"+uid+".jpg"))
            if r["IsGroupOf"]=="0" and r["Confidence"]=="1":
                box(rows[uid],names[r["LabelName"]],[r[k] for k in ("XMin","YMin","XMax","YMax")])
    return list(rows.values())


def objects():
    prefix=ROOT/"patch.prefix"
    if not prefix.exists():
        req=Request(O365+"images/v2/patch16.tar.gz",headers={"Range":"bytes=0-4194303"})
        with urlopen(req,timeout=40) as response:
            if response.status!=206:
                raise ValueError("Range request required")
            prefix.write_bytes(response.read(4194304))
    if sha256(prefix.read_bytes()).hexdigest()!="819015def36e1dc99e3ff059133c7c00853229558d0de595e8745f098a205a52":
        raise ValueError("Patch changed")
    photos={}
    with tarfile.open(prefix,"r|gz") as archive:
        for item in archive:
            if item.isfile() and item.name.endswith(".jpg"):
                photos[Path(item.name).name]=archive.extractfile(item).read()
                if len(photos)==LIMIT:
                    break
    return photos


def coco_format(source):
    lvis=source=="lvis"
    fetch("lvis.zip" if lvis else "objects.json")
    photos={} if lvis else objects()
    def stream(field):
        if lvis:
            with ZipFile(ROOT/"lvis.zip") as archive, archive.open("lvis_v1_val.json") as f:
                yield from ijson.items(f,field+".item",use_float=True)
        else:
            with (ROOT/"objects.json").open("rb") as f:
                yield from ijson.items(f,field+".item",use_float=True)
    rows={}
    for image in stream("images"):
        uid=image["id"]
        if lvis:
            data=photo(f"https://s3.amazonaws.com/images.cocodataset.org/val2017/{uid:012d}.jpg")
        else:
            data=photos.get(Path(image["file_name"]).name)
            if not data:
                continue
        add(rows,source,uid,data)
        if len(rows)==LIMIT:
            break
    names={r["id"]:r["name"] for r in stream("categories")}
    for ann in stream("annotations"):
        row=rows.get(ann["image_id"])
        if row and not ann.get("iscrowd"):
            w,h=row["width"],row["height"]
            x,y,bw,bh=ann["bbox"]
            box(row,names[ann["category_id"]],[x/w,y/h,(x+bw)/w,(y+bh)/h])
    return list(rows.values())


if __name__=="__main__":
    PACK.mkdir(parents=True,exist_ok=True)
    unique={}
    for source in ("openimages","lvis","objects365"):
        rows=openimages() if source=="openimages" else coco_format(source)
        if len(rows)!=LIMIT:
            raise ValueError("Incomplete pack: "+source)
        print(source,len(rows),sum(len(r["boxes"]) for r in rows),flush=True)
        for row in rows:
            unique.setdefault(row["sha256"],row)
    (PACK/"labels.json").write_text(json.dumps(list(unique.values()),indent=2))
    (PACK/"hashes.json").write_text(json.dumps({r["file"]:k for k,r in unique.items()},indent=2))

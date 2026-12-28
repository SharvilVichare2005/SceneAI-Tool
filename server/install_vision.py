"""Install optional official CPU weights with bounded, checksum-verified downloads."""
from hashlib import sha256, file_digest
from pathlib import Path
from urllib.request import urlopen
from tempfile import NamedTemporaryFile
import sys

MODELS = {
    "yoloe-26s-seg.pt": (31072171,"48f24206bc8680d60cbbfa296b0140da849669b9515058b72f5a945142df0654"),
    "yoloe-26s-seg-pf.pt": (40003064,"01605da3f2e0e5325df45d5f5eef8e40b5b5c7d085399be3c33ac638258b150a"),
    "mobileclip2_b.ts": (253794476,"35d7f213e4d75f38514e4656ad3cb91158bd33e3805d8ac349f23b186f66982f"),
}


def download(url, path, size, digest):
    if path.exists():
        with path.open("rb") as existing:
            current = file_digest(existing, "sha256").hexdigest()
        if path.stat().st_size != size or current != digest:
            raise ValueError(f"Unexpected existing file {path}")
        return
    tmp = NamedTemporaryFile(dir=path.parent, delete=False, suffix=".part")
    checksum = sha256()
    try:
        with tmp, urlopen(url, timeout=60) as response:
            while chunk := response.read(1024*1024):
                if tmp.tell()+len(chunk) > size:
                    raise ValueError("Oversized download")
                tmp.write(chunk)
                checksum.update(chunk)
            if tmp.tell()!=size or checksum.hexdigest()!=digest:
                raise ValueError("Unexpected checksum")
        Path(tmp.name).replace(path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


if __name__ == "__main__":
    for name in sys.argv[1:] or MODELS:
        download("https://github.com/ultralytics/assets/releases/download/v8.4.0/"+name,
                 Path(__file__).parent/name, *MODELS[name])
        print("Verified", name, flush=True)

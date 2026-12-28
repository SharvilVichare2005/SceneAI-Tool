"""Offline ablation: compare the same first-stage boxes with and without verification."""
from pathlib import Path

from verification import recheck
from benchmark.run import run, verify


if __name__ == "__main__":
    verify(Path("yolo26n-seg.pt"), "361fbfabab285c3237700b6bb91d7ecfa602cd945fffda8dbe1242829b71e73f")
    if Path("yolo26n-seg.onnx").exists():
        raise RuntimeError("Remove ONNX override for this experiment")
    run(recheck)

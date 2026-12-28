"""Export outside the runtime search path. Publish only after numerical parity."""
from pathlib import Path
from tempfile import TemporaryDirectory
from shutil import copyfile
import json
import os

os.environ.update(YOLO_AUTOINSTALL="false", YOLO_OFFLINE="true", CUDA_VISIBLE_DEVICES="-1")


def run():
    import numpy as np
    import onnxruntime as ort
    from ultralytics import YOLO
    from benchmark.run import cases

    output = Path("exports")
    output.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=output) as temp:
        weights = Path(temp)/"yolo26n.pt"
        copyfile("yolo26n.pt", weights)
        path = Path(YOLO(str(weights)).export(format="onnx", opset=17, device="cpu",
                                              imgsz=640, dynamic=True, simplify=False))
        session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        model = YOLO(str(weights))
        results = {}
        for name, image, _, _ in cases():
            # Capture the actual normalized tensor entering the PyTorch detector.
            size = 1280 if name=="street" else 640
            model.predict(image, imgsz=size, device="cpu", verbose=False, rect=False)
            x = model.predictor.preprocess([image])
            import torch
            with torch.inference_mode():
                raw = model.predictor.model(x)
            expected = (raw[0] if isinstance(raw,(tuple,list)) else raw).cpu().numpy()
            actual = session.run(None,{session.get_inputs()[0].name:x.cpu().numpy()})[0]
            assert actual.shape==expected.shape
            if actual.shape[1]!=84 or not np.isfinite(actual).all():
                raise ValueError("Unexpected raw COCO tensor")
            delta = np.abs(expected-actual)
            coords=float(delta[:,:4].max())
            scores=float(delta[:,4:].max())
            results[name]=dict(max_pixel_error=coords,max_score_error=scores,size=size)
            print(name,coords,scores)
            if coords>=.2 or scores>=.001:
                raise ValueError(f"Numerical mismatch on {name}")
        path.replace(output/path.name)
        (output/"parity.json").write_text(json.dumps(results,indent=2))
        print(results)


if __name__=="__main__":
    run()

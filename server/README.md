# Inference Server (DL + NLP + YOLO)

Local Python backend that replaces the Moondream cloud API used by the original
mobile app. Powers the Next.js frontend in `../web`.

## Models (all run on CPU)
| Endpoint  | Model                          | Task                          |
|-----------|--------------------------------|-------------------------------|
| /detect   | YOLOv8n                        | Object detection (COCO 80)    |
| /point    | YOLOv8n (box centers)          | Point localization            |
| /segment  | YOLOv8n-seg                    | Instance segmentation         |
| /caption  | BLIP image-captioning (base)   | Image captioning (NLP)        |
| /query    | BLIP-VQA (base)                | Visual question answering     |

> Note: `detect`/`point`/`segment` are **closed-set** (COCO 80 classes). The
> frontend uses a class picker instead of the old free-text box. `caption` and
> `query` are open-ended (true vision+language / NLP).

Weights download automatically on first request (YOLO ~6MB each, BLIP ~1GB each),
so the server starts instantly and pays the download cost only when a mode is
first used.

## Setup
```bash
# CPU-only torch keeps the install small
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
```

## Run
```bash
uvicorn main:app --reload --port 8000
```
Frontend expects it at `http://localhost:8000`.

## Local vision workflows

Run these commands in server with the project virtual environment active. Python 3.12 was used for the local CPU runs. The base YOLO26n PT checkpoint is required for export and training.

```powershell
python -m pip install -r requirements-vision.txt
python install_vision.py
python export_cpu.py
python train_smoke.py
python validation_packs.py
python -m pytest -q
```

The scripts store weights, archives, images, labels and training runs locally. No cloud service is required. Restart the API after replacing a checkpoint.

- In Analysis choose Detect and select YOLOE. Enter comma-separated object names or use All objects for prompt-free suggestions. Normalized polygon coordinates accompany detections. YOLOE suggestions remain uncertain until reviewed. Auto uses YOLOE for unfamiliar classes and the existing verification pipeline for known classes. Explicit ONNX mode uses the exported YOLO26n detector.
- The export is staged under exports and becomes selectable after numerical checks against raw PyTorch predictions on eight fixtures. CPU output is checked at 640 and 1280 pixels. The original PT model remains the default.
- The isolated COCO128 smoke run deduplicates image bytes and uses 96 train, 16 validation and 16 test images. Evaluation uses the same test split before and after fine-tuning. The pretraining corpus may overlap COCO128. This checks the workflow only. It cannot establish generalization. Candidates are never promoted automatically.
- Validation packs use three images each from LVIS v1, Objects365 v2 and Open Images. The V7 class descriptions accompany the shared V5 validation bounding boxes. Files are pinned by SHA-256. The script reads only the first 4 MiB of an Objects365 image patch. The normalized box manifest is in local-data/validation-v1/labels.json. Keep the packs out of training. Labels are partial, and missing categories must not be scored as negatives.
- Workspace training requires approved images. Each run saves an ordered data digest, class names and settings. Use the Review tab to inspect uncertain predictions. Medical, industrial and agricultural use requires separate domain-specific training and evaluation.
- Detection supports two running tasks with at most six outstanding requests. Response timeout is 90 seconds. Native operations may finish after timeout. Authenticated results without masks may be reused for 120 seconds per owner, image and settings. Anonymous mode bypasses this cache.

### Sources and usage terms

[Ultralytics YOLOE](https://docs.ultralytics.com/models/yoloe/) and YOLO26 use the [Ultralytics licensing options](https://www.ultralytics.com/license), AGPL-3.0 or an enterprise license. Check [Apple MobileCLIP](https://github.com/apple/ml-mobileclip) terms for the text encoder and [CLIP](https://github.com/ultralytics/CLIP) for the tokenizer. ONNX is Apache-2.0 and ONNX Runtime is MIT. Model export does not change the underlying weight license.

See [COCO](https://cocodataset.org/#termsofuse), [COCO128](https://docs.ultralytics.com/datasets/detect/coco128/), [LVIS](https://www.lvisdataset.org/dataset), [Objects365](https://www.objects365.org/download.html) and [Open Images](https://storage.googleapis.com/openimages/web/download_v7.html). Annotation permissions and image rights differ. Preserve source attribution and check each image's terms before reuse. Objects365 prohibits redistribution of its images. No third-party images or trained weights are included in source control.

## Additional inference engines and cancellation

From server with the existing Python environment active, run python install_extra.py to fetch the three small pinned RF-DETR and PaddleOCR checkpoints. Then run python run_local.py to initialize installed CPU engines serially before serving on 127.0.0.1:8017. This avoids competing cold starts. Optional model files stay in local-data/models. The default installer does not fetch Qwen or SAM.

- Detect → RF-DETR Nano uses the [Roboflow COCO checkpoint](https://huggingface.co/Roboflow/rf-detr-nano) (Apache-2.0). Run python -m benchmark.compare_rf for a paired CPU comparison. The eight cases are a regression test using two photos, not a general model ranking.
- Caption → PaddleOCR uses the [PP-OCRv5 mobile detector](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_safetensors) and [recognizer](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_safetensors) (Apache-2.0). Up to 64 text regions are read per request. Scores below 0.60 are displayed as uncertain. Test text recognition separately for the languages and capture conditions of interest.
- [Qwen3.5-2B](https://huggingface.co/Qwen/Qwen3.5-2B) (Apache-2.0) is optional. The explicit installer argument qwen35 requests about 4.55 GB of weights. No model download occurs when a user submits an image. The CPU and CUDA question paths and CUDA caption path were tested with the pinned checkpoint.
- [SAM 3](https://huggingface.co/facebook/sam3) requires Meta approval under its own license, the authorized Transformers checkpoint and processor files in local-data/models/sam3, and CUDA-enabled PyTorch for this adapter. Provide a phrase in Detect. This path is unverified on the CPU-only installation. The existing SAM 2 point tool remains available.

Training → Cancel training requests cancellation of an owner-scoped job. Queued work releases its slot immediately. Running work stops at the next training or validation batch boundary. Model initialization and native operations can delay that boundary. The UI polls every five seconds. Only completed jobs expose downloadable weights. Standalone mode uses the existing local identity.

For offline training on a separate, fully labeled YOLO dataset, use python train_all.py PATH_TO_DATA_YAML --epochs 3. Supply local train, val and test image directories under a common root and corresponding labels directories, a names mapping and no download instructions. Each image needs a label file, including explicit empty files for verified negatives. The script checks for byte duplicates across splits, hashes data and labels, and writes a comparison under local-data/runs. It does not combine partially labeled sources or replace the active model. Stop this standalone CLI with Ctrl+C. The web cancellation button controls API jobs only.


## Windows local CUDA runtime

The tested configuration uses an RTX 4050 Laptop GPU and a project-local CUDA 13 PyTorch runtime. The CPU environment remains intact. From server, the following commands reproduce the optional GPU installation with Python 3.12 and the existing torch 2.13 environment. The CUDA wheels total about 1.93 GB. Qwen weights add about 4.55 GB.

    python -m pip install --no-deps --target local-data/cuda --index-url https://download.pytorch.org/whl/cu130 torch==2.13.0+cu130 torchvision==0.28.0+cu130
    python install_extra.py qwen35
    python run_local.py

The launcher uses installed local CUDA wheels by default. Set SCENE_DEVICE=cpu before starting to use the base CPU environment. The model endpoint reports CUDA and optional weight availability. This flag describes runtime availability, not the device for every request. Qwen checks free GPU memory at load and can fall back to CPU. CPU inference can take minutes. The local point-mask and tiled detection pipelines stay on CPU to leave VRAM available. Run the optional browser test in web with SCENE_QWEN=1 and npx playwright test qwen.pw.ts.

For SAM 3 first obtain Meta approval at https://huggingface.co/facebook/sam3 and sign in locally with hf auth login. The separate python install_sam3.py command checks access before downloading the 3.44 GB Transformers checkpoint and verifies the weight checksum. It does not download the duplicate PT model. The UI disables SAM 3 when the checkpoint or CUDA is missing. Confirm an actual inference on your GPU before relying on the integration.

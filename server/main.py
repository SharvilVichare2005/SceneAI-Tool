"""
FastAPI inference server: a drop-in local replacement for Moondream's cloud API.

Endpoints (mirror Moondream shapes):
  GET  /health
  GET  /classes           -> COCO 80 class list (for the frontend class picker)
  GET  /model             -> current detection model + available options
  POST /model             -> {model} hot-swap YOLO model (no restart needed)
  POST /caption           -> {image_url, length}            -> {caption}
  POST /query             -> {image_url, question}          -> {answer}
  POST /detect            -> {image_url, object}            -> {objects: Region[]}
  POST /point             -> {image_url, object}            -> {points: Point[]}
  POST /segment           -> {image_url, object}            -> {path, bbox}

Run from the server/ directory:
    uvicorn main:app --reload --port 8000
"""

import hashlib
import os
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import registry
import verification
import vocabulary
import extra_models
from matching import matches, parse
from detection_queue import DetectionQueue
import studio
from time import monotonic
from functools import lru_cache

@lru_cache(maxsize=4096)
def counter(client, minute):
    return [0]

import logging
import json
from pydantic import Field
from models import manager
from image_utils import decode_image, polygon_to_svg

app = FastAPI(title="DL/NLP/YOLO Inference Server (Moondream replacement)")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS","http://localhost:3000").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


compact_mode = os.getenv("SCENE_COMPACT") == "1"
hosted_training = compact_mode and os.getenv("SCENE_COMPACT_TRAINING") == "1"
service_role = os.getenv("SCENE_SERVICE_ROLE","all")
if service_role not in ("all","inference","training"):
    raise RuntimeError("Invalid SCENE_SERVICE_ROLE")
if service_role != "all" and not os.getenv("SUPABASE_URL"):
    raise RuntimeError("Separate services require SUPABASE_URL")

issuer = os.getenv("SUPABASE_URL","").rstrip("/")
if issuer:
    import jwt
    issuer += "/auth/v1"
    jwks = jwt.PyJWKClient(issuer + "/.well-known/jwks.json")

@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    if request.method=="OPTIONS":
        return await call_next(request)
    if not issuer and request.headers.get("origin") and request.headers["origin"] not in os.getenv("CORS_ORIGINS","http://localhost:3000").split(","):
        return JSONResponse({"detail":"Origin denied"},403)
    if int(request.headers.get("content-length", "0")) > 15_000_000:
        return JSONResponse({"detail":"Upload too large"}, 413)
    if service_role != "all" and request.url.path != "/health":
        path = request.url.path.rstrip("/")
        training_route = path == "/checkpoint" or path.startswith("/api/training/")
        if training_route != (service_role == "training") and not (training_route and hosted_training and service_role == "inference"):
            return JSONResponse({"detail":"Route unavailable on this service"},404)
    if request.url.path != "/health" and issuer:
        try:
            token = request.headers.get("authorization","").removeprefix("Bearer ")
            key = await run_in_threadpool(jwks.get_signing_key_from_jwt, token)
            request.state.user = jwt.decode(token, key.key, algorithms=["ES256","RS256"], audience="authenticated", issuer=issuer, options={"require":["sub","exp"]})
        except Exception:
            return JSONResponse({"detail":"Sign in required"}, 401)
    if compact_mode and request.url.path.rstrip("/") in ("/query",):
        raise_msg = "Choose an available cloud provider for this task."
        return JSONResponse({"detail":raise_msg},503)
    if request.method == "POST":
        client = request.state.user["sub"] if issuer else request.client.host if request.client else "local"
        count = counter(client,int(monotonic()//60))
        count[0] += 1
        if count[0] > int(os.getenv("RATE_LIMIT","60")):
            return JSONResponse({"detail":"Too many requests. Retry in one minute."},429,headers={"Retry-After":"60"})
    response = await call_next(request)
    logging.getLogger("uvicorn.error").info(json.dumps({"route":request.url.path,"status":response.status_code}))
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Server"] = "SceneAI-Shield-Engine"
    return response


@app.exception_handler(Exception)
async def sanitized_exception_handler(request: Request, exc: Exception):
    if isinstance(exc, HTTPException):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
        )
    return JSONResponse(
        status_code=500,
        content={"detail": "Inference request could not be processed. Traceback sanitized."},
    )


class CaptionReq(BaseModel):
    image_url: str
    length: str = "normal"
    model: str = ""
    mode_tier: str = "high"


class QueryReq(BaseModel):
    image_url: str
    question: str
    model: str = ""
    mode_tier: str = "high"


class ObjectReq(BaseModel):
    image_url: str
    object: str = ""
    conf: float = Field(0.2, ge=0, le=1)
    model: str = ""
    mode_tier: str = "high"


class ModelReq(BaseModel):
    model: str


class ProjectCreate(BaseModel):
    name: str
    task: Literal["detection", "segmentation", "classification"] = "detection"
    description: str = ""


from training import Job, cancel, enqueue, previous, root as training_root


# The workspace API is intentionally storage-agnostic for the MVP. These records
# can be swapped for the PostgreSQL repository in server/workspace_schema.sql
# without changing the React client contract.
projects_by_user = {}
runs_by_user = previous()

def run_key(request):
    return hashlib.sha256(identity(request).encode()).hexdigest()

def identity(request):
    return request.state.user["sub"] if issuer else "local"

def _decode(image_url: str):
    """decode_image with a friendly error instead of a raw traceback."""
    try:
        return decode_image(image_url)
    except Exception:
        raise HTTPException(
            status_code=422,
            detail=(
                "Could not read the image. Re-save it as a valid JPG/PNG/WebP "
                "file, then try again."
            ),
        )


@app.get("/")
def root():
    return {
        "service": "DL/NLP/YOLO Inference Server",
        "endpoints": ["/health", "/classes", "/caption", "/query", "/detect", "/point", "/segment"],
    }


@app.get("/api/projects")
def list_projects(request:Request):
    _projects = projects_by_user.setdefault(identity(request),[])
    """List projects for the web workspace. Replace the in-memory store with Postgres in production."""
    return {"items": _projects, "total": len(_projects)}


@app.post("/api/projects", status_code=201)
def create_project(req: ProjectCreate,request:Request):
    _projects = projects_by_user.setdefault(identity(request),[])
    project = {
        "id": req.name.lower().replace(" ", "-"),
        "name": req.name.strip(),
        "task": req.task,
        "description": req.description,
        "images": 0,
        "labeled": 0,
        "updated_at": "Just now",
    }
    _projects.insert(0, project)
    return project


@app.get("/api/training/runs")
def list_training_runs(request:Request):
    _training_runs = runs_by_user.setdefault(run_key(request),[])
    return {"items": [studio.metrics(r) for r in _training_runs], "total": len(_training_runs)}


@app.post("/api/training/runs", status_code=202)
def create_training_run(req: Job,request:Request):
    if req.model=="scene-fast" and len({b.label for s in req.samples for b in s.boxes})>80:
        raise HTTPException(422,"Scene Fast supports up to 80 classes.")
    if compact_mode:
        if not hosted_training or req.model != "scene-fast":
            raise HTTPException(422,"Select Scene Fast for hosted training.")
        if sum(len(sample.boxes) for sample in req.samples)>3000:
            raise HTTPException(413,"Use at most 3,000 boxes per run.")
    return enqueue(req, runs_by_user.setdefault(run_key(request),[]),identity(request))


@app.post("/api/training/runs/{run_id}/cancel")
def cancel_training(run_id:str,request:Request):
    return cancel(runs_by_user.get(run_key(request),[]), run_id)


@app.get("/api/training/runs/{run_id}/weights")
def download_weights(run_id:str,request:Request):
    from fastapi.responses import FileResponse
    runs=runs_by_user.get(run_key(request),[])
    if not any(r["id"]==run_id and r["status"]=="completed" for r in runs):
        raise HTTPException(404,"No completed run")
    if any(r["id"]==run_id and r["model"]=="scene-fast" for r in runs):
        return FileResponse(training_root/run_id/"weights"/"head.npz",filename=run_id+".npz")
    return FileResponse(training_root/run_id/"weights"/"best.pt",filename=run_id+".pt")


@app.post("/versions")
def versions(req:studio.Revision,request:Request):
    return studio.revisions(run_key(request),req)


from evaluation import Evaluation, evaluate


@app.post("/evaluate")
def evaluate_dataset(req: Evaluation):
    return evaluate(req)


@app.post("/quality")
def quality(req:ObjectReq):
    return studio.quality(_decode(req.image_url)[1])


@app.post("/checkpoint")
def checkpoint(req:ObjectReq,request:Request):
    return studio.predict(req.model,runs_by_user.get(run_key(request),[]),_decode(req.image_url)[1],req.conf)


@app.get("/api/model-hub")
def model_hub():
    if compact_mode:
        return {"items":[{"id":"onnx","task":"detection"}]}
    return {"items": [{"id": name, "task": task} for task,names in {
        "detection/segmentation": manager.model_info()["options"],
        "detection": ["world","rtdetr"] + [k for k in ("rf","sam3") if extra_models.ready(k)] + vocabulary.options() + (["auto"] if verification.available() else []), "click": ["sam2"],
        "vision": ["blip",*registry.VISION] + (["paddle"] if extra_models.ready("det") and extra_models.ready("rec") else []) + (["qwen35"] if extra_models.ready("qwen35") else [])}.items() for name in names]}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/classes")
def get_classes():
    if compact_mode:
        from compact import engine
        return {"classes":list(engine()[1].values())}
    return {"classes": list(manager.coco_names().values())}


@app.get("/model")
def get_model():
    if compact_mode:
        return {"model":"onnx","options":["onnx"],"capabilities":{"compact":True,"paddle":True,"fastTraining":hosted_training,"segment":True,"sam3":False,"qwen35":False,"cuda":False}}
    return {**manager.model_info(), "capabilities": extra_models.capabilities()}


@app.post("/model")
def set_model(req: ModelReq):
    if compact_mode:
        if req.model != "onnx":
            raise HTTPException(422,"Only ONNX is available on this host")
        return get_model()
    try:
        return manager.set_model(req.model)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@app.post("/caption")
async def caption(req: CaptionReq):
    pil, _ = await run_in_threadpool(_decode, req.image_url)
    try:
        if compact_mode:
            if req.model != "paddle":
                raise HTTPException(422,"Select PaddleOCR for cloud text extraction.")
            from compact import read_text
            return {"caption":await run_in_threadpool(read_text,pil)}
        if req.model in ("paddle","qwen35"):
            key = "answer" if isinstance(req,QueryReq) else "caption"
            if req.model=="paddle":
                return {key:await run_in_threadpool(extra_models.read_text,pil)}
            return {key:await run_in_threadpool(extra_models.describe,pil,getattr(req,"question",""))}
        if req.model in registry.VISION:
            try:
                return {"caption": await run_in_threadpool(registry.describe, req.model, pil, "")}
            except Exception:
                logging.exception("Caption fallback to BLIP")
        text = await run_in_threadpool(manager.caption, pil, req.length)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Caption runtime unavailable")
    return {"caption": text}


@app.post("/query")
async def query(req: QueryReq):
    pil, _ = await run_in_threadpool(_decode, req.image_url)
    try:
        if req.model in ("paddle","qwen35"):
            key = "answer" if isinstance(req,QueryReq) else "caption"
            if req.model=="paddle":
                return {key:await run_in_threadpool(extra_models.read_text,pil)}
            return {key:await run_in_threadpool(extra_models.describe,pil,getattr(req,"question",""))}
        if req.model in registry.VISION:
            try:
                return {"answer": await run_in_threadpool(registry.describe, req.model, pil, req.question)}
            except Exception:
                logging.exception("VQA fallback to BLIP")
        answer = await run_in_threadpool(manager.query, pil, req.question, req.mode_tier, req.model)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Question answering unavailable")
    return {"answer": answer}


detections = DetectionQueue()


@app.post("/detect")
async def detect(req: ObjectReq, request: Request):
    owner = run_key(request) if issuer else None
    if not compact_mode and req.model not in ("world", "rtdetr", "auto", "yoloe", "onnx", "rf", "sam3"):
        info = manager.model_info()
        selected = req.model.strip().lower()
        if selected not in info["options"]:
            selected = info["model"]
        req = req.model_copy(update={"model": selected})
    if compact_mode:
        from matching import parse
        from compact import filter_color
        target,color = parse(req.object)
        # Cache boxes per authenticated user. Color changes reuse inference.
        scan = req.model_copy(update={"object":target,"model":req.model or "onnx"})
        data = await detections.execute(owner,scan,predict_objects)
        if color:
            def select():
                return {"objects":filter_color(_decode(req.image_url)[1],data["objects"],color)}
            return await run_in_threadpool(select)
        return data
    return await detections.execute(owner, req, predict_objects)


def predict_objects(req: ObjectReq):
    if compact_mode:
        from compact import detect as cpu_detect
        return {"objects":cpu_detect(_decode(req.image_url)[1],req.object,req.conf,req.model)}
    pil, npimg = _decode(req.image_url)
    try:
        if req.model in ("rf","sam3"):
            return {"objects":extra_models.detect(pil,req.object,req.conf,req.model)}
        if req.model == "yoloe":
            return {"objects": vocabulary.detect(npimg, req.object, req.conf)}
        if req.model == "onnx" and "onnx" not in vocabulary.options():
            raise HTTPException(503, "Verified ONNX export is missing. Run export_cpu.py.")
        if req.model == "auto":
            query, _ = parse(req.object)
            if query and verification.available() and not any(
                matches(label, query) for label in manager._load_detect("yolo26n").names.values()
            ):
                return {"objects": vocabulary.detect(npimg, req.object, req.conf)}
            if not verification.available():
                raise HTTPException(503, "Auto needs local YOLO26n detection and segmentation weights")
            boxes = verification.auto_detect(manager, npimg, req.object, req.conf)
            return {"objects": boxes}
        if req.model in ("world","rtdetr"):
            if req.model == "world" and not req.object.strip():
                raise HTTPException(422, "Enter a prompt")
            return {"objects": registry.boxes(npimg, req.object, req.conf, req.model)}
        objs, _ = manager.detect(npimg, req.object, req.conf, req.model)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Detection runtime unavailable")
    return {"objects": objs}


@app.post("/point")
async def point(req: ObjectReq, request: Request):
    if compact_mode:
        rows = await detect(req,request)
        return {"points":[{"x":(b["x_min"]+b["x_max"])/2,"y":(b["y_min"]+b["y_max"])/2,"label":b["label"]} for b in rows["objects"]]}
    _, npimg = await run_in_threadpool(_decode, req.image_url)
    try:
        pts = await run_in_threadpool(manager.points, npimg, req.object, req.conf, req.model)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Point runtime unavailable")
    return {"points": pts}


@app.post("/segment")
async def segment(req: ObjectReq,request: Request):
    if compact_mode:
        from compact import outline
        boxes = (await detect(req,request))["objects"]
        if not boxes:
            raise HTTPException(422,"No matching object found.")
        def extract():
            image = _decode(req.image_url)[1]
            poly,rect = outline(image,boxes[0])
            path,bbox = polygon_to_svg(poly,rect,image.shape[1],image.shape[0])
            return {"path":path,"bbox":bbox}
        return await run_in_threadpool(extract)
    _, npimg = await run_in_threadpool(_decode, req.image_url)
    res = await run_in_threadpool(manager.segment, npimg, req.object, req.conf, req.model)
    if res is None:
        return {"path": "", "bbox": [0, 0, 0, 0]}
    (poly, bbox_px), (W, H) = res
    path, bbox = polygon_to_svg(poly, bbox_px, W, H)
    return {"path": path, "bbox": bbox}

class Click(BaseModel):
    image_url: str
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)


@app.post("/mask")
async def click_mask(req: Click,request: Request):
    if compact_mode:
        from compact import outline
        boxes = (await detect(ObjectReq(image_url=req.image_url,model="onnx"),request))["objects"]
        selected = [b for b in boxes if b["x_min"]<=req.x<=b["x_max"] and b["y_min"]<=req.y<=b["y_max"]]
        if not selected:
            return {"polygon":[]}
        return {"polygon":await run_in_threadpool(lambda: outline(_decode(req.image_url)[1],selected[0])[0])}
    _, image = await run_in_threadpool(_decode, req.image_url)
    return {"polygon": await run_in_threadpool(registry.mask, image, req.x, req.y)}

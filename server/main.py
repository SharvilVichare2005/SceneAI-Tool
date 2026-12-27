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

from datetime import datetime, timedelta, timezone
import base64
import hashlib
import hmac
import os
import secrets
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import registry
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
    if request.url.path != "/health" and issuer:
        try:
            token = request.headers.get("authorization","").removeprefix("Bearer ")
            key = await run_in_threadpool(jwks.get_signing_key_from_jwt, token)
            request.state.user = jwt.decode(token, key.key, algorithms=["ES256","RS256"], audience="authenticated", issuer=issuer, options={"require":["sub","exp"]})
        except Exception:
            return JSONResponse({"detail":"Sign in required"}, 401)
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


from training import Job, enqueue, previous, root as training_root

class Credentials(BaseModel):
    email: str
    password: str


AUTH_SECRET = os.environ.get("AUTH_SECRET", secrets.token_hex(32))
TOKEN_TTL_HOURS = 24
_users: dict[str, dict[str, str]] = {}


def _password_hash(password: str, salt: str | None = None) -> tuple[str, str]:
    """Hash passwords with a per-user salt without storing plaintext."""
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 310_000)
    return salt, base64.b64encode(digest).decode()


def _issue_token(email: str) -> str:
    expires = int((datetime.now(timezone.utc) + timedelta(hours=TOKEN_TTL_HOURS)).timestamp())
    payload = f"{email}|{expires}"
    signature = hmac.new(AUTH_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
    return base64.urlsafe_b64encode(f"{payload}|{signature}".encode()).decode()


def _current_user(authorization: str | None = Header(default=None)) -> dict[str, str]:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        email, expires, signature = base64.urlsafe_b64decode(authorization[7:]).decode().rsplit("|", 2)
        payload = f"{email}|{expires}"
        expected = hmac.new(AUTH_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected) or int(expires) < int(datetime.now(timezone.utc).timestamp()):
            raise ValueError
        return {"email": email, "name": _users.get(email, {}).get("name", email.split("@")[0])}
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(status_code=401, detail="Invalid or expired session")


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


@app.post("/api/auth/register", status_code=201)
def register(credentials: Credentials):
    email = credentials.email.strip().lower()
    if "@" not in email or len(credentials.password) < 8:
        raise HTTPException(status_code=422, detail="Use a valid email and a password of at least 8 characters")
    if email in _users:
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    salt, password_hash = _password_hash(credentials.password)
    _users[email] = {"name": email.split("@")[0].replace(".", " ").title(), "salt": salt, "password_hash": password_hash}
    return {"token": _issue_token(email), "user": {"email": email, "name": _users[email]["name"]}}


@app.post("/api/auth/login")
def login(credentials: Credentials):
    email = credentials.email.strip().lower()
    user = _users.get(email)
    if not user:
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    _, candidate_hash = _password_hash(credentials.password, user["salt"])
    if not hmac.compare_digest(candidate_hash, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    return {"token": _issue_token(email), "user": {"email": email, "name": user["name"]}}


@app.get("/api/auth/me")
def current_user(user: dict[str, str] = Depends(_current_user)):
    return {"user": user}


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
    return enqueue(req, runs_by_user.setdefault(run_key(request),[]),identity(request))


@app.get("/api/training/runs/{run_id}/weights")
def download_weights(run_id:str,request:Request):
    from fastapi.responses import FileResponse
    runs=runs_by_user.get(run_key(request),[])
    if not any(r["id"]==run_id and r["status"]=="completed" for r in runs):
        raise HTTPException(404,"No completed run")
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
    return {"items": [{"id": name, "task": task} for task,names in {
        "detection/segmentation": manager.model_info()["options"],
        "detection": ["world","rtdetr"], "click": ["sam2"],
        "vision": ["blip",*registry.VISION]}.items() for name in names]}


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/classes")
def get_classes():
    return {"classes": list(manager.coco_names().values())}


@app.get("/model")
def get_model():
    return manager.model_info()


@app.post("/model")
def set_model(req: ModelReq):
    try:
        return manager.set_model(req.model)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))


@app.post("/caption")
async def caption(req: CaptionReq):
    pil, _ = await run_in_threadpool(_decode, req.image_url)
    try:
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
        if req.model in registry.VISION:
            try:
                return {"answer": await run_in_threadpool(registry.describe, req.model, pil, req.question)}
            except Exception:
                logging.exception("VQA fallback to BLIP")
        answer = await run_in_threadpool(manager.query, pil, req.question, req.mode_tier, req.model)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Question answering unavailable")
    return {"answer": answer}


@app.post("/detect")
async def detect(req: ObjectReq):
    _, npimg = await run_in_threadpool(_decode, req.image_url)
    try:
        if req.model in ("world","rtdetr"):
            if req.model == "world" and not req.object.strip():
                raise HTTPException(422, "Enter a prompt")
            return {"objects": await run_in_threadpool(registry.boxes, npimg, req.object, req.conf, req.model)}
        objs, _ = await run_in_threadpool(manager.detect, npimg, req.object, req.conf, req.model)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Detection runtime unavailable")
    return {"objects": objs}


@app.post("/point")
async def point(req: ObjectReq):
    _, npimg = await run_in_threadpool(_decode, req.image_url)
    try:
        pts = await run_in_threadpool(manager.points, npimg, req.object, req.conf, req.model)
    except (ImportError, ModuleNotFoundError):
        raise HTTPException(503,"Point runtime unavailable")
    return {"points": pts}


@app.post("/segment")
async def segment(req: ObjectReq):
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
async def click_mask(req: Click):
    _, image = await run_in_threadpool(_decode, req.image_url)
    return {"polygon": await run_in_threadpool(registry.mask, image, req.x, req.y)}

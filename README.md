# SceneAI Studio

[Open the hosted studio](https://sceneai-tool-production.up.railway.app) | [Admin sign-in](https://sceneai-tool-production.up.railway.app/login/admin)

[Check the live services](https://github.com/SharvilVichare2005/SceneAI-Tool/actions/workflows/health.yml) · [Fix predictions and recover from outages](docs/maintenance.md)

### Vision studio

![SceneAI Vision Studio in 3D view with two bicycle detections on the alpine cycling sample](images/sceneai-vision-studio.jpg)

Open [Analyze image](https://sceneai-tool-production.up.railway.app/analysis) and upload a photo. Use **Point** to locate objects, **Labels** to compare with the original and **3D view** to separate the annotation and image layers. The 3D preview illustrates the layers and does not estimate depth. **Caption** on the hosted service summarizes detected objects and sampled colors.

Car searches combine a full frame with 16 overlapping tiles, then merge duplicate boxes. Authenticated color queries reuse cached proposals for two minutes. Vehicle color searches check paint coverage away from windows and neighboring cars. The filter favors fewer false matches. It can miss pale blue, distant, cropped or partially hidden cars. Confirm results against the original before using them as labels.

The hosted demo uses a separate CPU service for YOLO26n detection and point prompts. To build it, export the verified model with `server/export_cpu.py`, include `exports/yolo26n.onnx` in an isolated build context alongside the server Python modules, and build with `server/Dockerfile.compact`. Configure `SUPABASE_URL` for JWT checks. Keep the worker private. The compact worker supports cloud segmentation with GrabCut and Scene Fast classifier training. Full YOLO fine-tuning, SAM 3, PaddleOCR, and Qwen require a separate full worker with their dependencies and weights. Trial availability depends on the remaining hosting allowance.

A computer vision workspace for annotation, segmentation, dataset review and model training.

## Admin portal

On the [local sign-in page](http://127.0.0.1:3000/login), choose **Are you an admin? Open admin portal** or go directly to [admin sign-in](http://127.0.0.1:3000/login/admin). Set `ADMIN_EMAIL` on the server. Register that email through regular sign-up and verify it before opening the portal. Local and hosted accounts are separate. The portal lists members, supports role changes and protects the owner account. Local mail previews are for development on a trusted PC only.

Google OAuth uses Supabase in hosted mode. Local mode disables the Google button. Allow the site's `/auth/callback`, `/auth/callback?admin=1` and `/auth/callback?reset=1` URLs in Supabase. Configure Google's provider credentials in Supabase and use the Supabase callback URL in Google Cloud.

## Service layout

| Service | Responsibilities | Configuration |
| --- | --- | --- |
| Web | Next.js, collaboration and authenticated proxy | `Dockerfile.web`, `railway.web.toml`, health at `/api/health` |
| Data | Supabase Auth, Postgres and private image storage | [Fresh project SQL](supabase_schema.sql) |
| Inference | Detection, SAM 3, OCR and evaluation | `INTERNAL_AI_BACKEND_URL` |
| Training | Jobs, cancellation, weights and checkpoint prediction | `INTERNAL_TRAINING_BACKEND_URL`, defaults to inference |

Build the web image from the repository root with the two public Supabase build arguments from [web/.env.example](web/.env.example). Set them again at runtime with the server-only variables. Provide persistent writable storage for `SCENE_TEAM_DIR`. Keep provider keys and model files out of Git. The optional provider integrations need a random 32-byte base64 `CLOUD_KEY_SECRET`.

Run the Python services from `server` with the same `SUPABASE_URL` and respective `SCENE_SERVICE_ROLE` values `inference` and `training`. Use private networking or trusted HTTPS endpoints. Both expose `/health`. Keep one training worker with persistent storage for `runs/scene`. The default `all` role retains single-server operation. The root Dockerfile bundles the web and CPU API. GPU models require a CUDA host with separately installed weights. A hosted service cannot reach your PC through its own localhost.

## Verification

Run `python -m pytest -q` in `server`. In `web`, run `npm test`, `npm run build` and then `node scripts/test-admin.mjs` with local mode enabled. The admin check uses a temporary SQLite database, local email previews and Chrome. It covers redirects, password login, role changes and protected accounts.

## Vision tools

See the [server setup](server/README.md) for open-vocabulary detection, RF-DETR, PaddleOCR, Qwen3.5, CUDA, queue cancellation, training and ONNX export. Review [benchmark results](server/benchmark/README.md) before choosing a model or threshold.

For approved SAM 3 accounts, run `python install_sam3.py` in the server environment. The installer checks the upstream SHA-256 before enabling the model. The local RTX 4050 test produced one bus mask and four person masks on the Ultralytics sample image.

![SceneAI analysis workspace](images/observatory-layers.png)

[Mobile preview](images/observatory-mobile.png) | [Evaluation](images/evaluation.png)

[Team collaboration and Railway deployment](docs/cloud.md) · Use Node 24 for the SQLite collaboration service.


Create a project, upload images, review predictions, then download images and labels as COCO or YOLO archives.

![SceneAI landing page](images/scene-studio.png)

```mermaid
flowchart LR
  Browser --> Next[Next.js web]
  Next -->|Bearer JWT| API[FastAPI]
  API --> Models[Local model cache]
  Browser -->|RLS| DB[Supabase profiles and projects]
  Browser -->|Signed downloads| Storage[Private images]
  Next --> Auth[Supabase Auth]
  Expo --> Auth
  Expo -->|User key| Moondream
```

## Local workstation

For a single-person installation without Supabase, set NEXT_PUBLIC_SCENE_LOCAL=1 in web/.env.local, leave NEXT_PUBLIC_SUPABASE_URL unset and set INTERNAL_AI_BACKEND_URL=http://127.0.0.1:8017. Restart Next after changes. Never deploy this mode on a shared network. The local API does not require login. Use one browser origin consistently because localhost and 127.0.0.1 have separate storage.

### Local sign-in

Open /login on the loopback web server. Choose Sign up, enter your email and use a password of 12 to 256 characters. Without SMTP, open the newest text file in .scene-auth/mail beside the web folder and follow its link in the same browser. This previews mail on the local computer and does not establish ownership of a real inbox. For a separate sender on Windows, run [Setup SceneAI Mail.cmd](<Setup SceneAI Mail.cmd>). Enter the sender address, SMTP host and port, username and app password in the local window. The setup sends one code to that address and saves the settings only after you enter it. Windows encrypts .scene-auth/smtp.windows for the current user. The local app reads it on the next request. Keep the app and setup under the same Windows user.

For manual setup, configure SMTP_HOST, SMTP_PORT, SMTP_FROM, SMTP_USER and SMTP_PASS together in web/.env.local, or provide SCENE_SMTP_URL and SCENE_MAIL_FROM. Restart Next.js after editing environment values. Environment settings take priority over the Windows file. Port 465 uses implicit TLS and port 587 requires STARTTLS. To disable preview fallback set SCENE_MAIL_MODE=smtp. Hosted Supabase authentication has its own email configuration. The local Google button remains disabled.

The local service adapts Axiom AI's account flow with independent SceneAI records. Email links and six-digit codes expire after 30 minutes and can be used once. Remembered sessions expire after seven days. Password resets revoke previous sessions. The guest workspace uses the original IndexedDB data. Account projects and images live in .scene-auth/accounts.db and are scoped to the signed-in user. Protect that directory and exclude it from uploads. The local inference server and training history remain shared on this computer. Use Supabase mode for a hosted installation.


On this Windows checkout dependencies are installed. To restart after closing the services, run each command in a separate PowerShell window from the folder containing docker-compose.yml.

```powershell
Set-Location server
.venv/Scripts/python -m uvicorn main:app --env-file .env --host 127.0.0.1 --port 8017
```

```powershell
Set-Location web
npm run dev -- -H 127.0.0.1
```

```powershell
Set-Location MobileApp
npx expo start --localhost --port 8097
```

Open http://localhost:3000/datasets for projects or http://localhost:3000/analysis for a single photo. Local files live in IndexedDB. Clearing site data removes them. Export a ZIP for backup. The landing page can run YOLO26 on an uploaded photo without adding it to a project. For a connected account, disable local mode and configure the credentials below.

## Local setup

Start in the inner SceneAI-Tool-main folder containing docker-compose.yml. Use Node 24. For a public UI preview run npm ci and npm run dev inside web, then open http://localhost:3000. Authentication, inference through the proxy and saved projects need configuration.

1. For a **new Supabase project only**, review and run supabase_schema.sql once. Do not layer this over existing profile policies or triggers. Existing installations require a separately reviewed migration and profile backfill. Enable email confirmation, configure Google credentials and set the email OTP length to six. Put both {{ .ConfirmationURL }} and {{ .Token }} in the magic-link template. Add http://localhost:3000/auth/callback and http://localhost:3000/auth/callback?reset=1 to redirect URLs. Complete PKCE links in the same browser. Use asymmetric signing keys.
2. Copy web/.env.example to web/.env.local. Set the public project values. Supply the service role only on the web server for account deletion and role changes. Verify the configured owner's email, open /profile and activate workspace owner access. Never put the service role in a public variable.
3. From server, create a clean Python environment with a supported PyTorch wheel. Install requirements, set SUPABASE_URL in the environment and run the API. Example PowerShell commands follow.

```powershell
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt
.venv/Scripts/python -m uvicorn main:app --env-file .env --port 8000
```

Copy server/.env.example to server/.env first. **Without SUPABASE_URL the API is local-only development software with unauthenticated inference.** Keep it on loopback. Docker Compose reads the root .env instead. Run docker compose up --build after configuring it. Its standalone Postgres container does not provision Supabase.

4. Run npm ci and npm run dev in web. Go to /datasets. Upload JPEG, PNG or WebP files up to 10 MiB. The workspace re-encodes stored images as JPEG up to 4096 pixels on the longest edge. Keep originals separately. Select a model and run auto-label on empty images. Save before switching. Ctrl/Cmd+Z undoes edits, Shift adds redo, Escape cancels a shape and Ctrl/Cmd+K opens navigation. Press B for boxes, P for polygons or H for pan. Click the minimap to move the viewport. Download a ZIP. Use consistent box or polygon labels for a given YOLO task.
5. In MobileApp copy .env.example to .env and configure Supabase for sign-in. Add mobileapp://auth to Supabase redirects and use a development build with that scheme. Run npm ci then npx expo start. Set EXPO_PUBLIC_SCENE_URL to your HTTPS Railway origin for SceneAI inference. See [mobile configuration](docs/cloud.md#mobile-workspace) for data storage and provider behavior.

| Variable | Scope | Purpose |
|---|---|---|
| NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY | web | Supabase project and public key |
| ADMIN_EMAIL, SUPABASE_SERVICE_ROLE_KEY | web server only | Owner bootstrap and privileged operations |
| INTERNAL_AI_BACKEND_URL | web server | Defaults to http://127.0.0.1:8000 |
| SUPABASE_URL | API | JWT issuer and public key discovery |
| CORS_ORIGINS, RATE_LIMIT | API | Comma-separated origins and per-process POST limit per minute |
| YOLO_MODEL | API | Initial detector |
| EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY | Expo | Optional mobile authentication |

## API and models

See /docs on port 8000 and [OpenAPI](server/openapi.json). GET /health is public. GET /classes, /model and /api/model-hub describe options. POST /model changes the shared default. POST /detect, /point, /segment, /caption and /query accept image_url as a base64 data URL. POST /mask adds normalized x and y and returns pixel vertices. Regenerate web types from web with npx openapi-typescript ../server/openapi.json -o types/openapi.ts --default-non-nullable false.

| Model | Usage |
|---|---|
| YOLO26, YOLO11, YOLOv8 n/s/m/l/x | Detection, points and segmentation. Matching local .onnx files take precedence over .pt |
| RT-DETR L, YOLO-World v2 S | Dataset detection. Supply comma-separated terms for World |
| SAM 2.1 Tiny | Click an object in the dataset editor |
| BLIP, SmolVLM 500M, Qwen3-VL 2B | Caption and questions. Local vision fallback uses BLIP |
| Florence-2 base | Caption or OCR in question mode |
| Moondream | Mobile cloud inference |

Weights download on first use. Provide persistent disk, enough RAM and network access. Ultralytics is AGPL-3.0 or separately commercially licensed. Check upstream model and dataset terms before distribution. No hosted free-tier quota is guaranteed. YOLO-World may need additional CLIP dependencies.

## Verification and deployment

- In web run npm test, npm run lint, npx tsc --noEmit and npm run build. Run npx playwright test with Chrome locally. CI uses bundled Chromium. Enable optional hooks from a Git checkout with git config core.hooksPath .githooks.
- In server install pytest and httpx then run python -m pytest. In MobileApp run npx tsc --noEmit.
- For Vercel choose web as root. Set the web variables, the HTTPS API origin and production auth callbacks. Check request size and timeout limits before sending large images.
- For Render or Railway choose server as root and deploy its Dockerfile on port 8000. Set SUPABASE_URL, CORS_ORIGINS and YOLO_MODEL. Use /health for readiness and a persistent model cache. Test model downloads, inference latency and memory on target hardware before routing traffic.
- Connected projects use Supabase. Legacy FastAPI project records are process-local. Training uses a single background worker, with history and weights in server/runs/scene. Mount that directory on persistent storage. Use one API process per training directory. Avoid simultaneous model swaps across users. The in-process limiter is per replica. Use an external gateway for production quotas.
- [Earlier architecture and screenshots](docs/previous-overview.md) are historical and do not describe the current authentication setup.

## Dataset workspace

Open a project under /datasets. Use the model selector and minimum confidence slider to control auto-labeling. Approved images are skipped, including intentional negatives. The original upload name is retained for search on new images. Exports use the stored image identifier so labels and files stay paired.

- **Annotate**. Move shapes with the Move tool, lock or hide layers for the current edit session and change stacking order. Save or discard edits before switching images. Approve or flag the image, then add searchable tags or notes.
- **Review**. Filter by decision, missing labels, health issues or low confidence. Uncertain images are ordered by the weakest prediction below 50%. Select results applies across pages. Bulk decisions affect the selected images only.
- **Health**. Send normalized previews to FastAPI to measure exposure and detail. Exact duplicates are identical decoded previews. Similarity uses a 64-bit difference hash, at most four differing bits and a brightness difference below 18. These are heuristics. Review the underlying images before deciding what to keep. Rename a class across a project here. A saved version precedes each rename.
- **Versions**. Save a named snapshot of label and review metadata. Restoring matches existing paths and retains later uploads. A backup is made first. The SQLite database at server/runs/scene/versions.db contains metadata, including notes and file names. Back up this directory separately. Local mode shares one API identity on the machine. Private deployments require Supabase JWT configuration on the API as well as the web app. Snapshots do not back up image bytes.
- **Compare**. Select two detectors, including completed training runs. The time includes model loading and network latency. Inspect the overlays and confirm before applying either prediction. Confidence is a detection score, not measured accuracy.

At /training, select runs for side-by-side metrics and training curves. The precision, recall, mAP50–95 and box loss come from results.csv. Compare scores only on comparable validation sets. The model selector shows trained weights using the first eight characters of the run ID.

At /video, choose 5–30 samples and an interval. Tracking starts at the current playhead. Adjacent detections of the same class are linked greedily by overlap (IoU of at least 0.25). Exports contain sample times, normalized bounding boxes, labels, scores and track IDs. Tracks can split when objects disappear or move quickly.

The web proxy exposes POST /api/inference/quality, /api/inference/versions and /api/inference/checkpoint. FastAPI exposes the corresponding /quality, /versions and /checkpoint endpoints. Only completed checkpoints belonging to the API identity can be selected. The request never specifies a weights path.

### Reference workflows

The workspace uses original SceneAI components. Design references include [Roboflow datasets](https://docs.roboflow.com/datasets), [CVAT editor](https://docs.cvat.ai/docs/annotation/annotation-editor/), [X-AnyLabeling](https://github.com/CVHub520/X-AnyLabeling), [Ultralytics projects](https://docs.ultralytics.com/platform/train/projects) and [Supervisely labeling analytics](https://docs.supervisely.com/labeling/labeling-performance).

## Training and evaluation

Save at least two labeled images, expand **Train YOLO26 nano**, select 1–50 epochs and start. The API supports up to 100 labeled images and a 14.5 MB web request, subject to the hosting provider’s upload limit. It trains on bounding boxes, splits in upload order and reserves at least one image for validation. Select a 10–50% validation holdout, choose the base model and optionally train only on approved images. Use a larger, representative dataset before interpreting metrics. The training page polls every five seconds and offers best.pt after completion. Only load weights from a trusted source.

Use GET and POST /api/training/runs on FastAPI or /api/training via the web frontend. GET /api/training/runs/{run_id}/weights returns completed weights for the current account. The worker decodes JPEG, WebP or PNG data URLs and constructs its own YOLO directory, with temporary files removed after training. Restarting the server interrupts active runs. Jobs do not resume automatically.

For the optional live browser test use $env:SCENE_LIVE='1' then npx playwright test workspace.pw.ts from web with both local servers running and the Ultralytics sample image installed under server/.venv. Playwright uses isolated browser storage.

## Optional cloud vision

Use a free-only account with paid billing disabled. Generate a private CLOUD_KEY_SECRET via node -e "console.log(require('crypto').randomBytes(32).toString('base64'))". Set the relevant VISION_GEMINI, VISION_GROQ, VISION_HUGGINGFACE or VISION_OPENROUTER variable to a vision model ID available on your free plan. OpenRouter requires the :free suffix. Free quotas change. Check the provider account before use. Save a personal API key in Settings, then choose the cloud model for caption or query. An encrypted HttpOnly cookie binds the key to that browser, user and provider for 30 days. Failed requests fall back to local BLIP, which may download weights.

## Prepare and evaluate datasets

See the [workflow guide and platform comparison](docs/platform-comparison.md) for COCO imports, reproducible YOLO splits, training augmentation, evaluation metrics and error review.


### Cloud training

Under Projects, label and approve at least two images. Put examples of each class in the training portion before the validation split. Select Scene Fast, run training and review held-out crop accuracy in Training. Choose the completed run under Projects for predictions. This fits a classifier using color and texture features while keeping YOLO26n proposals fixed. It cannot recover objects missing from those proposals.

The compact Docker image enables authenticated training with SCENE_COMPACT_TRAINING=1. Runs use worker storage, which can reset during redeployment. Download the NPZ weights before redeploying. These are classifier parameters, not complete YOLO checkpoints. The hosted app requires INTERNAL_AI_BACKEND_URL and never falls back to a workstation.

### Free interactive compute

PaddleOCR runs directly on the hosted CPU worker through RapidOCR with the PP-OCRv4 detection and recognition models. In Analyze image, choose Caption and PaddleOCR.

For full YOLO26n training use Projects and approve labeled examples, then select Full YOLO26n training. For SAM 3 use Segment. For Qwen3.5-2B choose Caption or Query. Select Prepare Colab transfer and open the [SceneAI notebook](https://colab.research.google.com/github/SharvilVichare2005/SceneAI-Tool/blob/main/SceneAI.ipynb). Use a free runtime, run the cells interactively, and enter the private one-use code. The SAM 3 cell additionally needs a read token with access to facebook/sam3. Never put tokens into the notebook source.

The API transfers selected images or approved samples to the chosen Colab session. Input expires after ten minutes or on first claim. A new transfer replaces the previous unclaimed one. The single web process holds transfers in memory, so a restart clears them. Use Check notebook result within two hours of claiming. Text and summaries return to SceneAI. Download masks, weights and ONNX files from the notebook Files panel before ending the session. Free accelerator availability varies. The notebook is interactive and does not run a public inference server.

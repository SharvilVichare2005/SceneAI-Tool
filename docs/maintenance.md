# Keeping SceneAI running

The deployed website uses Railway for the web app and private CPU worker, Supabase for account sign-in and project storage, and optional interactive Google Colab sessions. It does not need Codex to process requests. Keep access to those accounts and the GitHub repository.

## When a prediction is wrong

1. In **Analyze image**, use the original image without existing labels. Turn off 3D view and toggle Labels to compare the input with the predictions.
2. In Detect or Point, lower **Minimum confidence** to look for missed objects or raise it to reduce false positives. Start at 20% and change by five percentage points. A confidence score is not a guarantee. For an uncertain color, try the object alone first.
3. Choose **Correct result**. Remove false matches, edit a label, tap to add a point, or tap opposite corners to add a box. For a misplaced box or point, remove it and add it again. To replace a segment, mark its boundary in order. Edit OCR, captions or answers against the visible image.
4. Choose **Apply corrections** and **Export review** before changing the prompt, settings or image. The JSON contains the original and edited results, prompt and dimensions. Keep it with the source image. **Export COCO** saves detection annotations with the placeholder filename `image.jpg`. The review is temporary and does not retrain the models.
5. For repeat mistakes, correct the source images in **Projects**, approve their labels and reserve different images from different scenes for validation. Compare misses and false positives against your previous model before switching. Scene Fast changes classification only. Full detector training is interactive in Colab. Notebook outputs and external providers require their own validation. Never auto-approve model guesses as training labels.

## When the site is slow or unavailable

- Run [Check live SceneAI](https://github.com/SharvilVichare2005/SceneAI-Tool/actions/workflows/health.yml) from GitHub Actions using **Run workflow** on main. This is a manual check to avoid constant traffic. A pass verifies routing and anonymous access protection, not AI accuracy. Test a known photo while signed in too.
- Check [web health](https://sceneai-tool-production.up.railway.app/api/health) and [vision health](https://sceneai-tool-production.up.railway.app/api/inference/health). Allow time for a sleeping service to start. If both fail, check the Railway workspace usage, deployment logs and domain. If only vision fails, check sceneai-vision and INTERNAL_AI_BACKEND_URL. Redeploy the last working revision if a new build broke the service.
- A 401 on a protected API when signed out is expected. If login fails, check the Supabase project status, restore it if paused and verify the OAuth redirect settings. Never publish tokens or environment variables.
- A 429 means the queue is full or the user's rate limit was reached. Wait one minute and retry once. The worker defaults to 60 POST requests per user per minute. Keep the guard enabled. Check training history before resubmitting a timed-out job.
- Keep backups of the Supabase database, storage objects, team data, approved labels and trained weights. Test restoring backups. Worker files, in-memory transfer codes and Colab output may disappear on restart or redeployment. Export them first.
- Review [Railway usage](https://railway.com/dashboard), [Supabase usage](https://supabase.com/dashboard) and the account billing settings regularly. Free quotas change and can interrupt service. Colab sessions expire and may lack accelerator capacity.

## Deployment configuration

The production web service uses Dockerfile.web and /api/health. The private worker uses server/Dockerfile.compact and a separately staged ONNX export. The root Dockerfile is for a different, combined setup. Keep one web replica while notebook transfers use process memory.

The web service settings are tracked in .railway/railway.ts. From the repository root, install the SDK with `npm ci --prefix .railway`, check the linked Railway project and run `railway config plan`. Review changes before using `railway config apply`. Variables and the private worker are unmanaged by this file. Do not commit secrets.

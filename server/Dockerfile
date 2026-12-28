FROM python:3.14-slim AS deps
COPY requirements.txt .
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt
FROM python:3.14-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 && useradd -m scene
COPY --from=deps /install /usr/local
WORKDIR /home/scene
COPY --chown=scene *.py ./
USER scene
EXPOSE 8000
CMD ["sh","-ec","test -n \"$SUPABASE_URL\" && exec python -m uvicorn main:app --host 0.0.0.0 --port \"${PORT:-8000}\""]

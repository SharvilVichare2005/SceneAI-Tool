FROM node:24-bookworm-slim AS web
WORKDIR /build
COPY web/package*.json web/.npmrc ./
RUN npm ci
COPY web/ ./
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SCENE_LOCAL=0 SCENE_STANDALONE=1
RUN test -n "$NEXT_PUBLIC_SUPABASE_URL" && test -n "$NEXT_PUBLIC_SUPABASE_ANON_KEY" && npm run build

FROM python:3.14-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 gosu tini libstdc++6 && useradd -m scene
COPY server/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu 'torch>=2.15' 'torchvision>=0.29.2' && pip install --no-cache-dir -r /tmp/requirements.txt
COPY --from=web /usr/local/bin/node /usr/local/bin/node
COPY --from=web /build/.next/standalone/ /app/web/
COPY --from=web /build/.next/static/ /app/web/.next/static/
COPY --from=web /build/public/ /app/web/public/
COPY server/*.py /app/api/
COPY cloud.sh /app/cloud.sh
RUN sed -i 's/\r$//' /app/cloud.sh && bash -n /app/cloud.sh && node -e "require('node:sqlite')" && test -f /app/web/server.js
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PYTHONDONTWRITEBYTECODE=1
EXPOSE 3000
ENTRYPOINT ["tini","-g","--","bash","/app/cloud.sh"]

FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS ui
WORKDIR /ui
COPY package*.json ./
RUN npm ci
COPY dashboard.jsx art.js orbits.js theme.css build.mjs studio.jsx studio.css datasets.mjs live.jsx live.css accounts.jsx accounts.css review.jsx integration.mjs direct.jsx monitor.jsx ./
RUN npm run build

FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN apt-get update && apt-get install -y --no-install-recommends age curl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY requirements-linux.lock ./
RUN pip install --no-cache-dir -r requirements-linux.lock && pip check && useradd -u 10001 -M guard
COPY accounts.py imports_api.py app.py engine.py workflow.py guard_mcp.py index.html live_api.py live_schema.sql agentguard_live.py agentguard_live.mjs live_example.py ./
COPY --from=ui /ui/dashboard.js ./
COPY cloud_backup.py reliability.py direct.py monitoring.py ./
USER guard
CMD ["uvicorn","app:app","--host","0.0.0.0","--port","8000","--limit-concurrency","32","--no-proxy-headers"]

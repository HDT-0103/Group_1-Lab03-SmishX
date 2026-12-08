# syntax=docker/dockerfile:1
FROM node:24.12.0-bookworm-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/tsconfig.json frontend/vite.config.ts ./
COPY frontend/src ./src
COPY frontend/public ./public
RUN npm run build

FROM python:3.12-slim-bookworm AS dependencies
WORKDIR /build
COPY backend/requirements-runtime.txt ./requirements-runtime.txt
RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --no-deps -r requirements-runtime.txt \
    && /opt/venv/bin/pip check

FROM python:3.12-slim-bookworm AS runtime
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_ENV=production \
    FRONTEND_DIST_PATH=/app/frontend
WORKDIR /app
RUN groupadd --gid 10001 viguard \
    && useradd --uid 10001 --gid 10001 --no-create-home viguard
COPY --from=dependencies /opt/venv /opt/venv
COPY backend/app ./app
COPY backend/recorded_runs/smishx ./recorded_runs/smishx
# Served only when RESEARCH_ARTIFACT_PATH=/app/research_release is set.
COPY backend/research_release ./research_release
COPY --from=frontend /build/frontend/dist ./frontend
# Application/build files remain root-owned and read-only to the runtime user.
USER 10001:10001
EXPOSE 10000
CMD ["python", "-m", "app.serve"]

# SmishX backend (API v1). One image for: a VM with docker compose (deploy/docker-compose.yml),
# a laptop (deploy/local/), and Render free (deploy/README.md, "Option C"). linux/arm64 and amd64.
# No Chrome / Node: screenshots come from Jina Reader (SCREENSHOT_PROVIDER=jina).
# The Puppeteer image for paper-style benchmarks stays in worker/Dockerfile.
#
# Build from the repository root:
#   docker buildx build --platform linux/arm64 -f deploy/Dockerfile -t smishx-backend:arm64 .
FROM python:3.12-slim-bookworm

ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=${GIT_COMMIT} \
    SCREENSHOT_PROVIDER=jina \
    PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY requirements.txt ./requirements.txt
COPY worker/requirements.txt ./worker/requirements.txt
# pytest is only needed for the test suite, not in the image.
# (written next to worker/requirements.txt so its "-r ../requirements.txt" still resolves)
RUN grep -v -i '^pytest' worker/requirements.txt > worker/req-image.txt \
    && pip install -r worker/req-image.txt \
    && rm worker/req-image.txt

COPY main.py config.py ./
COPY worker ./worker
RUN rm -rf worker/node_modules worker/package*.json worker/crawler_safe.js worker/Dockerfile

# Unprivileged user; the container runs read-only and writes only to /tmp (tmpfs).
RUN useradd -m -u 10001 smishx
USER smishx
EXPOSE 8099
# PORT: set by Render (and other PaaS hosts); 8099 everywhere else.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD python -c "import os,sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:%s/v1/health' % os.getenv('PORT', '8099'), timeout=4).status == 200 else 1)"
CMD exec python -m uvicorn worker.server:create_app --factory --host 0.0.0.0 --port "${PORT:-8099}" \
     --no-access-log --log-level warning

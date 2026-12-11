# Build from the repository root:  docker build -f worker/Dockerfile -t smishx-worker .
FROM node:20-bookworm-slim
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=${GIT_COMMIT} \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    CHROME_PATH=/usr/bin/chromium \
    CHROME_NO_SANDBOX=1 \
    PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

RUN apt-get update && apt-get install -y --no-install-recommends \
        python3 python3-venv python3-pip chromium fonts-liberation fonts-noto-color-emoji ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
RUN python3 -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH
COPY requirements.txt ./requirements.txt
COPY worker/requirements.txt ./worker/requirements.txt
RUN pip install --no-cache-dir -r worker/requirements.txt

COPY worker/package.json ./worker/package.json
RUN cd worker && npm install --omit=dev --no-audit --no-fund

COPY main.py config.py ./
COPY worker ./worker

# Unprivileged user; nothing is written outside /tmp (and recorded_runs when --record is used).
RUN useradd -m -u 10001 worker && mkdir -p /app/recorded_runs && chown worker /app/recorded_runs
USER worker
EXPOSE 8099
CMD ["python", "-m", "worker.server", "--host", "0.0.0.0", "--port", "8099"]

# Deploy SmishX backend (Oracle Cloud Always Free, Ampere A1, ARM64)

One VM runs three containers (`deploy/docker-compose.yml`):

| Service | What | Reachable from |
|---|---|---|
| `backend` | API v1 (`deploy/Dockerfile`, ~65 MB, no Chrome) | `127.0.0.1:8099` on the VM, and the tunnel |
| `ollama` | local models `qwen3.5:4b`, `qwen3-vl:8b-instruct` | the backend container only |
| `cloudflared` | Cloudflare Tunnel: public HTTPS URL without opening ports | (profile `tunnel`) |

The image was built and tested for `linux/arm64` before the VM existed (on an Intel Mac, with emulation):
- health, auth, engine, models, a job and its errors all work;
- the container runs as a non-root user (uid 10001) on a read-only filesystem;
- the backend reaches `http://ollama:11434` on the compose network.

## 0. Before the VM exists (now)

- Keys go in `worker/.env` (git-ignored, never copied into the image). Names the backend reads:
  - **Model keys:** `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `JINA_API_KEY`, and optionally `GOOGLE_CLOUD_API_KEY` + `GOOGLE_SEARCH_ENGINE_ID` for brand search.
  - **`SMISHX_BACKEND_TOKEN`** (or `WORKER_TOKEN`): the bearer token for Sơn's server. It needs no VM. Create it with `openssl rand -hex 32` and send it to Sơn privately.
  - **`GITHUB_MODELS_TOKEN`:** only if you enable `github-gpt-4o` in `worker/models.yaml` (it is disabled).
- Local test of the whole stack without the tunnel:
  ```bash
  cd deploy && docker compose up -d --build backend
  curl -s localhost:8099/v1/health
  ```

## 1. Create the VM

- Shape `VM.Standard.A1.Flex`: 4 OCPU, 24 GB RAM, Ubuntu 22.04/24.04 (aarch64), boot volume about 100 GB. The models need about 10 GB.
- Ingress rules: keep SSH (22) only. The tunnel makes outbound connections, so no HTTP port is opened.
- If "Out of capacity": try another availability domain, or a smaller shape (2 OCPU / 12 GB is enough for `qwen3.5-4b`; then set `mem_limit` of `ollama` to 9g).

## 2. Install and start

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git
sudo usermod -aG docker $USER && newgrp docker
git clone <repo> smishx && cd smishx && git checkout backend-api
# copy worker/.env from your machine (scp), never through chat or git:
#   scp worker/.env ubuntu@<vm-ip>:~/smishx/worker/.env
cd deploy && cp env.example .env && sed -i "s/^GIT_COMMIT=.*/GIT_COMMIT=$(git rev-parse --short=12 HEAD)/" .env
docker compose up -d --build          # backend + ollama (builds natively on ARM in ~1 min)
./pull-models.sh                      # once, ~10 GB
curl -s localhost:8099/v1/health
curl -s localhost:8099/v1/models -H "Authorization: Bearer $(grep ^SMISHX_BACKEND_TOKEN ../worker/.env | cut -d= -f2)"
```

## 3. Public URL (Cloudflare Tunnel, free)

1. Cloudflare Zero Trust → Networks → Tunnels → Create tunnel (type cloudflared) → copy the token into `deploy/.env` as `TUNNEL_TOKEN`.
2. Public hostname: your domain (or a subdomain) → service `http://backend:8099`.
3. Run `docker compose --profile tunnel up -d`.
4. Give Sơn `SMISHX_BACKEND_URL=https://<hostname>` (the paths start with `/v1`).

No domain? `docker compose run --rm cloudflared tunnel --url http://backend:8099` gives a temporary `trycloudflare.com` URL. It changes on every restart, so use it for tests only.

## 4. Operate

| Task | Command |
|---|---|
| Update | `git pull && docker compose up -d --build` |
| Logs (no SMS is ever logged) | `docker compose logs -f backend` |
| Limits | env vars in `worker/.env` (`GLOBAL_DAILY_JOBS`, `PER_CLIENT_JOBS`, …), then `docker compose up -d` |
| Free-tier quotas per model | `requests_per_day` in `worker/models.yaml` |
| Memory check | `docker stats` (Ollama keeps one model loaded for 15 min) |

Jobs and results live in memory only: a restart drops running jobs and results (the web then gets `404` and can resubmit).

---

# Option B: Hugging Face Space (free CPU, no VM needed)

A Space gives a public HTTPS URL directly: no VM, no tunnel. Free hardware is 2 vCPU, 16 GB RAM
and a disk that is wiped on every restart. The Space sleeps after 48 h without requests and wakes
on the next one (about a minute).

Two variants, both tested locally with `--cpus 2 --memory 16g`:

| Variant | Image | Models that can be chosen | Others |
|---|---|---|---|
| `api` (recommended for the demo) | ~290 MB | Gemini Flash / Flash-Lite, Groq GPT-OSS 20B | Qwen3.5 4B, Qwen3-VL 8B, Gemma 3 12B listed as "not hosted on this server", with their benchmark |
| `qwen` | ~400 MB | as `api` + Qwen3.5 4B through Ollama (downloaded at each start, about 3.4 GB) | Qwen3-VL 8B, Gemma 3 12B "not hosted" |

Qwen3-VL 8B and Gemma 3 12B are not offered on 2 vCPU. A single analysis would take tens of
minutes. Their numbers come from the Kaggle benchmark, run with the same Ollama models.

## Steps

1. On huggingface.co: New Space → SDK **Docker** (blank) → hardware **CPU basic (free)** → **Public**.
   - A private Space requires a Hugging Face token in `Authorization`, which is the header our token uses.
   - The API stays protected by `SMISHX_BACKEND_TOKEN`.
2. Space → Settings → **Variables and secrets**:
   - **Secrets:** add `SMISHX_BACKEND_TOKEN`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `JINA_API_KEY`, and optionally `GOOGLE_CLOUD_API_KEY` and `GOOGLE_SEARCH_ENGINE_ID`.
   - **Variables:** add any limits you want to change (e.g. `GLOBAL_DAILY_JOBS`). Until the Gemini key works, also add `DEFAULT_MODEL=groq-gpt-oss-20b`.
3. Build the Space repository and push it:
   ```bash
   git clone https://huggingface.co/spaces/<user>/<space> ../smishx-space
   deploy/hf-space/make_space.sh ../smishx-space api        # or: qwen
   cd ../smishx-space && git add -A && git commit -m "SmishX backend" && git push
   ```
   - `make_space.sh` copies only code. It never copies `worker/.env`, and it stops if anything looking like a key was copied.
   - Pushing asks for your Hugging Face username and an access token with *write* permission.
4. When the Space shows *Running*:
   ```bash
   curl -s https://<user>-<space>.hf.space/v1/health
   ```
   Give Sơn `SMISHX_BACKEND_URL=https://<user>-<space>.hf.space` and the token (privately).

## Limits to know

- **Restarts and sleep:** jobs and results live in memory. A restart or a sleep drops them, and the web then gets `404` and can resubmit.
- **`qwen` variant:**
  - Qwen3.5 4B shows `unavailable` ("not downloaded yet") until its download finishes after each start.
  - On 2 vCPU one analysis takes minutes (not measured yet).
- **Groq free tier:** about 8K tokens per minute, which is about one analysis per minute. After a provider 429 the backend pauses the model (`rate_limited`, then `409 MODEL_NOT_READY`).
- **WHOIS:** whether a Space allows outbound port 43 is not verified. If it is blocked, the `domain_info` step fails and the job continues.

---

# Option C: your own computer + tunnel (works today, used for the demo)

The backend runs in Docker on your computer. Ollama runs as the normal macOS app, so local models
use the whole CPU and RAM. A tunnel gives the web app a public HTTPS URL without opening router
ports. Tested on 2026-12-10 on an Intel Mac (i5, 16 GB). Calls through the public URL work, and
without the token they get `401`.

```bash
cp deploy/local/env.example deploy/local/.env     # optional: tunnel type, local models
deploy/local/smishx.sh up        # backend + tunnel, keeps the Mac awake, prints the public URL
deploy/local/smishx.sh status    # health, models, tunnel
deploy/local/smishx.sh down      # stop everything (and let the Mac sleep again)
```

| Tunnel (`TUNNEL=` in `deploy/local/.env`) | URL | Account |
|---|---|---|
| `quick` (default, Cloudflare) | random `*.trycloudflare.com`, **changes on every `up`** | none |
| `ngrok` | your free static domain, e.g. `xyz.ngrok-free.app` | free ngrok account: `NGROK_AUTHTOKEN`, `NGROK_DOMAIN` |

With `quick`, send Sơn the new URL after each `up`. With ngrok, Sơn sets `SMISHX_BACKEND_URL` once.

**Measured on the Mac (2026-12-10, Intel i5 4 cores, 16 GB, CPU only):**
- `qwen3.5-4b`, thinking off: about 80–130 s for an SMS without a link, and 150–350 s for one with a link (with screenshot description; the final decision alone can take ~3 min, hence `call_timeout_s` in `models.yaml`).
- With thinking on, the first step alone took 523 s and returned nothing. That is why `models.yaml` sets `reasoning_effort: none`.
- Gemini and Groq run in seconds, as on any host.

**Ollama on the Mac:**
- Context must be 8192, the same as the benchmark. Ollama's default is 4096, and a long prompt is then cut silently.
- To change it, set it in the Ollama app (Settings → Context length → 8k), or run `launchctl setenv OLLAMA_CONTEXT_LENGTH 8192` and then quit and reopen Ollama.
- Check with `curl -s localhost:11434/api/ps` while a model is loaded: it should show `context_length` 8192.

**While serving from home:**
- Websites linked in an SMS see your home IP. This comes from the redirect check (HEAD) and WHOIS. Pages are never opened in a browser here, since screenshots come from Jina.
- Demo with the synthetic messages in `worker/demo_cases.json`, not real phishing links.

# Option D: Render free (API models only, online when the Mac is off)

Render's free web service has 512 MB RAM and 0.1 CPU. It sleeps after 15 min idle, and the next
request waits about a minute while it wakes. Simulated locally with `--memory 512m --cpus 0.1`:
- the backend starts in about 30 s;
- it uses 60 MB when idle and 74 MB at peak during a Groq job.

1. Push the branch to GitHub.
2. Render → New → Web Service → the repo, branch `backend-api`.
   - **Language:** Docker.
   - **Dockerfile path:** `deploy/Dockerfile`.
   - **Docker build context:** `.`.
   - **Instance type:** Free.
3. Environment:
   - **Variables:** `LOCAL_MODELS_HOSTED=none`, `DEFAULT_MODEL=groq-gpt-oss-20b` until the Gemini key works.
   - **Secrets** (as plain env vars, never in git): `SMISHX_BACKEND_TOKEN`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `JINA_API_KEY`.
   - Render sets `PORT`, and the image listens on it.
4. Health check path: `/v1/health`.

A sleep or restart loses jobs in memory. The web gets `404` for them and can resubmit.

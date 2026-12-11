# SmishX + ViGuard: phát hiện tin nhắn lừa đảo (smishing) bằng LLM agent

Repo này gộp hai phần của đồ án vào một chỗ:

| Thư mục | Nội dung | Nguồn gốc |
|---|---|---|
| [`backend/`](backend/) | **SmishX backend**: bản tái hiện bài báo SmishX (SOUPS 2025) và API phân tích bất đồng bộ (`/v1/analyses`) gồm thu thập bằng chứng (redirect, WHOIS, Jina, ảnh chụp trang) và LLM. | repo SmishX-Paper, nhánh `backend-api` |
| [`frontend/`](frontend/) | **Web app ViGuard Intelligence**: giao diện React + Vite (`frontend/frontend/`) và một API gateway FastAPI mỏng (`frontend/backend/`). Gateway giữ token, gọi sang SmishX backend. Trình duyệt không bao giờ gọi thẳng SmishX. | [TruongSn/web-application-Vigurad](https://github.com/TruongSn/web-application-Vigurad), nhánh `main` (giữ nguyên lịch sử commit) |

```text
trình duyệt ──► frontend/frontend (Vite, :5173)
                   │  /api/v1 (proxy)
                   ▼
                frontend/backend (gateway FastAPI, :8000)
                   │  Bearer token, /v1/analyses
                   ▼
                backend/worker (SmishX API, :8099) ──► LLM API / Ollama, Jina, WHOIS...
```

Chi tiết thêm: [backend/README.md](backend/README.md) (bài báo, thí nghiệm), [backend/docs/HUONG_DAN_CHAY_SERVER.md](backend/docs/HUONG_DAN_CHAY_SERVER.md) (chạy server, tunnel, demo), [backend/docs/api-contract.md](backend/docs/api-contract.md) (hợp đồng API), [frontend/README.md](frontend/README.md) và [frontend/docs/](frontend/docs/) (web app).

---

## 1. Yêu cầu

| Công cụ | Phiên bản | Dùng cho |
|---|---|---|
| Git | bất kỳ | tải repo |
| Python | **3.10** cho `backend/`, **3.12** cho `frontend/backend/` | hai môi trường riêng |
| Node.js | **≥ 22.12** | giao diện web |
| Docker Desktop | tuỳ chọn | chạy SmishX trong container (khuyên dùng vì backend mở link trong tin nhắn) |
| Ollama | tuỳ chọn | model local (vd. `qwen3.5:4b`) |

Không có Python 3.12? Dùng [`uv`](https://docs.astral.sh/uv/): `uv venv frontend/backend/.venv --python 3.12` (uv tự tải Python).

## 2. Tải repo

```bash
git clone <URL-của-repo-này> smishx-viguard
```

```bash
cd smishx-viguard
```

Các lệnh bên dưới đều chạy từ **thư mục gốc repo** (nơi có `backend/`, `frontend/` và file này). Ví dụ dùng macOS/Linux; trên Windows thay `.venv/bin/` bằng `.venv\Scripts\` và `npm` bằng `npm.cmd`.

## 3. Cài đặt (làm một lần)

**SmishX backend** (`backend/`):

```bash
python3.10 -m venv backend/.venv && backend/.venv/bin/pip install -r backend/worker/requirements.txt
```

```bash
cp backend/worker/config.example.env backend/worker/.env
```

Mở `backend/worker/.env` và điền ít nhất:

- `SMISHX_BACKEND_TOKEN`: chuỗi ngẫu nhiên, tạo bằng `openssl rand -hex 32`. Gateway của web dùng đúng chuỗi này.
- Ít nhất một key model: `GEMINI_API_KEY` (model mặc định Gemini 3.5 Flash-Lite) hoặc `GROQ_API_KEY`. Model nào thiếu key sẽ hiện "unavailable".
- Nên có `JINA_API_KEY`; tuỳ chọn `GOOGLE_CLOUD_API_KEY` + `GOOGLE_SEARCH_ENGINE_ID` (thiếu thì kết quả là `partial`).

File `.env` đã được gitignore: không commit, không gửi qua chat.

**Web app** (`frontend/`):

```bash
python3.12 -m venv frontend/backend/.venv && frontend/backend/.venv/bin/pip install -r frontend/backend/requirements.txt
```

```bash
npm --prefix frontend/frontend ci
```

## 4. Chạy toàn bộ hệ thống (3 terminal)

**Terminal 1: SmishX backend** (cổng 8099)

```bash
cd backend && set -a && . worker/.env && set +a && .venv/bin/python -m uvicorn worker.server:create_app --factory --host 127.0.0.1 --port 8099
```

Kiểm tra: <http://127.0.0.1:8099/health> trả `{"status":"ok"}`. Muốn dùng model local thì mở Ollama và thêm `OLLAMA_BASE_URL=http://127.0.0.1:11434/v1 LOCAL_MODELS_HOSTED=qwen3.5-4b` trước lệnh `.venv/bin/python`.

Cách chạy bằng Docker (an toàn hơn vì backend mở URL lạ trong tin nhắn) và tunnel công khai: xem [backend/docs/HUONG_DAN_CHAY_SERVER.md](backend/docs/HUONG_DAN_CHAY_SERVER.md), lệnh chính là `backend/deploy/local/smishx.sh up`.

**Terminal 2: gateway của web** (cổng 8000), nối sang SmishX

```bash
export SMISHX_BACKEND_URL=http://127.0.0.1:8099
export SMISHX_BACKEND_TOKEN=<giá trị SMISHX_BACKEND_TOKEN trong backend/worker/.env>
export SMISHX_CLIENT_ID_SALT=$(openssl rand -hex 16)
export RESEARCH_ARTIFACT_PATH=$PWD/frontend/backend/research_release
frontend/backend/.venv/bin/python -m uvicorn app.main:app --app-dir frontend/backend --host 127.0.0.1 --port 8000 --no-access-log
```

Kiểm tra: <http://127.0.0.1:8000/api/v1/health>, Swagger ở <http://127.0.0.1:8000/docs>. Không đặt 3 biến `SMISHX_*` thì web vẫn chạy nhưng engine SmishX báo `not-ready`.

**Terminal 3: giao diện web** (cổng 5173)

```bash
npm --prefix frontend/frontend run dev
```

Mở <http://127.0.0.1:5173/>: trang [Scanner](http://127.0.0.1:5173/scanner) để dán tin nhắn và chọn model, [Research](http://127.0.0.1:5173/research) để xem kết quả benchmark Lab03. Nhấn `Ctrl+C` ở từng terminal để dừng.

> Chỉ gửi tin nhắn hư cấu hoặc không nhạy cảm: backend sẽ mở các link trong tin nhắn và gửi nội dung tới nhà cung cấp LLM.

## 5. Kiểm thử

```bash
cd backend && .venv/bin/python -m pytest -q
```

```bash
frontend/backend/.venv/bin/python -m pytest -q frontend/backend
```

```bash
cd frontend/frontend && npm run lint && npm run typecheck && npm run build
```

```bash
cd frontend/frontend && npm run browser:install && npm run test:browser
```

Bộ browser test (Playwright) tự khởi động gateway và một SmishX giả lập (`frontend/backend/tests/mock_smishx_backend.py`), nên không cần key. CI trên GitHub chạy cả hai phần: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) cho `backend/`, [`.github/workflows/web.yml`](.github/workflows/web.yml) cho `frontend/`.

## 6. Triển khai

- SmishX backend: chạy trên máy cá nhân bằng Docker + tunnel ngrok/Cloudflare (`backend/deploy/local/`), hoặc Render/VM theo [backend/deploy/README.md](backend/deploy/README.md).
- Web app: một Docker image phục vụ cả gateway và giao diện, build bằng `docker build -t viguard frontend`; cấu hình Render ở [frontend/render.yaml](frontend/render.yaml) và [frontend/docs/DEPLOYMENT.md](frontend/docs/DEPLOYMENT.md). Nếu tạo dịch vụ Render từ repo gộp này, đặt **Root Directory** là `frontend`.

## 7. Ghi công

Phương pháp, prompt và bộ dữ liệu gốc của SmishX thuộc Yizhu Wang và cộng sự, *"Can You Walk Me Through It? Explainable SMS-Phishing Detection Using LLM-Based Agents"*, SOUPS 2025 ([repo gốc](https://github.com/yizhu-joy/SmishX)). License: [backend/LICENSE](backend/LICENSE).

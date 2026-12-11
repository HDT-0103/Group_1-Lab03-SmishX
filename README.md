# SmishX + ViGuard: phát hiện tin nhắn lừa đảo (smishing) bằng LLM agent

Repo này gộp hai phần của đồ án vào một chỗ:

| Thư mục                 | Nội dung                                                                                                                                                                                                                                            | Nguồn gốc                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| [`backend/`](backend/)   | **SmishX backend**: bản tái hiện bài báo SmishX (SOUPS 2025) và API phân tích bất đồng bộ (`/v1/analyses`) gồm thu thập bằng chứng (redirect, WHOIS, Jina, ảnh chụp trang) và LLM.                                        | repo SmishX-Paper, nhánh `backend-api`                                                                                               |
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

| Công cụ      | Phiên bản                                                               | Dùng cho                                                                         |
| -------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Git            | bất kỳ                                                                  | tải repo                                                                         |
| Python         | **3.10** cho `backend/`, **3.12** cho `frontend/backend/` | hai môi trường riêng                                                          |
| Node.js        | **≥ 22.12**                                                        | giao diện web                                                                    |
| Docker Desktop | tuỳ chọn                                                                | chạy SmishX trong container (khuyên dùng vì backend mở link trong tin nhắn) |
| Ollama         | tuỳ chọn                                                                | model local (vd. `qwen3.5:4b`)                                                  |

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

Kiểm tra: [http://127.0.0.1:8099/health](http://127.0.0.1:8099/health) trả `{"status":"ok"}`. Lệnh này chỉ bật các model qua API (Gemini, Groq). Muốn dùng thêm model local (Qwen, Gemma qua Ollama), xem [mục 5](#5-chạy-model-local-ollama).

Cách chạy bằng Docker (an toàn hơn vì backend mở URL lạ trong tin nhắn) và tunnel công khai: xem [backend/docs/HUONG_DAN_CHAY_SERVER.md](backend/docs/HUONG_DAN_CHAY_SERVER.md), lệnh chính là `backend/deploy/local/smishx.sh up`.

**Terminal 2: gateway của web** (cổng 8000), nối sang SmishX

```bash
export SMISHX_BACKEND_URL=http://127.0.0.1:8099
export SMISHX_BACKEND_TOKEN=<giá trị SMISHX_BACKEND_TOKEN trong backend/worker/.env>
export SMISHX_CLIENT_ID_SALT=$(openssl rand -hex 16)
export RESEARCH_ARTIFACT_PATH=$PWD/frontend/backend/research_release
frontend/backend/.venv/bin/python -m uvicorn app.main:app --app-dir frontend/backend --host 127.0.0.1 --port 8000 --no-access-log
```

Kiểm tra: [http://127.0.0.1:8000/api/v1/health](http://127.0.0.1:8000/api/v1/health), Swagger ở [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs). Không đặt 3 biến `SMISHX_*` thì web vẫn chạy nhưng engine SmishX báo `not-ready`.

**Terminal 3: giao diện web** (cổng 5173)

```bash
npm --prefix frontend/frontend run dev
```

Mở [http://127.0.0.1:5173/](http://127.0.0.1:5173/): trang [Scanner](http://127.0.0.1:5173/scanner) để dán tin nhắn và chọn model (chỉ có tab **Deep**, tức SmishX), [Research](http://127.0.0.1:5173/research) để xem kết quả benchmark Lab03. Nhấn `Ctrl+C` ở từng terminal để dừng.

> Chỉ gửi tin nhắn hư cấu hoặc không nhạy cảm: backend sẽ mở các link trong tin nhắn và gửi nội dung tới nhà cung cấp LLM.

## 5. Chạy model local (Ollama)

Ngoài các model gọi qua API, web cho chọn 4 model chạy ngay trên máy chạy SmishX backend, thông qua [Ollama](https://ollama.com). Backend gọi Ollama bằng API tương thích OpenAI (`/v1/chat/completions`), nên không cần key. Danh sách model nằm trong [backend/worker/models.yaml](backend/worker/models.yaml):

| Model trên web (`model_id`) | Tag Ollama               | Dung lượng tải | RAM nên có    | Đọc ảnh | Kết quả benchmark (1.200 SMS) |
| ------------------------------ | ------------------------ | ----------------- | --------------- | ---------- | ------------------------------- |
| Qwen3.5 4B (`qwen3.5-4b`)    | `qwen3.5:4b`           | ~3,3 GB           | 8 GB            | có        | chưa đo                       |
| Qwen3-VL 8B (`qwen3-vl-8b`)  | `qwen3-vl:8b-instruct` | ~6 GB             | 16 GB           | có        | accuracy 90,75%, F1 0,905       |
| Gemma 3 12B (`gemma3-12b`)   | `gemma3:12b`           | ~8 GB             | 16 GB trở lên | có        | accuracy 83,75%                 |
| Gemma 3 4B (`gemma3-4b`)     | `gemma3:4b`            | ~3,4 GB           | 8 GB            | có        | chưa đo                       |

Số benchmark được đo bằng Ollama với context 8192 trên Kaggle (2×T4), xem [backend/experiments/benchmark_summary.json](backend/experiments/benchmark_summary.json). Qwen3.5 4B chạy với `reasoning_effort: none` (tắt chế độ "thinking"), vì khi bật thì một bước có thể mất hơn 8 phút trên CPU.

### 5.1 Cài Ollama và tải model (làm một lần)

1. Cài Ollama từ [ollama.com/download](https://ollama.com/download):
   - macOS và Windows: cài app rồi mở app.
   - Linux: chạy `curl -fsSL https://ollama.com/install.sh | sh`.
2. Tải model muốn dùng. Chỉ cần model định bật; Qwen3.5 4B hoặc Gemma 3 4B là lựa chọn hợp lý cho laptop.

```bash
ollama pull qwen3.5:4b
```

```bash
ollama pull qwen3-vl:8b-instruct
```

```bash
ollama pull gemma3:12b
```

```bash
ollama pull gemma3:4b
```

3. Đặt context length là **8192**, giống lúc benchmark. Prompt của SmishX dài, context nhỏ hơn sẽ làm model bỏ sót bằng chứng.
   - Trong app: Ollama → Settings → Context length → chọn **8k**.
   - Hoặc trên macOS chạy lệnh dưới, rồi thoát hẳn và mở lại app Ollama:

```bash
launchctl setenv OLLAMA_CONTEXT_LENGTH 8192
```

- Trên Linux: chạy `OLLAMA_CONTEXT_LENGTH=8192 ollama serve`, hoặc thêm `Environment="OLLAMA_CONTEXT_LENGTH=8192"` vào service `ollama` của systemd.

4. Kiểm tra Ollama đang chạy và đã có model:

```bash
curl -s http://127.0.0.1:11434/api/version && ollama list
```

### 5.2 Bật model local cho backend

Backend đọc 2 biến môi trường:

| Biến                   | Ý nghĩa                     | Giá trị                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OLLAMA_BASE_URL`     | Địa chỉ của Ollama        | Chạy bằng Python: `http://127.0.0.1:11434/v1`. Chạy bằng Docker: `http://host.docker.internal:11434/v1` (đã đặt sẵn). Mặc định trong `models.yaml` là `http://ollama:11434/v1`, chỉ đúng khi Ollama là một service trong docker compose của VM. |
| `LOCAL_MODELS_HOSTED` | Model local nào được bật | Danh sách `model_id` cách nhau bằng dấu phẩy, vd. `qwen3.5-4b` hoặc `qwen3.5-4b,qwen3-vl-8b`. `none` để tắt hết. Bỏ trống = bật cả 4.                                                                                                                |

Có thể ghi 2 biến này vào `backend/worker/.env` cho khỏi gõ lại.

**Cách A: chạy bằng Python** (thay lệnh ở Terminal 1 của [mục 4](#4-chạy-toàn-bộ-hệ-thống-3-terminal)):

```bash
cd backend && set -a && . worker/.env && set +a && OLLAMA_BASE_URL=http://127.0.0.1:11434/v1 LOCAL_MODELS_HOSTED=qwen3.5-4b .venv/bin/python -m uvicorn worker.server:create_app --factory --host 127.0.0.1 --port 8099
```

**Cách B: chạy bằng Docker** (khuyên dùng khi demo, vì backend mở link trong tin nhắn bên trong container). Ollama vẫn chạy ngoài Docker để model dùng hết CPU và RAM của máy.

```bash
cp backend/deploy/local/env.example backend/deploy/local/.env
```

Mở `backend/deploy/local/.env`, đặt `LOCAL_MODELS_HOSTED` (mặc định `qwen3.5-4b`). Nếu chỉ chạy trên máy mình, không cần sửa phần `TUNNEL`. Sau đó:

```bash
backend/deploy/local/smishx.sh up
```

Lệnh này build image, chạy backend ở `127.0.0.1:8099` và mở thêm một tunnel công khai (Cloudflare, hoặc ngrok nếu đặt `TUNNEL=ngrok` cùng `NGROK_AUTHTOKEN`, `NGROK_DOMAIN`). Các lệnh khác: `smishx.sh status` (trạng thái và danh sách model), `smishx.sh logs`, `smishx.sh down` (tắt tất cả). Trên macOS lệnh `up` còn giữ máy không ngủ cho tới khi `down`.

> Linux + Docker: Ollama mặc định chỉ nghe ở `127.0.0.1` nên container không gọi tới được. Chạy Ollama với `OLLAMA_HOST=0.0.0.0` và chặn cổng 11434 từ bên ngoài bằng firewall.

### 5.3 Kiểm tra model đã sẵn sàng

```bash
curl -s -H "Authorization: Bearer $(sed -n 's/^SMISHX_BACKEND_TOKEN=//p' backend/worker/.env)" http://127.0.0.1:8099/v1/models | python3 -m json.tool | grep -E '"model_id"|"status"'
```

Model local nào có `"status": "available"` là dùng được. Trên trang Scanner của web, model đó hiện **Available** và chọn được. Backend dò Ollama định kỳ, nên khi mới mở Ollama có thể phải đợi vài giây rồi bấm **Kiểm tra lại kết nối**.

### 5.4 Thời gian chạy và lưu ý

Đo trên MacBook Intel i5, RAM 16 GB, không có GPU (2026-12-10):

| Model                    | Tin không có link | Tin có link            |
| ------------------------ | ------------------- | ----------------------- |
| Qwen3.5 4B               | ~80–130 giây      | ~150–350 giây         |
| Gemma 3 4B               | ~215–290 giây (đo 2026-12-11) | chưa đo        |
| Qwen3-VL 8B, Gemma 3 12B | vài phút          | có thể trên 10 phút |

- Mỗi lần chỉ chạy **1 phân tích** với model local (`LOCAL_WORKERS=1`). Các yêu cầu khác xếp hàng, web hiện số thứ tự.
- Giới hạn thời gian mỗi phân tích: 15 phút (Qwen3.5 4B, Gemma 3 4B), 20 phút (Qwen3-VL 8B), 25 phút (Gemma 3 12B). Máy có GPU (Apple Silicon, NVIDIA) sẽ nhanh hơn nhiều.
- Model local không tính vào hạn mức theo ngày của các model API.
- Tin nhắn chỉ được xử lý trên máy bạn. Riêng nội dung trang web trong link vẫn được đọc và chụp qua Jina.

### 5.5 Xử lý sự cố

| Hiện tượng                                        | Nguyên nhân thường gặp                                                                   | Cách xử lý                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Web ghi "Runs on a home computer, not available now" | Backend không gọi được Ollama, hoặc thiếu `OLLAMA_BASE_URL` khi chạy bằng Python   | Mở Ollama, kiểm tra `curl http://127.0.0.1:11434/api/version`, chạy lại backend với `OLLAMA_BASE_URL` |
| Model vẫn unavailable dù Ollama chạy              | Chưa `ollama pull` đúng tag, hoặc `model_id` không có trong `LOCAL_MODELS_HOSTED` | `ollama list` phải có đúng tag ở bảng trên; kiểm tra lại biến                                      |
| Phân tích báo lỗi timeout                        | Máy quá chậm, hoặc context quá lớn làm tràn RAM                                       | Dùng Qwen3.5 4B hoặc Gemma 3 4B, đóng bớt ứng dụng, giữ context 8192                                                    |
| Kết quả rỗng hoặc sai định dạng               | Context nhỏ hơn 8192                                                                        | Đặt lại context length (mục 5.1 bước 3) rồi khởi động lại Ollama                                    |

### 5.6 Đổi model local hoặc thêm model Ollama khác

**Đổi giữa các model có sẵn:** không cần sửa code.

1. `ollama pull` tag của model mới (bảng đầu mục 5).
2. Đổi `LOCAL_MODELS_HOSTED` sang `model_id` mới. Cách A: sửa trong lệnh chạy backend. Cách B: sửa trong `backend/deploy/local/.env`.
3. Chạy lại backend (Cách B: `backend/deploy/local/smishx.sh down && backend/deploy/local/smishx.sh up`). Backend chỉ đọc biến lúc khởi động.

**Thêm một model Ollama khác** (vd. `llama3.2-vision:11b`): thêm một mục vào [backend/worker/models.yaml](backend/worker/models.yaml), chép theo mục `gemma3-4b`:

```yaml
  - id: ten-model              # model_id, dùng trong LOCAL_MODELS_HOSTED và trên web
    display_name: Ten Model (local)
    provider: ollama
    kind: local
    base_url: http://ollama:11434/v1
    base_url_env: OLLAMA_BASE_URL
    model: tag:ollama          # đúng tag trong `ollama list`
    api_key_env: null
    vision: true               # false nếu model không đọc được ảnh (bỏ bước phân tích ảnh chụp trang)
    json_mode: true            # false nếu model trả JSON lỗi
    call_timeout_s: 600
    deadline_s: 900
    extra_body: {}             # model kiểu "thinking" (vd. họ Qwen3.5): {reasoning_effort: none}
    enabled: true
    benchmark: null            # chỉ ghi số đã tự đo trên đúng cấu hình này
    data_notice: null
```

Web tự hiện model mới, không cần sửa frontend. Sau khi sửa, chạy lại test backend. Hai test sẽ báo lỗi vì chúng cố ý đếm số model:

- `tests/test_registry_and_jina.py`: sửa số model local trong `test_shipped_registry_is_valid`.
- File mẫu `docs/golden/models.json`: tạo lại bằng lệnh dưới.

```bash
cd backend && UPDATE_GOLDEN=1 .venv/bin/python -m pytest -q tests/test_views.py
```

## 6. Kiểm thử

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

Scanner mặc định chỉ hiện tab **Deep**. Hai tab Quick (ViGuard ML) và Compare vẫn còn trong code. Muốn bật lại thì đặt biến khi chạy dev hoặc build, ví dụ `VITE_SCANNER_MODES=quick,deep,compare npm --prefix frontend/frontend run dev`. Bộ browser test tự bật đủ 3 tab cho các dev server nó khởi động, nên trước khi chạy `npm run test:browser` cần tắt dev server đang chạy ở cổng 5173 (nếu không, Playwright sẽ dùng lại server đó và các test của Quick/Compare sẽ lỗi).

Bộ browser test (Playwright) tự khởi động gateway và một SmishX giả lập (`frontend/backend/tests/mock_smishx_backend.py`), nên không cần key. CI trên GitHub chạy cả hai phần: [`.github/workflows/ci.yml`](.github/workflows/ci.yml) cho `backend/`, [`.github/workflows/web.yml`](.github/workflows/web.yml) cho `frontend/`.

## 7. Triển khai

- SmishX backend: chạy trên máy cá nhân bằng Docker + tunnel ngrok/Cloudflare (`backend/deploy/local/`), hoặc Render/VM theo [backend/deploy/README.md](backend/deploy/README.md).
- Web app: một Docker image phục vụ cả gateway và giao diện, build bằng `docker build -t viguard frontend`; cấu hình Render ở [frontend/render.yaml](frontend/render.yaml) và [frontend/docs/DEPLOYMENT.md](frontend/docs/DEPLOYMENT.md). Nếu tạo dịch vụ Render từ repo gộp này, đặt **Root Directory** là `frontend`.

## 8. Ghi công

Phương pháp, prompt và bộ dữ liệu gốc của SmishX thuộc Yizhu Wang và cộng sự, *"Can You Walk Me Through It? Explainable SMS-Phishing Detection Using LLM-Based Agents"*, SOUPS 2025 ([repo gốc](https://github.com/yizhu-joy/SmishX)). License: [backend/LICENSE](backend/LICENSE).

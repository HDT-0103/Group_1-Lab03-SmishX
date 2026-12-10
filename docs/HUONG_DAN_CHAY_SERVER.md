# Hướng dẫn chạy SmishX backend và kết nối với web của Sơn

Tài liệu này chỉ cách chạy backend theo từng kiểu và những gì cần gửi cho Sơn.
- Chi tiết kỹ thuật của API: [`api-contract.md`](api-contract.md).
- Chi tiết triển khai bằng tiếng Anh: [`../deploy/README.md`](../deploy/README.md).

**Mục lục**
0. Chuẩn bị (làm một lần)
1. Chạy trên Mac kèm tunnel (cách chính, dùng khi demo)
2. Render free (dự phòng khi Mac tắt, chỉ có model API)
3. Chạy nhanh không cần Docker (để phát triển hoặc gỡ lỗi)
4. Chạy trên VM (Oracle hoặc Azure, nếu sau này có)
5. Cần gửi gì cho Sơn
6. Xử lý sự cố
7. Ngày vấn đáp: checklist

---

## 0. Chuẩn bị (làm một lần)

### 0.1 Cài đặt
- **Docker Desktop:** mở app trước khi chạy lệnh.
- **Ollama (app macOS):** chỉ cần nếu muốn dùng model local, ví dụ Qwen3.5 4B.
  - Tải model một lần: `ollama pull qwen3.5:4b`. Model đã có trên máy này.
  - Đặt context 8192, giống lúc benchmark: vào Ollama → Settings → Context length và chọn 8k. Hoặc chạy `launchctl setenv OLLAMA_CONTEXT_LENGTH 8192` rồi thoát và mở lại Ollama.
  - Kiểm tra: khi đang có model được nạp, `curl -s localhost:11434/api/ps` phải cho thấy `context_length` là 8192.

### 0.2 File `worker/.env`
File này chứa key. Nó đã được gitignore: **không commit, không gửi qua chat**.

| Biến | Bắt buộc | Ghi chú |
|---|---|---|
| `SMISHX_BACKEND_TOKEN` | **có** | Mật khẩu giữa backend và server của Sơn. Tạo bằng `openssl rand -hex 32`. Đã có trong file. |
| `GROQ_API_KEY` | nên có | Model `groq-gpt-oss-20b`, hiện đang chạy được |
| `GEMINI_API_KEY` | nên có | Key hiện tại bị `403`. Cần tạo key mới ở **project mới** trên [AI Studio](https://aistudio.google.com/apikey), không bật billing. |
| `JINA_API_KEY` | nên có | Đọc trang và chụp ảnh trang web. Không có key vẫn chạy, nhưng hạn mức thấp hơn. |
| `GOOGLE_CLOUD_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID` | không | Tìm domain chính thức của brand. Thiếu thì job thành `partial`. |
| `DEFAULT_MODEL` | không | Nên đặt `groq-gpt-oss-20b` cho tới khi key Gemini chạy được |

`OPENROUTER_API_KEY` và `GITHUB_TOKEN` hiện không được dùng. Gemma 3 12B đã chuyển sang chạy local, và model GitHub đang tắt.

---

## 1. Chạy trên Mac kèm tunnel (cách chính, dùng khi demo)

```bash
deploy/local/smishx.sh up        # bật backend + tunnel, giữ Mac không ngủ, in URL công khai
deploy/local/smishx.sh status    # trạng thái, danh sách model, URL
deploy/local/smishx.sh url       # in lại URL công khai
deploy/local/smishx.sh logs      # xem log backend (không bao giờ chứa nội dung SMS)
deploy/local/smishx.sh down      # tắt tất cả (Mac được ngủ lại)
```

Kết quả của `up` trông như sau:
```
Backend:   http://127.0.0.1:8099  ({"status":"ok"})
Public:    https://xxxx-xxxx.trycloudflare.com
For Sơn:   SMISHX_BACKEND_URL=https://xxxx-xxxx.trycloudflare.com
```

**Chọn tunnel** bằng cách tạo `deploy/local/.env` từ `deploy/local/env.example`:

| `TUNNEL=` | URL | Cần gì |
|---|---|---|
| `quick` (mặc định) | Ngẫu nhiên, **đổi sau mỗi lần `up`**. Phải gửi lại URL cho Sơn. | Không cần tài khoản |
| `ngrok` | **Cố định**: Sơn chỉ đặt một lần | Tài khoản ngrok free. Lấy `NGROK_AUTHTOKEN` (Your Authtoken) và `NGROK_DOMAIN` (mục Domains, mỗi tài khoản free được 1 domain). |

**Dùng ngrok:**
- Điền `NGROK_AUTHTOKEN` và `NGROK_DOMAIN` (không có `https://`) vào **`deploy/local/.env`**, **không** phải `worker/.env`.
- Gói free hiện một trang cảnh báo HTML khi URL được mở bằng trình duyệt. Server của Sơn gọi bằng code nên không gặp; nếu có gặp, thêm header `ngrok-skip-browser-warning: 1` vào request.

**Model local trên Mac:** `LOCAL_MODELS_HOSTED=qwen3.5-4b` là mặc định. Đặt `none` nếu không muốn dùng model local.

**Thời gian đã đo trên máy này** (Intel i5, 16 GB, chạy bằng CPU):

| Model | Tin không có link | Tin có link |
|---|---|---|
| Groq GPT-OSS 20B | ~4–10 giây | ~10–35 giây |
| Qwen3.5 4B | ~80–130 giây | ~150–350 giây (riêng bước quyết định cuối có thể mất ~3 phút) |

Qwen3-VL 8B và Gemma 3 12B chạy được về RAM nhưng rất chậm, nên để "not hosted" và trình bày bằng số benchmark.

**Lưu ý:**
- Mac phải bật trong lúc web cần dùng. `up` tự giữ máy không ngủ, và `down` trả lại bình thường.
- Trang web có link trong SMS sẽ thấy IP nhà bạn, vì backend kiểm tra redirect và tra WHOIS. Khi demo hãy dùng tin mẫu trong `worker/demo_cases.json`, đừng dán link phishing thật.

---

## 2. Render free (dự phòng khi Mac tắt, chỉ có model API)

Gói free có 512 MB RAM và 0,1 CPU. Service ngủ sau 15 phút không ai dùng, và lần gọi đầu sau đó chờ khoảng 1 phút. Mô phỏng trên máy: khởi động khoảng 30 giây, RAM cao nhất khoảng 74 MB.

1. Đảm bảo branch `backend-api` đã được đẩy lên GitHub.
2. Trên [render.com](https://render.com), chọn New → Web Service, chọn repo và branch `backend-api`.
   - Language: **Docker**.
   - Dockerfile Path: `deploy/Dockerfile`.
   - Docker Build Context Directory: `.`.
   - Instance Type: **Free**.
3. Mục Environment, thêm biến:
   - `LOCAL_MODELS_HOSTED=none`
   - `DEFAULT_MODEL=groq-gpt-oss-20b`
   - `SMISHX_BACKEND_TOKEN`, `GROQ_API_KEY`, `JINA_API_KEY`, `GEMINI_API_KEY`: chép giá trị từ `worker/.env`.
4. Health Check Path: `/v1/health`.
5. URL có dạng `https://<tên-service>.onrender.com`.

Render dùng cùng token với bản trên Mac, nên Sơn chỉ cần đổi URL khi chuyển giữa hai bản.

---

## 3. Chạy nhanh không cần Docker (để phát triển hoặc gỡ lỗi)

```bash
python3 -m venv .venv && .venv/bin/pip install -r worker/requirements.txt    # một lần
set -a; . worker/.env; set +a
export OLLAMA_BASE_URL=http://127.0.0.1:11434/v1 LOCAL_MODELS_HOSTED=qwen3.5-4b
.venv/bin/python -m uvicorn worker.server:create_app --factory --host 127.0.0.1 --port 8099
```
Cách này chỉ chạy trên `127.0.0.1`, không có tunnel. Chạy test bằng `.venv/bin/python -m pytest -q tests`.

---

## 4. Chạy trên VM (Oracle hoặc Azure, nếu sau này có)

Dùng `deploy/docker-compose.yml`: backend + Ollama + Cloudflare Tunnel. Xem `deploy/README.md`, mục 1–4. Cần VM khoảng 4 CPU / 24 GB nếu muốn chạy cả 3 model local.

---

## 5. Cần gửi gì cho Sơn

| Thứ | Gửi qua đâu | Ghi chú |
|---|---|---|
| `SMISHX_BACKEND_URL` | chat bình thường | URL từ `smishx.sh up` (hoặc URL Render). Không có `/v1` ở cuối. |
| `SMISHX_BACKEND_TOKEN` | **kênh riêng** (tin nhắn riêng, tự xóa sau khi Sơn lưu) | Lấy bằng `grep SMISHX_BACKEND_TOKEN worker/.env`. Sơn lưu trong biến môi trường của server Render, **không** đặt trong code frontend (vì trình duyệt sẽ thấy). |
| Hợp đồng API | link GitHub | `docs/api-contract.md` |
| JSON mẫu | link GitHub | thư mục `docs/golden/` |

**Những điểm Sơn cần làm đúng** (đều có trong hợp đồng):
1. **Gọi từ server của Sơn, không gọi từ trình duyệt.** Mọi request trừ `/v1/health` cần header `Authorization: Bearer <token>`.
2. **`X-Client-Id`** (bắt buộc với `POST`/`GET`/`DELETE`):
   - Giá trị là HMAC(IP + muối bí mật), dài ≤64 ký tự `[A-Za-z0-9_-]`.
   - **Lưu lại giá trị dùng lúc tạo job và dùng lại khi poll.** Nếu băm lại IP mới, người dùng đổi mạng sẽ nhận `404`.
3. **Luồng gọi:**
   - Mở trang: `GET /v1/engine`; nếu `ready=false` thì ẩn nút phân tích. `GET /v1/models` để hiện danh sách model.
   - Gửi: `POST /v1/analyses` với body `{"text": ..., "model": ...}`. Bỏ trống `model` thì backend dùng model mặc định.
   - Chờ: gọi `GET /v1/analyses/{id}` sau mỗi `poll_after_ms`, cho tới khi `status` là `completed`, `partial` hoặc `error`.
4. **Timeout trên giao diện:** model API khoảng 2 phút; `qwen3.5-4b` khoảng 8 phút. Hiện tiến độ theo `current_step`.
5. **Hiển thị 3 phần** `decision` / `explanation` / `advice`, cùng `evidence` và `warnings`.
   - Mọi chuỗi là văn bản thuần: escape khi hiển thị, không render HTML hay markdown, link chỉ hiện dạng chữ.
6. **Model local "not hosted":** hiện `reason` và `benchmark` (accuracy/F1) của model, nhưng không cho chọn.
7. **Xử lý lỗi:**
   - `409 MODEL_NOT_READY`: gợi ý chọn model khác.
   - `429` hoặc `503`: đọc `retry_after_s`.
   - `404` khi poll: kết quả đã hết hạn, hoặc backend vừa khởi động lại; cho người dùng gửi lại.

**Tin nhắn mẫu gửi Sơn** (không chứa token):
> Backend SmishX đã chạy. URL: `https://…` (đặt vào `SMISHX_BACKEND_URL`). Token mình gửi riêng, bạn lưu vào biến môi trường trên Render, đừng để trong code frontend. Hợp đồng: `docs/api-contract.md`, JSON mẫu: `docs/golden/` trên branch `backend-api`. `X-Client-Id` nhớ lưu theo phiên người dùng lúc tạo job rồi dùng lại khi poll. Model mặc định hiện là Groq; Qwen3.5 4B chạy local nên chậm (~1,5–6 phút).

**Sơn tự kiểm tra kết nối:**
```bash
curl -s $SMISHX_BACKEND_URL/v1/health                                    # {"status":"ok"}
curl -s $SMISHX_BACKEND_URL/v1/engine -H "Authorization: Bearer $SMISHX_BACKEND_TOKEN"
```

---

## 6. Xử lý sự cố

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `smishx.sh up` báo Docker is not running | Docker Desktop chưa mở | Mở Docker Desktop, chờ biểu tượng chuyển xanh |
| `qwen3.5-4b` hiện `unavailable`: "not reachable" | App Ollama chưa chạy | Mở app Ollama |
| `qwen3.5-4b` hiện `unavailable`: "not downloaded" | Chưa tải model | `ollama pull qwen3.5:4b` |
| Job Gemini lỗi `LLM_PROVIDER_ERROR` | Key Gemini bị `403` (project không có free tier) | Tạo key mới ở project mới, hoặc dùng Groq |
| `409 MODEL_NOT_READY` với `rate_limited` | Hết hạn mức free của model | Chờ `retry_after_s` hoặc chọn model khác |
| Sơn nhận `401` | Token sai hoặc thiếu chữ `Bearer ` | So lại token; header phải là `Authorization: Bearer <token>` |
| Sơn nhận `404` khi poll | `X-Client-Id` khác lúc tạo job, kết quả quá 1 giờ, hoặc backend vừa khởi động lại | Dùng đúng `X-Client-Id` đã lưu; gửi lại job |
| URL tunnel không mở được | Tunnel `quick` đã đổi URL sau lần `up` mới | `smishx.sh url` và gửi URL mới cho Sơn, hoặc dùng ngrok |

---

## 7. Ngày vấn đáp: checklist

- [ ] Sạc đầy pin, cắm sạc. Mở Docker Desktop và Ollama.
- [ ] `deploy/local/smishx.sh up` và kiểm tra `status`. Gửi URL cho Sơn nếu dùng tunnel `quick`.
- [ ] Thử 1 tin mẫu bằng model API (Groq hoặc Gemini) trên web của Sơn.
- [ ] Chuẩn bị số benchmark: Qwen3-VL 8B acc 0.9075 / F1 0.9052; Gemma 3 12B acc 0.8375 / F1 0.8533. Số đo trên 1.200 SMS, cùng model Ollama. Nguồn: `experiments/benchmark_summary.json`.
- [ ] Nhớ các điểm khác paper, đều có trong `provenance.deviations` của mỗi kết quả:
  - không dùng GPT-4o;
  - chụp ảnh bằng Jina;
  - bước dự phòng lấy link từ SMS khi model bỏ sót;
  - thiếu key Google Search nếu không cấu hình.
- [ ] Demo xong: `deploy/local/smishx.sh down`.

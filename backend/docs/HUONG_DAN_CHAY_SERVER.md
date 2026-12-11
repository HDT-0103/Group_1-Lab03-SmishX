# Hướng dẫn chạy SmishX backend và kết nối với web của Sơn

> **Ngày vấn đáp:** xem ngay [mục 7](#7-ngày-vấn-đáp-mở-server-để-demo).

Tài liệu này chỉ cách chạy backend theo từng kiểu và những gì cần gửi cho Sơn.

**Cấu hình đang dùng (cập nhật 2026-12-10):**

- Backend chạy trên Mac này bằng Docker, kèm tunnel **ngrok** có domain cố định.
- Model mặc định: **Gemini 3.5 Flash-Lite**.
- Model local: **Qwen3.5 4B** (qua app Ollama).
- Code nằm ở repo `HDT-0103/SmishX-Code` (trước đây tên là SmishX-Paper), branch `backend-api`.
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
7. **Ngày vấn đáp: mở server để demo** (đọc mục này trước khi vấn đáp)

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

| Biến                                                 | Bắt buộc    | Ghi chú                                                                                                                                                                                                                                                         |
| ----------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SMISHX_BACKEND_TOKEN`                              | **có** | Mật khẩu giữa backend và server của Sơn. Tạo bằng `openssl rand -hex 32`. Đã có trong file.                                                                                                                                                         |
| `GROQ_API_KEY`                                      | nên có      | Model `groq-gpt-oss-20b`, để dự phòng khi Gemini lỗi                                                                                                                                                                                                      |
| `GEMINI_API_KEY`                                    | nên có      | Model Gemini 3.5 Flash-Lite (mặc định) và Flash. Key hiện tại chạy được. Nếu một ngày báo `403` "free tier is not available", tạo key mới ở **project mới** trên [AI Studio](https://aistudio.google.com/apikey), không bật billing. |
| `JINA_API_KEY`                                      | nên có      | Đọc trang và chụp ảnh trang web. Không có key vẫn chạy, nhưng hạn mức thấp hơn.                                                                                                                                                                    |
| `GOOGLE_CLOUD_API_KEY`, `GOOGLE_SEARCH_ENGINE_ID` | không        | Tìm domain chính thức của brand. Thiếu thì job thành `partial`.                                                                                                                                                                                         |
| `DEFAULT_MODEL`                                     | không        | Đang đặt `gemini-3.5-flash-lite`. Model dùng khi web không chọn model nào.                                                                                                                                                                              |

`OPENROUTER_API_KEY` và `GITHUB_TOKEN` hiện không được dùng. Gemma 3 12B đã chuyển sang chạy local, và model GitHub đang tắt.

**Backend chỉ đọc file này lúc khởi động.** Sửa key xong phải chạy lại `deploy/local/smishx.sh up`, không thì backend vẫn dùng key cũ.

### 0.3 File `deploy/local/.env` (cấu hình tunnel)

File này cũng được gitignore. Trên máy này nó đã được điền sẵn:

| Biến                   | Giá trị hiện tại                                                                |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `TUNNEL`              | `ngrok`                                                                           |
| `NGROK_AUTHTOKEN`     | đã điền (bí mật, không gửi ai)                                              |
| `NGROK_DOMAIN`        | domain cố định của bạn, dạng `xxxx.ngrok-free.dev`, không có `https://` |
| `LOCAL_MODELS_HOSTED` | `qwen3.5-4b`                                                                      |

**Đừng điền nhầm 2 file:** biến `NGROK_*` để ở `deploy/local/.env`; các key model và token để ở `worker/.env`.

---

## 1. Chạy trên Mac kèm tunnel ngrok (cách chính, dùng khi demo)

Mở Docker Desktop (và Ollama nếu dùng Qwen), rồi chạy các lệnh dưới đây từ thư mục `backend/` của repo (`cd ~/Project/Lab/ML/lab_03/SmishX-Paper/backend`):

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
Public:    https://<domain-ngrok-của-bạn>
For Sơn:   SMISHX_BACKEND_URL=https://<domain-ngrok-của-bạn>   (token: SMISHX_BACKEND_TOKEN in worker/.env, send privately)
```

Với ngrok, URL **giữ nguyên qua mọi lần `up`/`down`**.

**Đổi kiểu tunnel** bằng biến `TUNNEL` trong `deploy/local/.env`. Máy này đang dùng `ngrok`; `quick` là phương án dự phòng không cần tài khoản:

| `TUNNEL=`                       | URL                                                                               | Cần gì                                                                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `quick` (dự phòng)            | Ngẫu nhiên, **đổi sau mỗi lần `up`**. Phải gửi lại URL cho Sơn. | Không cần tài khoản                                                                                                                        |
| `ngrok` (**đang dùng**) | **Cố định**: Sơn chỉ đặt một lần                                   | Tài khoản ngrok free. Lấy `NGROK_AUTHTOKEN` (Your Authtoken) và `NGROK_DOMAIN` (mục Domains, mỗi tài khoản free được 1 domain). |

**Dùng ngrok:**

- Điền `NGROK_AUTHTOKEN` và `NGROK_DOMAIN` (không có `https://`) vào **`deploy/local/.env`**, **không** phải `worker/.env`. Trên máy này đã điền xong.
- Gói free chỉ cho chạy **1 tunnel cùng lúc**. Nếu đang mở ngrok ở chỗ khác, tunnel sẽ không lên được.
- Gói free hiện một trang cảnh báo HTML khi URL được mở bằng trình duyệt. Server của Sơn gọi bằng code nên không gặp; nếu có gặp, thêm header `ngrok-skip-browser-warning: 1` vào request.

**Model local trên Mac:** `LOCAL_MODELS_HOSTED=qwen3.5-4b` là mặc định. Đặt `none` nếu không muốn dùng model local.

**Thời gian đã đo trên máy này** (Intel i5, 16 GB; model local chạy bằng CPU; đo qua ngrok ngày 2026-12-10):

| Model                               | Tin không có link | Tin có link                                                               |
| ----------------------------------- | ------------------- | -------------------------------------------------------------------------- |
| Gemini 3.5 Flash-Lite (mặc định) | ~2–3 giây         | ~10–20 giây                                                              |
| Gemini 3.5 Flash                    | vài giây          | ~30–100 giây (lâu hơn khi Google quá tải)                            |
| Groq GPT-OSS 20B                    | ~3–10 giây        | ~10–35 giây (không phân tích ảnh)                                    |
| Qwen3.5 4B                          | ~80–130 giây      | ~150–350 giây (riêng bước quyết định cuối có thể mất ~3 phút) |

Qwen3-VL 8B và Gemma 3 12B chạy được về RAM nhưng rất chậm, nên để "not hosted" và trình bày bằng số benchmark.

**Lưu ý:**

- Mac phải bật trong lúc web cần dùng. `up` tự giữ máy không ngủ, và `down` trả lại bình thường.
- Trang web có link trong SMS sẽ thấy IP nhà bạn, vì backend kiểm tra redirect và tra WHOIS. Khi demo hãy dùng tin mẫu trong `worker/demo_cases.json`, đừng dán link phishing thật.

---

## 2. Render free (dự phòng khi Mac tắt, chỉ có model API)

Gói free có 512 MB RAM và 0,1 CPU. Service ngủ sau 15 phút không ai dùng, và lần gọi đầu sau đó chờ khoảng 1 phút. Mô phỏng trên máy: khởi động khoảng 30 giây, RAM cao nhất khoảng 74 MB.

1. Branch `backend-api` đã có trên GitHub (repo `HDT-0103/SmishX-Code`).
2. Trên [render.com](https://render.com), chọn New → Web Service, chọn repo `SmishX-Code` và branch `backend-api`.
   - Language: **Docker**.
   - Dockerfile Path: `deploy/Dockerfile`.
   - Docker Build Context Directory: `.`.
   - Instance Type: **Free**.
3. Mục Environment, thêm biến:
   - `LOCAL_MODELS_HOSTED=none`
   - `DEFAULT_MODEL=gemini-3.5-flash-lite`
   - `SMISHX_BACKEND_TOKEN`, `GROQ_API_KEY`, `JINA_API_KEY`, `GEMINI_API_KEY`: chép giá trị từ `worker/.env`.
4. Health Check Path: `/v1/health`.
5. URL có dạng `https://<tên-service>.onrender.com`.

Render dùng cùng token với bản trên Mac, nên Sơn chỉ cần đổi URL khi chuyển giữa hai bản. Bước này **chưa làm**; chỉ cần khi muốn web chạy được lúc Mac tắt.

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

| Thứ                     | Gửi qua đâu                                                        | Ghi chú                                                                                                                                                                                |
| ------------------------ | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SMISHX_BACKEND_URL`   | chat bình thường                                                   | `https://` + `NGROK_DOMAIN` trong `deploy/local/.env` (hoặc URL Render). Không có `/v1` ở cuối. Gửi **một lần**, vì URL ngrok không đổi.                      |
| `SMISHX_BACKEND_TOKEN` | **kênh riêng** (tin nhắn riêng, tự xóa sau khi Sơn lưu) | Lấy bằng `grep SMISHX_BACKEND_TOKEN worker/.env`. Sơn lưu trong biến môi trường của server Render, **không** đặt trong code frontend (vì trình duyệt sẽ thấy). |
| Hợp đồng API          | link GitHub                                                           | `https://github.com/HDT-0103/SmishX-Code/blob/backend-api/docs/api-contract.md`                                                                                                       |
| JSON mẫu                | link GitHub                                                           | `https://github.com/HDT-0103/SmishX-Code/tree/backend-api/docs/golden`                                                                                                                |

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
8. **ngrok:** nếu nhận về một trang HTML thay vì JSON, đó là trang cảnh báo của ngrok free. Thêm header `ngrok-skip-browser-warning: 1` vào mọi request.

**Tin nhắn mẫu gửi Sơn** (không chứa token):

> Backend SmishX đã chạy. URL: `https://…` (đặt vào `SMISHX_BACKEND_URL`). Token mình gửi riêng, bạn lưu vào biến môi trường trên Render, đừng để trong code frontend. Hợp đồng: `docs/api-contract.md`, JSON mẫu: `docs/golden/`, trên repo `HDT-0103/SmishX-Code`, branch `backend-api`. `X-Client-Id` nhớ lưu theo phiên người dùng lúc tạo job rồi dùng lại khi poll. Model mặc định là Gemini 3.5 Flash-Lite (~10–20 giây); Groq để dự phòng; Qwen3.5 4B chạy local nên chậm (~1,5–6 phút). Nếu nhận về HTML thay vì JSON, thêm header `ngrok-skip-browser-warning: 1`.

**Sơn tự kiểm tra kết nối:**

```bash
curl -s $SMISHX_BACKEND_URL/v1/health                                    # {"status":"ok"}
curl -s $SMISHX_BACKEND_URL/v1/engine -H "Authorization: Bearer $SMISHX_BACKEND_TOKEN"
```

---

## 6. Xử lý sự cố

| Triệu chứng                                                           | Nguyên nhân thường gặp                                                                      | Cách xử lý                                                                                                                                                                            |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `smishx.sh up` báo Docker is not running                             | Docker Desktop chưa mở                                                                         | Mở Docker Desktop, chờ biểu tượng chuyển xanh                                                                                                                                      |
| `qwen3.5-4b` hiện `unavailable`: "not reachable"                   | App Ollama chưa chạy                                                                           | Mở app Ollama                                                                                                                                                                           |
| `qwen3.5-4b` hiện `unavailable`: "not downloaded"                  | Chưa tải model                                                                                 | `ollama pull qwen3.5:4b`                                                                                                                                                               |
| Job Gemini lỗi, thông báo có `403` / "free tier is not available" | Project chứa key không có free tier                                                           | Tạo key mới ở project mới trên AI Studio, sửa `worker/.env`, rồi `smishx.sh up` lại                                                                                          |
| Gemini 3.5 Flash chạy rất lâu hoặc lỗi `503` / "high demand"     | Google đang quá tải (tạm thời, không phải lỗi key)                                       | Dùng Flash-Lite hoặc Groq, thử lại sau                                                                                                                                               |
| Đã đổi key mà backend vẫn dùng key cũ                           | Backend chỉ đọc `worker/.env` lúc khởi động                                             | `deploy/local/smishx.sh up` lại                                                                                                                                                       |
| `409 MODEL_NOT_READY` với `rate_limited`                           | Hết hạn mức free của model                                                                   | Chờ `retry_after_s` hoặc chọn model khác                                                                                                                                           |
| Sơn nhận `401`                                                      | Token sai hoặc thiếu chữ `Bearer `                                                          | So lại token; header phải là `Authorization: Bearer <token>`                                                                                                                        |
| Sơn nhận `404` khi poll                                             | `X-Client-Id` khác lúc tạo job, kết quả quá 1 giờ, hoặc backend vừa khởi động lại | Dùng đúng `X-Client-Id` đã lưu; gửi lại job                                                                                                                                    |
| URL ngrok không trả lời                                              | Tunnel chưa lên: sai token hoặc domain, hoặc đang có tunnel ngrok khác chạy              | Xem log: `docker compose -f deploy/local/docker-compose.yml --env-file deploy/local/.env --profile ngrok logs tunnel-ngrok`; kiểm tra `deploy/local/.env`; tắt ngrok ở chỗ khác |
| `smishx.sh up` báo "needs NGROK_AUTHTOKEN and NGROK_DOMAIN"          | Thiếu 2 biến trong `deploy/local/.env` (hay gặp khi điền nhầm vào `worker/.env`)      | Điền vào `deploy/local/.env`                                                                                                                                                        |
| Mở URL bằng trình duyệt thấy trang cảnh báo ngrok                | Gói free luôn hiện trang này cho trình duyệt                                               | Bình thường. Server của Sơn không bị; nếu bị thì thêm header `ngrok-skip-browser-warning: 1`                                                                                |

---

## 7. Ngày vấn đáp: mở server để demo

Làm theo đúng thứ tự. Toàn bộ mất khoảng 5 phút. Nên làm trước giờ vấn đáp **ít nhất 30 phút**, để còn thời gian xử lý nếu có lỗi.

### Bước 1: Chuẩn bị máy

- [ ] Cắm sạc, tắt chế độ tiết kiệm pin, kết nối Wi-Fi ổn định.
- [ ] Mở **Docker Desktop** và chờ biểu tượng cá voi trên thanh menu đứng yên (khoảng 1 phút).
- [ ] Mở **Ollama**. Chỉ cần nếu muốn demo Qwen3.5 4B chạy local.

### Bước 2: Mở Terminal và bật server

```bash
cd ~/Project/Lab/ML/lab_03/SmishX-Paper
```

```bash
deploy/local/smishx.sh up
```

Chờ tới khi hiện 3 dòng này (lần đầu trong ngày có thể mất 1–2 phút):

```
Backend:   http://127.0.0.1:8099  ({"status":"ok"})
Public:    https://<domain-ngrok-của-bạn>
For Sơn:   SMISHX_BACKEND_URL=https://<domain-ngrok-của-bạn> ...
```

URL ngrok cố định (là `NGROK_DOMAIN` trong `deploy/local/.env`), nên **không cần gửi lại cho Sơn**. Ở các lệnh dưới, thay `<domain-ngrok-của-bạn>` bằng domain đó.

### Bước 3: Kiểm tra

```bash
deploy/local/smishx.sh status
```

Phải thấy:

- `gemini-3.5-flash-lite`, `gemini-3.5-flash`, `groq-gpt-oss-20b` ở trạng thái `available`.
- `qwen3.5-4b` cũng `available` nếu Ollama đang mở.
- `qwen3-vl-8b` và `gemma3-12b` là `unavailable` với lý do "Not hosted…". **Như vậy là đúng**: hai model này được trình bày bằng số benchmark.

Thử từ Internet. Lệnh này phải trả `{"status":"ok"}`:

```bash
curl -s https://<domain-ngrok-của-bạn>/v1/health
```

### Bước 4: Thử 1 lượt trên web của Sơn (trước giờ vấn đáp)

- [ ] Mở web của Sơn, chọn engine **smishx-agent**, model **Gemini 3.5 Flash-Lite** (mặc định). Dán tin mẫu `j` ở dưới; kết quả phải ra phishing sau khoảng 10–20 giây.

### Tin mẫu để demo

Toàn bộ là tin **giả lập**, link trỏ tới domain `example.*`, không phải phishing thật. **Không dán link lừa đảo thật** khi demo.

| Tin                      | Nội dung (copy nguyên văn)                                                                                                                        | Kết quả mong đợi |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `j` có link           | `Example Post: your parcel is held at the depot due to an unpaid $1.99 fee. Pay now to avoid return: https://example.org/pay-fee`                  | phishing             |
| `i` có link và brand | `Example Bank ALERT: unusual sign-in detected. Your account will be locked in 2 hours. Confirm your identity now: https://example.net/bank-verify` | phishing             |
| `m` không có link    | `Hello, this is the Example Tax Office. You have an unpaid refund. Reply with your full name and date of birth to receive it.`                     | phishing             |
| `b` tin bình thường | `Hi, are we still on for dinner at 7 tonight?`                                                                                                     | legitimate           |

Nên chọn model nào khi demo:

- **Gemini 3.5 Flash-Lite:** nhanh (~10–20 giây) và có phân tích ảnh chụp trang web. Dùng để demo chính.
- **Groq GPT-OSS 20B:** dự phòng nếu Gemini lỗi. Nhanh nhưng không đọc ảnh.
- **Qwen3.5 4B (local):** chỉ dùng để chứng minh chạy được model local. Mất **1,5–6 phút** mỗi tin, nên chỉ demo tin `b` (khoảng 80 giây) hoặc bật từ trước.
- **Gemini 3.5 Flash:** chất lượng tốt hơn nhưng có lúc Google quá tải, một tin mất tới ~100 giây.

### Số liệu để trình bày

| Model                 | Accuracy | Precision | Recall | F1     | Ghi chú                                          |
| --------------------- | -------- | --------- | ------ | ------ | ------------------------------------------------- |
| GPT-4o (paper SmishX) | 0.988    |           |        |        | kết quả trong paper                             |
| Qwen3-VL 8B           | 0.9075   | 0.8938    | 0.917  | 0.9052 | không host vì máy yếu                         |
| Gemma 3 12B           | 0.8375   | 0.755     | 0.981  | 0.8533 | báo nhầm tin thật nhiều (184 FP), không host |

- **Dữ liệu:** 1.200 SMS (622 legitimate, 319 spam, 259 smishing), chạy bằng Ollama trên Kaggle (2× T4, context 8192).
- **Nguồn:** `experiments/benchmark_summary.json`.

### Câu hỏi hay gặp: "Khác paper ở đâu?"

Các điểm khác đều nằm trong `provenance.deviations` của mỗi kết quả:

- Không dùng GPT-4o (dùng Gemini, Groq hoặc model local), nên kết quả không so trực tiếp được với paper.
- Ảnh chụp trang web lấy qua Jina Reader thay vì trình duyệt Puppeteer.
- Theo dõi redirect có giới hạn số lần chuyển hướng và chặn địa chỉ nội bộ (SSRF), cho an toàn.
- Bước dự phòng: nếu model bỏ sót link có trong SMS, backend tự lấy link đó để phân tích. Tắt được bằng `URL_FALLBACK=0`.
- Không có key Google Search thì bỏ qua bước tìm domain chính thức của brand, và kết quả là `partial`.

### Nếu có sự cố lúc demo

| Hiện tượng                             | Làm gì                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Gemini báo lỗi hoặc chạy quá lâu    | Đổi sang **Groq** trên web                                                                       |
| Web của Sơn không gọi được backend | Chạy `deploy/local/smishx.sh status`. Nếu cần thì `deploy/local/smishx.sh down`, rồi `up` lại |
| Mất mạng                                | Bật hotspot điện thoại, rồi `down` / `up` lại                                                   |
| Tất cả đều hỏng                      | Mở `docs/golden/completed.json` để trình bày mẫu kết quả, kết hợp bảng benchmark ở trên    |

### Bước 5: Xong vấn đáp

```bash
deploy/local/smishx.sh down
```

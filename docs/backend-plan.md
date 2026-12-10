# SmishX backend: quyết định đã chốt và kế hoạch

Cập nhật: 2026-12-09. Nhánh làm việc: `backend-api` (fast-forward từ `live-worker` của Sơn, đã gồm toàn bộ `Tri_Test_Models`).
Hợp đồng API: [`docs/api-contract.md`](api-contract.md).

## 1. Quyết định đã chốt

### Kiến trúc
- Web cho người dùng thật. **Toàn bộ workflow chạy ở backend.** Frontend chỉ gửi SMS và nhận JSON.
- Web của Sơn (Vite + server, chạy trên Render free, `viguard-intelligence.onrender.com`) chứa **2 đồ án**:
  - **ViGuard** (`viguard-ml`): backend riêng, không thuộc kế hoạch này.
  - **Lab03/SmishX** (`smishx-agent`): backend này.
- Trình duyệt chỉ gọi `/api/v1` của server Render. Server Render giữ token rồi gọi sang backend. Trình duyệt không bao giờ thấy token.
- Backend chạy trên **VM Oracle Cloud Always Free (ARM A1, 4 OCPU, 24GB RAM)** trong Docker. Không dùng Render, Vercel hay Codespaces cho backend.
- Chỉ dùng gói **free**.

### API
- **Bất đồng bộ:** `POST /v1/analyses` trả `202` cùng `analysis_id`, rồi `GET /v1/analyses/{id}` được gọi định kỳ cho tới khi xong. Có thêm `DELETE`, `/v1/models`, `/v1/engine` và `/v1/health`.
- **Mỗi lần phân tích dùng đúng 1 model** do người dùng chọn. Không so sánh nhiều model.
- Kết quả gồm **3 phần như paper** (mục 3.4, Hình 2): **quyết định**, **giải thích** và **lời khuyên**. `evidence[]` là bằng chứng hỗ trợ, không phải phần thứ 4.
- Đầu ra viết **tiếng Anh**, vì giữ nguyên prompt gốc.
- Input và output ghi đầy đủ ở mục 1A của hợp đồng, kể cả những gì **không có**.

### Pipeline và an toàn
- Giữ nguyên prompt và thứ tự bước của `main.py`. Mọi điểm khác paper được ghi trong `provenance.deviations`.
- **Screenshot chụp qua Jina Reader** (mặc định). Puppeteer chỉ là lựa chọn tắt sẵn, dùng khi chạy benchmark, không dùng cho người dùng công khai.
- Screenshot **chỉ nằm trong backend** để model vision đọc rồi bị xóa. Không bao giờ trả cho frontend.
- Máy backend chỉ chạm trực tiếp vào link qua request HEAD (lấy redirect, có SSRF guard). Nội dung trang và ảnh do Jina lấy.
- Không log và không lưu SMS. Kết quả tự xóa sau 1 giờ. Không bịa nhãn khi LLM lỗi.

### Model
| `model_id` | Chạy ở đâu | Vision | Ghi chú |
|---|---|---|---|
| `qwen3.5-4b` | **Ollama trên VM Oracle** (local) | có | Một bạn trong nhóm làm. Nhẹ nhất, đề xuất làm model local mặc định. Phải tắt thinking. |
| `qwen3-vl-8b` | **Ollama trên VM Oracle** (local) | có | Đã benchmark: acc 90.75%. |
| `gemma3-12b` | **API qua OpenRouter** (`google/gemma-3-12b-it:free`) | có | Không chạy local. Báo nhầm nhiều, nên không đặt làm mặc định. |
| `gemini-3.5-flash`, `gemini-3.5-flash-lite` | API (Google AI Studio) | có | Sơn đã chạy thử. |
| `groq-gpt-oss-20b` | API (Groq) | không | Một bạn trong nhóm làm. Chỉ ~8K token/phút. |
| các model khác (GitHub Models, OpenRouter, Cloudflare) | API | tùy model | Thêm sau, chỉ cần một mục registry cộng key. |

- **Hai model Qwen được tải sẵn trên VM** (`ollama pull`). Đặt `OLLAMA_MAX_LOADED_MODELS=1` để mỗi lúc chỉ một model nằm trong RAM; đổi model chỉ mất thời gian nạp lại, không phải tải lại. Ngữ cảnh `OLLAMA_CONTEXT_LENGTH=8192`.
- Ước lượng tài nguyên: 2 model chiếm ~10GB ổ đĩa. RAM khi chạy khoảng 5GB (4B) hoặc 8GB (8B), nằm trong 24GB. Tốc độ trên CPU chậm, phải đo thật trên VM.

## 2. Kế hoạch code (Claude làm, trên nhánh `backend-api`)

| # | Việc | Trạng thái |
|---|---|---|
| B1 | Registry model: `worker/models.yaml` cùng bộ nạp; mỗi model có `base_url`, biến môi trường chứa key, `vision`, `json_mode`, `kind`, deadline riêng | **xong** (test offline). Server chưa dùng registry: nối vào ở B5 |
| B2 | Chụp screenshot qua Jina (`SCREENSHOT_PROVIDER=jina\|puppeteer`), chỉ tải ảnh từ domain của Jina, giới hạn dung lượng | **xong** (test offline). Header và domain ảnh thật của Jina cần kiểm tra ở B9 |
| B3 | Hệ thống job bất đồng bộ (`worker/jobs.py`): hàng đợi; luồng local chạy 1 job, luồng API chạy 2 job song song; hủy job; kết quả giữ 1 giờ; `Idempotency-Key`; rate limit theo `X-Client-Id`; trần job/ngày toàn hệ thống; cache; `analysis_id` 128 bit gắn với `X-Client-Id` của người tạo | **xong** (39 test offline). Chưa có endpoint HTTP: nối ở B5 |
| B4 | Schema v1 (`worker/views.py`): `decision` / `explanation` / `advice` / `evidence[]` (có `data`, `fed_to_model`, `url_index`), body lỗi chung, `/v1/engine`, `/v1/models`; lọc văn bản thuần; golden JSON trong `docs/golden/` sinh từ code và được test kiểm tra | **xong** (15 test). Chưa có endpoint HTTP: nối ở B5 |
| B5 | Endpoint `/v1/*` theo hợp đồng (`worker/api_v1.py`): health, engine, models, tạo/lấy/hủy job; body lỗi chung, `Retry-After`, `Location`, `X-Request-ID`, `Cache-Control: no-store`; giới hạn đọc từ env; `/analyze` cũ chỉ bật khi record hoặc `WORKER_LEGACY_API=1` | **xong** (44 test HTTP) |
| B6 | Hạn mức từng model: `requests_per_day` trong `models.yaml`, đếm request LLM theo ngày UTC; provider trả 429 thì tạm dừng model (60 giây, gấp đôi mỗi lần, tối đa 1 giờ); `/v1/models` hiện `rate_limited` và `quota`; `POST` nhận `409 MODEL_NOT_READY` kèm `retry_after_s` | **xong** (12 test mới) |
| B7 | Test | **xong** (204 test offline, làm dần qua B2–B6) |
| B8 | Docker ARM64 (`deploy/`): image backend không Chrome (~65 MB, non-root, read-only), compose gồm backend + Ollama + cloudflared, script tải model, hướng dẫn deploy | **xong phần build** (đã build và chạy thử ARM64 qua giả lập trên Mac). Chờ VM Oracle để chạy thật |
| B9 | Kiểm tra từng model thật bằng `worker/demo_cases.json` (tin mẫu tổng hợp) | chưa (cần VM và key) |

**Host thay cho Oracle: Hugging Face Space (2026-12-09).** Xem `deploy/README.md`, phần Option B.
- Bản `api` cho demo: Gemini và Groq. Bản `qwen` có thêm Qwen3.5 4B qua Ollama.
- Qwen3-VL 8B và Gemma 3 12B: 2 vCPU quá chậm, nên trình bày bằng số benchmark (cùng model Ollama đã đo trên Kaggle).
- `gemma3-12b` chuyển về chạy local (`gemma3:12b`, cùng cấu hình với benchmark), vì OpenRouter đã bỏ bản free.
- Model local chỉ báo `available` khi Ollama đang chạy và đã tải model (`LOCAL_MODELS_HOSTED` chọn model nào được host).
- Groq `gpt-oss-20b`: `json_mode: false` cộng `reasoning_effort: medium`. Vẫn còn khoảng 1/6 lần bỏ sót link ở bước trích xuất.

**Chạy thử trên Mac (2026-12-09, SMS mẫu tổng hợp, image Docker của B8):**
- Groq `gpt-oss-20b`: chạy được, mỗi job 8–30 giây. Với JSON mode model này trả "không có URL" cho tin có link, nên đã đặt `json_mode: false` trong `models.yaml`.
- Gemini (Flash, Flash-Lite): `403`. Google báo free tier không dùng được cho project của key hiện tại. Cần tạo key ở project mới trên AI Studio.
- `gemma3-12b`: `404`. OpenRouter không còn bản `google/gemma-3-12b-it:free`, chỉ còn bản trả phí. Cần chọn cách thay.
- Model local hiện vẫn báo `available` dù Ollama chưa chạy: nên kiểm tra Ollama trước khi nhận job.
| B10 | Tài liệu deploy; sửa hợp đồng theo góp ý của Sơn | chưa |

## 3. Việc bạn (Trí) cần làm

1. **Gửi hợp đồng cho Sơn** sau khi commit và push nhánh `backend-api`, nhờ Sơn trả lời 4 câu hỏi ở mục 8.
2. **Bảo bạn làm 2 model** (qwen3.5:4b, gpt-oss-20b) đẩy code lên **một nhánh riêng**, đừng đẩy vào `backend-api`. Nhờ bạn ấy gửi kèm:
   - bạn ấy có sửa `main.py` hay prompt không;
   - cấu hình Ollama, nhất là cách tắt thinking của qwen3.5;
   - kết quả benchmark trên 1.200 tin (nếu có).
3. **Tạo VM Oracle A1:**
   - Ubuntu 24.04 aarch64, 4 OCPU, 24GB RAM. Tăng ổ khởi động lên khoảng 100GB, vẫn trong mức 200GB miễn phí.
   - Nên nâng tài khoản lên Pay-As-You-Go để VM không bị thu hồi khi ít dùng. Vẫn miễn phí trong giới hạn free, nhưng phải gắn thẻ.
   - Cài Docker. **Không mở cổng nào ngoài SSH.** Backend sẽ ra Internet qua Cloudflare Tunnel.
4. **Chuẩn bị HTTPS:** một domain trên Cloudflare (domain rẻ hoặc subdomain có sẵn) để làm Cloudflare Tunnel. Nếu không có domain thì báo lại để chọn cách khác.
5. **Tạo API key**, lưu vào `worker/.env` trên VM. Không gửi key qua chat, không commit.
   - Jina: key free.
   - Google AI Studio: project **không bật billing**.
   - OpenRouter (cho Gemma).
   - Groq.
   - GitHub PAT có quyền `models:read` (không bắt buộc).
   - Google Custom Search (không bắt buộc; kiểm tra xem còn đăng ký được không).
6. **Tạo `SMISHX_BACKEND_TOKEN`** (ví dụ `openssl rand -hex 32`), gửi riêng cho Sơn qua kênh an toàn.
7. **Đổi Kaggle token** đã từng dán vào chat trước đây (nếu chưa đổi).

## 4. Việc của Sơn

Sơn đã duyệt hợp đồng (2026-12-09); 7 điều chỉnh của Sơn đã được đưa vào `docs/api-contract.md` (mục 8–9).

- Server Render: chuyển sang luồng gọi định kỳ, gửi `X-Client-Id`, đọc schema mới.
- Giao diện: hiện 3 phần (quyết định, giải thích, lời khuyên); bằng chứng và `detailed_report` để sau nút "Xem chi tiết"; thêm chọn model từ `/v1/models`.
- Ở `/compare`: hiện kết quả của mỗi engine ngay khi engine đó xong.

**Chạy trên Mac kèm tunnel (xong 2026-12-10).** Xem `deploy/README.md`, Option C và D.
- `deploy/local/smishx.sh up|url|status|logs|down` đã chạy thử qua URL công khai của Cloudflare: health `ok`, thiếu token nhận `401`.
- `qwen3.5-4b` trên Mac: đã tắt thinking (`reasoning_effort: none`, vì `think: false` bị bỏ qua) và tắt JSON mode. Tin không có link mất ~80 s; tin có link (đủ các bước) mất ~150–230 s.
- Sửa lỗi: model trả `["non"]` trong danh sách bị đếm thành 1 URL. Giờ các giá trị giữ chỗ bị bỏ đi.
- Render free mô phỏng (512 MB, 0,1 CPU): khởi động ~30 s, RAM cao nhất 74 MB.
- Ollama app trên Mac đang dùng context 4096. Đã chạy `launchctl setenv OLLAMA_CONTEXT_LENGTH 8192`; có hiệu lực sau khi mở lại app.
- Bước dự phòng lấy link (2026-12-10): khi model bỏ sót, link có nguyên văn trong SMS được thêm vào và phân tích. Có ghi trong `provenance.deviations`; tắt bằng `URL_FALLBACK=0`. Đã kiểm tra với Groq và Qwen thật.
- `call_timeout_s` riêng cho từng model local (600–900 s). Trước đó, bước quyết định cuối của Qwen trên Mac bị ngắt ở 120 s; giờ cả pipeline chạy xong trong 344 s.
- Hướng dẫn chạy server và danh sách cần gửi Sơn: `docs/HUONG_DAN_CHAY_SERVER.md`.

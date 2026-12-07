# Chạy Puppeteer/Chrome an toàn (Docker)

Worker mở URL của SMS (có thể là phishing). Chrome **chỉ** được chạy trong container, trên máy/VM riêng, không trên Render.

## Chạy

```bash
cp worker/config.example.env worker/.env      # điền LLM_*, WORKER_TOKEN (JINA/GOOGLE tùy chọn)
export GIT_COMMIT=$(git rev-parse --short=12 HEAD)
docker compose up --build                     # lắng nghe 127.0.0.1:8099
curl -s localhost:8099/health
curl -s -X POST localhost:8099/analyze -H "Authorization: Bearer $WORKER_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"text":"Your parcel is on the way. Details: https://example.com/track"}'
```
Chế độ ghi lại: thêm `command: ["python","-m","worker.server","--host","0.0.0.0","--port","8099","--record"]`
vào compose (hoặc `WORKER_RECORD=1`). Sau khi bạn xem kết quả: `POST /runs/<run_id>/approve`
với `{"approve_screenshots": false}`; chỉ đặt `true` sau khi đã xem ảnh chụp (ảnh có thể chứa nội dung phishing/PII).
Thư mục `recorded_runs/` được mount; trên Linux cần `chown 10001 recorded_runs`.

Đưa ra ngoài bằng tunnel (Cloudflare Tunnel/ngrok) trỏ vào `127.0.0.1:8099`; không publish cổng ra interface công cộng.

## Lớp bảo vệ

| Lớp | Cách làm |
|---|---|
| Cô lập tiến trình | container non-root (uid 10001), `read_only`, `cap_drop: ALL`, `no-new-privileges`, giới hạn pids/RAM/CPU, `/tmp` là tmpfs |
| Chrome | headless, `--no-sandbox` (bắt buộc khi không có user namespace/SYS_ADMIN; **container là sandbox**), tải xuống bị chặn (`Browser.setDownloadBehavior deny`), popup bị đóng, dialog bị bỏ qua, hồ sơ Chrome tạm trong `/tmp` |
| SSRF – Chrome | `crawler_safe.js` chặn mọi request (kể cả redirect, sub-resource) tới scheme ngoài http/https, cổng ngoài 80/443/8080/8443, credentials trong URL, host phân giải ra IP không công khai (loopback, RFC1918, link-local gồm 169.254.169.254, CGNAT, ULA, mapped IPv6…) |
| SSRF – Python | `worker/netguard.py`: kiểm tra URL ở mọi tool; redirect tự theo từng hop (tối đa 5) và kiểm tra lại; khóa ở mức kết nối của urllib3 (chống DNS rebinding cho `requests`) |
| Giới hạn | timeout từng tool, 1 phân tích đồng thời (429 nếu bận), rate limit `RATE_LIMIT_PER_MIN`, SMS ≤ 1000 ký tự, ≤ 3 URL, ảnh ≤ 8 MB và cao ≤ 10000 px, deadline tổng |
| Dữ liệu | không log nội dung SMS/exception, không ghi SMS xuống đĩa (thư mục tạm bị xóa sau mỗi lần chạy); chỉ `--record` + approve mới lưu |
| Auth | `Authorization: Bearer $WORKER_TOKEN` (bắt buộc; thiếu token thì server không khởi động); `/health` ẩn chi tiết nếu không có token |

## Giới hạn đã biết (đọc trước khi dùng với URL phishing thật)

1. **DNS rebinding trong Chrome**: Chrome tự phân giải DNS sau khi `crawler_safe.js` đã kiểm tra, nên một domain trả IP công khai rồi đổi sang IP nội bộ có thể lọt. Giảm thiểu bằng firewall egress của host/VM: chặn đường từ container tới LAN, `169.254.0.0/16`, `10/8`, `172.16/12`, `192.168/16`. Đừng chạy worker trong mạng có dịch vụ nội bộ nhạy cảm.
2. WebSocket/WebRTC không đi qua request interception.
3. `--no-sandbox`: một lỗ hổng Chrome 0-day có thể thoát renderer nhưng vẫn bị giam trong container; hãy cập nhật image thường xuyên (`docker compose build --pull`).
4. Jina Reader chạy phía dịch vụ Jina (chúng truy cập URL, không phải máy bạn). Nội dung trang gửi tới LLM endpoint bên thứ ba.
5. Ảnh chụp và nội dung trang gửi tới endpoint LLM miễn phí: không dùng SMS thật chứa dữ liệu cá nhân.

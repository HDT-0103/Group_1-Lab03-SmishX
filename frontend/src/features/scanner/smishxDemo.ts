// Demo SMS for the SmishX agent. They are synthetic and byte-identical to the messages in
// backend/recorded_runs/smishx (real worker runs), so each one replays when the worker is
// offline and runs live when it is up. A backend test checks the match.
export const smishxDemos = [
  { name: 'Đơn hàng (có liên kết)', text: 'Your parcel is on the way. Track it here: https://example.com/track' },
  { name: 'Tin thường (không liên kết)', text: 'Hi, are we still on for dinner at 7 tonight?' },
  { name: 'Giả mạo ngân hàng', text: 'URGENT: Your bank account is suspended. Verify your password now at https://example.com/secure-login or it will be closed in 24h' },
  { name: 'Liên kết đã chết', text: 'Claim your prize now: https://smishx-dead-link-test.invalid/win' },
  { name: 'Liên kết nội bộ (bị chặn)', text: 'Your router needs a update, open http://127.0.0.1/admin and http://169.254.169.254/latest/meta-data/' },
] as const

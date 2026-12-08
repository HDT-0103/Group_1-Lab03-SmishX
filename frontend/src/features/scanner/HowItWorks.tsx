import { Disclosure } from '../../components/motion/Patterns'
import type { EngineInfo } from '../../lib/api/client'

export function HowItWorks({ agentMode }: { agentMode: EngineInfo['mode'] | null }) {
  return <div className="scanner-how" data-testid="how-it-works"><Disclosure title="Cách hoạt động">
    <ol>
      <li><strong>Bạn nhập tin.</strong> Web gửi nội dung tới backend khi bạn bấm “Phân tích SMS”.</li>
      <li><strong>Dịch vụ SmishX phân tích.</strong> Trích URL và thương hiệu, theo chuỗi chuyển hướng, tra WHOIS, đọc nội dung trang, chụp ảnh trang, rồi LLM đưa ra phán quyết và lời giải thích. Bước nào chạy còn tùy tin nhắn và cấu hình.</li>
      <li><strong>Web hiển thị từng bước.</strong> Mở Investigation từ kết quả để xem trạng thái, thời gian và bằng chứng mà dịch vụ trả về.</li>
    </ol>
    {agentMode === 'recorded' && <p><strong>Hiện tại:</strong> dịch vụ đang offline, nên kết quả là bản ghi của một lần chạy trước; không có phân tích mới.</p>}
    <p>Web không tự truy cập liên kết, tìm kiếm hay gọi LLM; các việc đó thuộc dịch vụ phân tích.</p>
    <p>Pipeline phân tích kế thừa từ paper SmishX (Wang và cộng sự, SOUPS 2025), có điều chỉnh ghi trong “Lưu ý từ engine”. Giao diện giải thích và Investigation do nhóm xây dựng.</p>
  </Disclosure></div>
}

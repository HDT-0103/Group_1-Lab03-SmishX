import type { ReactNode } from 'react'
import type { ApiError, EngineInfo } from '../../lib/api/client'
import type { Lang } from '../../lib/lang'

type ErrorText = { title: string; detail: string }

const vi = {
  errors: {
    NETWORK_ERROR: { title: 'Mất kết nối khi gửi tin nhắn', detail: 'Kiểm tra lại kết nối backend, sau đó chủ động thử lại. Nội dung vẫn được giữ tại đây.' },
    TIMEOUT: { title: 'Yêu cầu đã quá thời gian chờ', detail: 'Chưa nhận được kết quả. Bạn có thể thử lại; yêu cầu trước có thể vẫn đang chạy trên máy chủ.' },
    CANCELLED: { title: 'Đã ngừng chờ phản hồi', detail: 'Trình duyệt đã hủy yêu cầu. Chưa có xác nhận tác vụ trên máy chủ đã dừng.' },
    INVALID_RESPONSE: { title: 'Phản hồi chưa đúng định dạng', detail: 'Không thể trình bày kết quả một cách tin cậy. Hãy kiểm tra kết nối và thử lại.' },
    MODEL_NOT_READY: { title: 'Engine chưa sẵn sàng', detail: 'Backend chưa có mô hình hoặc dịch vụ phân tích cho engine này. Bấm “Kiểm tra lại kết nối”; nếu vẫn vậy, người vận hành cần bật dịch vụ.' },
    ENGINE_NOT_FOUND: { title: 'Không tìm thấy engine', detail: 'Hãy kiểm tra lại danh sách engine từ backend.' },
    INVALID_REQUEST: { title: 'Nội dung chưa được API chấp nhận', detail: 'Kiểm tra nội dung và giới hạn ký tự trước khi gửi lại.' },
    REQUEST_TOO_LARGE: { title: 'Yêu cầu vượt giới hạn kích thước', detail: 'Hãy rút ngắn tin nhắn trước khi gửi lại.' },
    RATE_LIMITED: { title: 'Engine đang bận', detail: 'Dịch vụ phân tích đang xử lý yêu cầu khác hoặc đã chạm giới hạn. Đợi khoảng một phút rồi bấm “Phân tích SMS” lại; không có yêu cầu tự động gửi thêm.' },
    UPSTREAM_TIMEOUT: { title: 'Engine xử lý quá thời gian', detail: 'Dịch vụ phân tích không trả lời kịp, ví dụ do trang trong liên kết hoặc LLM phản hồi chậm. Chưa có kết luận. Bạn có thể thử lại sau; yêu cầu trước có thể vẫn đang chạy.' },
    UPSTREAM_FAILURE: { title: 'Engine chưa hoàn tất phân tích', detail: 'Dịch vụ phân tích phía sau báo lỗi hoặc trả dữ liệu không hợp lệ nên không có kết luận. Hãy thử lại; nếu lỗi lặp lại, báo cho người vận hành.' },
    INTERNAL_ERROR: { title: 'Chưa thể xử lý yêu cầu', detail: 'Backend gặp lỗi. Nội dung tin nhắn vẫn được giữ để bạn thử lại.' },
    NOT_FOUND: { title: 'Không tìm thấy tài nguyên', detail: 'Hãy kiểm tra lại kết nối backend.' },
    ARTIFACT_INVALID: { title: 'Artifact chưa hợp lệ', detail: 'Chưa thể sử dụng artifact từ engine. Hãy kiểm tra lại trạng thái.' },
    UPSTREAM_AUTH: { title: 'Backend SmishX từ chối thông tin xác thực', detail: 'Server web không được backend SmishX chấp nhận. Đây là lỗi cấu hình phía vận hành, không phải do tin nhắn của bạn. Hãy báo cho người vận hành.' },
    MODEL_UNAVAILABLE: { title: 'Model đã chọn chưa dùng được', detail: 'Model đang bị giới hạn hoặc không khả dụng (có thể đã hết hạn mức). Hãy chọn model khác hoặc thử lại sau.' },
    UNKNOWN_MODEL: { title: 'Model không tồn tại', detail: 'Backend không biết model đã chọn. Bấm “Kiểm tra lại kết nối” để tải lại danh sách model.' },
    DAILY_LIMIT_REACHED: { title: 'Đã hết hạn mức phân tích trong ngày', detail: 'Dịch vụ SmishX miễn phí đã dùng hết số lượt trong ngày. Hãy quay lại sau; hệ thống không tự thử lại.' },
    QUEUE_FULL: { title: 'Hàng đợi SmishX đang đầy', detail: 'Có quá nhiều tin đang chờ. Hãy thử lại sau; hệ thống không tự thử lại.' },
  } as Record<ApiError['code'], ErrorText>,
  expired: { title: 'Kết quả đã hết hạn hoặc không còn', detail: 'Backend SmishX chỉ giữ kết quả trong 1 giờ và chỉ trả lại cho đúng phiên đã tạo. Hãy chạy phân tích lại; web không tự tạo kết quả.' },
  backendOffline: { title: 'Backend SmishX chưa sẵn sàng', detail: 'Server web chưa kết nối được với backend SmishX hoặc backend báo chưa sẵn sàng. Web không tự tạo kết quả. Bấm “Kiểm tra lại kết nối” sau khi người vận hành bật dịch vụ.' },
  recordedMiss: { title: 'Chưa có kết quả recorded cho tin này', detail: 'Dịch vụ phân tích đang offline nên chỉ phát lại được những tin đã ghi và duyệt, khớp chính xác từng ký tự. Hệ thống không tự tạo kết quả. Nhờ người vận hành bật dịch vụ rồi thử lại.' },
  jobErrors: {
    LLM_QUOTA_EXCEEDED: { title: 'Model đã hết hạn mức', detail: 'Nhà cung cấp LLM báo hết hạn mức nên backend không đưa ra được quyết định. Hãy chọn model khác hoặc thử lại sau.' },
    LLM_PROVIDER_ERROR: { title: 'Nhà cung cấp LLM báo lỗi', detail: 'Backend không nhận được câu trả lời từ model nên không có quyết định. Có thể thử lại hoặc chọn model khác.' },
    LLM_INVALID_OUTPUT: { title: 'Model trả dữ liệu không hợp lệ', detail: 'Câu trả lời của model không đúng định dạng nên backend không dùng nó và không tự đoán nhãn.' },
    DEADLINE_EXCEEDED: { title: 'Phân tích quá thời hạn', detail: 'Job vượt thời hạn tối đa của backend nên không có quyết định.' },
    CANCELLED: { title: 'Phân tích đã bị hủy', detail: 'Job đã được hủy theo yêu cầu. Không có quyết định.' },
    INTERNAL: { title: 'Backend SmishX gặp lỗi nội bộ', detail: 'Không có quyết định cho lần phân tích này. Có thể thử lại.' },
  } as Record<string, ErrorText>,
  retry: (seconds: number) => seconds < 90 ? `Backend đề nghị thử lại sau khoảng ${seconds} giây.` : seconds < 5400 ? `Backend đề nghị thử lại sau khoảng ${Math.round(seconds / 60)} phút.` : `Backend đề nghị thử lại sau khoảng ${Math.round(seconds / 3600)} giờ.`,
  stepNames: {
    extract_urls_brands: 'Trích URL và thương hiệu từ tin nhắn', redirect_chain: 'Theo dõi chuỗi chuyển hướng', page_text: 'Đọc nội dung trang',
    page_summary: 'Tóm tắt trang', domain_info: 'Tra cứu thông tin tên miền (WHOIS)', screenshot_capture: 'Chụp ảnh trang', screenshot_description: 'Mô tả ảnh chụp',
    brand_search: 'Tìm tên miền chính thức của thương hiệu', final_decision: 'Đưa ra quyết định', user_explanation: 'Viết giải thích',
  } as Record<string, string>,
  errorCode: 'Mã lỗi:',
  rawData: 'Dữ liệu thô (JSON)',
  fields: { urls: 'URL', brands: 'Thương hiệu', hops: 'Chuỗi chuyển hướng', final_url: 'URL cuối', registrar: 'Nhà đăng ký', creation_date: 'Ngày tạo', expiration_date: 'Ngày hết hạn', age_days: 'Tuổi (ngày)', brand: 'Thương hiệu', top_domains: 'Tên miền hàng đầu' },
  progress: {
    aria: 'Đang chờ kết quả phân tích',
    submitting: 'Đang gửi yêu cầu tới backend SmishX…',
    queued: (position: number | null): ReactNode => <>Đang chờ trong hàng đợi{position !== null && <> · vị trí <strong>{position}</strong></>}.</>,
    running: (step: ReactNode): ReactNode => <>Đang chạy{step ? <> · bước: <strong>{step}</strong></> : '.'}</>,
    slow: (minutes: number) => `Đang chờ lâu hơn dự kiến (quá ${minutes} phút). Job có thể vẫn chạy; bạn có thể tiếp tục chờ hoặc hủy. Web không tự dừng hay thử lại.`,
    elapsed: (seconds: number) => `Đã chạy ${seconds} giây`,
    stepsTitle: 'Các bước', stepRunning: 'Đang chạy', stepUnreported: 'Chưa báo', stepsNote: 'Bước mờ là bước backend chưa báo; một số bước có thể không chạy với tin này.',
    note: 'Bạn có thể hủy bất cứ lúc nào; việc hủy chỉ là cố gắng hết sức phía backend.',
  },
  evidenceStatus: { available: 'Có dữ liệu', unavailable: 'Chưa có dữ liệu', error: 'Lỗi thu thập' },
  traceStatus: { completed: 'Hoàn tất', failed: 'Thất bại', skipped: 'Bỏ qua', timeout: 'Quá thời gian' },
  evidence: {
    fed: 'Đã đưa vào prompt quyết định', notFed: 'Không đưa vào prompt quyết định', noSummary: 'Không có nội dung tóm tắt',
    source: 'Nguồn:', urlDisplayOnly: 'URL (chỉ hiển thị, không bấm được):',
  },
  deviations: (count: number) => `Khác biệt so với paper (${count})`,
  jobError: {
    code: 'Mã lỗi backend:', model: 'model',
    noDecision: 'Không có quyết định: engine không đưa ra nhãn và web không tự suy ra.',
    warnings: 'Cảnh báo từ engine',
    evidenceTitle: (count: number) => `Xem bằng chứng đã thu được (${count})`,
    noEvidence: 'Chưa thu được bằng chứng nào trước khi lỗi.',
  },
  traceTitle: (count: number) => `Dấu vết thực thi (${count})`,
  provenance: {
    recorded: 'Recorded run', live: 'Live agent',
    replay: (model: string | null | undefined, when: string | null) => `Phát lại bản ghi${model ? ` · ${model}` : ''}${when ? ` · ghi ngày ${when}` : ''}`,
    run: (model: string | null | undefined, when: string | null) => `Chạy trực tiếp${model ? ` · ${model}` : ''}${when ? ` · ${when}` : ''}`,
    recordedNote: 'Đây là kết quả của một lần chạy thật trước đó, không phải phân tích mới.',
    notComparable: 'Không so sánh trực tiếp với kết quả trong paper.',
    provider: 'Nhà cung cấp model:',
  },
  availability: {
    recorded: 'Dịch vụ phân tích đang offline, chỉ phát lại được tin đã ghi và duyệt (khớp từng ký tự). Nhờ người vận hành bật dịch vụ rồi bấm “Kiểm tra lại kết nối”.',
    async: 'Backend SmishX chưa sẵn sàng: server web không kết nối được hoặc backend báo chưa sẵn sàng. Web không tự tạo kết quả. Người vận hành cần bật dịch vụ, sau đó bấm “Kiểm tra lại kết nối”.',
    smishx: 'Chưa thể phân tích: không có dịch vụ SmishX đang kết nối và không có bản ghi để phát lại. Người vận hành cần bật dịch vụ, sau đó bấm “Kiểm tra lại kết nối”.',
    other: 'Chưa thể phân tích: mô hình chưa được tích hợp vào backend. Bạn có thể đọc trang nghiên cứu trong lúc chờ.',
    unknown: 'Chưa xác định', offlineRecorded: 'Offline · chỉ phát lại bản ghi', readyLive: 'Sẵn sàng · Live agent', ready: 'Sẵn sàng', notReady: 'Chưa sẵn sàng',
    original: 'Thông báo gốc từ backend',
  },
  notes: {
    model: (model: string) => `Mô hình LLM: ${model}.`, noModel: 'Engine không cho biết mô hình LLM đã dùng.',
    notComparable: 'Mô hình hoặc công cụ khác thiết lập của paper.',
    brandSkipped: 'Đã bỏ qua bước tìm tên miền chính thức của thương hiệu (brand search).',
    title: 'Lưu ý từ engine', verbatim: (count: number) => `Nguyên văn từ engine (${count})`,
  },
  outcome: {
    caption: 'Phân loại từ engine', captionAgent: 'Kết luận từ engine', noVerdict: 'Chưa có kết luận',
    labelRaw: 'Nhãn gốc của engine:', partial: 'Kết quả một phần', noPrediction: 'Engine không cung cấp prediction cho lần phân tích này.',
    brand: 'Thương hiệu bị mạo danh:', urls: 'URL model trích từ tin nhắn',
    urlsNote: 'Chỉ hiển thị dạng chữ, không phải liên kết bấm được. Không mở nếu chưa chắc chắn.',
    explanationHeading: 'Giải thích',
    explanationMissing: 'Bước giải thích của engine không trả đoạn văn nào; web không thay bằng câu mặc định.',
    languageNote: 'Giải thích bằng tiếng Anh theo prompt gốc của paper.',
    briefReason: 'Lý do ngắn:', detailedReport: 'Xem báo cáo chi tiết', advice: 'Lời khuyên', adviceGeneric: 'Khuyến nghị từ engine',
    noExplanation: 'Engine không cung cấp giải thích',
    scores: 'Điểm số từ model', scoresNote: 'Điểm số model không mặc định là xác suất hoặc độ tin cậy đã hiệu chuẩn.',
    evidenceRich: (count: number) => `Xem bằng chứng (${count})`, evidencePlain: (count: number) => `Bằng chứng (${count})`,
    noEvidence: 'Không có bằng chứng trong phản hồi',
    investigate: 'Mở Investigation', details: 'Chi tiết phản hồi',
    engineVersion: 'Engine version', endpoint: 'Endpoint LLM', taxonomy: 'Taxonomy', analysisId: 'Analysis ID', latency: 'Thời gian xử lý', method: 'Phương pháp giải thích', steps: 'Bước thực thi được cung cấp',
  },
}

export type ScannerResultsCopy = typeof vi

const en: ScannerResultsCopy = {
  errors: {
    NETWORK_ERROR: { title: 'Connection lost while sending the message', detail: 'Check the backend connection, then retry yourself. Your text is kept here.' },
    TIMEOUT: { title: 'The request timed out', detail: 'No result was received. You can retry; the earlier request may still be running on the server.' },
    CANCELLED: { title: 'Stopped waiting for a response', detail: 'The browser cancelled the request. There is no confirmation that the job stopped on the server.' },
    INVALID_RESPONSE: { title: 'The response had an unexpected format', detail: 'The result cannot be shown reliably. Check the connection and try again.' },
    MODEL_NOT_READY: { title: 'Engine not ready', detail: 'The backend has no model or analysis service for this engine. Select “Kiểm tra lại kết nối” (Recheck connection); if nothing changes, an operator needs to start the service.' },
    ENGINE_NOT_FOUND: { title: 'Engine not found', detail: 'Check the engine list returned by the backend.' },
    INVALID_REQUEST: { title: 'The API did not accept this input', detail: 'Check the text and the character limit, then send it again.' },
    REQUEST_TOO_LARGE: { title: 'The request is too large', detail: 'Shorten the message before sending it again.' },
    RATE_LIMITED: { title: 'Engine is busy', detail: 'The analysis service is handling other requests or has reached its limit. Wait about a minute, then analyze again; nothing is retried automatically.' },
    UPSTREAM_TIMEOUT: { title: 'The engine took too long', detail: 'The analysis service did not answer in time, for example because a page in a link or the LLM was slow. There is no verdict. You can retry later; the earlier request may still be running.' },
    UPSTREAM_FAILURE: { title: 'The engine did not finish the analysis', detail: 'The service behind the engine reported an error or returned invalid data, so there is no verdict. Try again; if it keeps failing, tell the operator.' },
    INTERNAL_ERROR: { title: 'The request could not be processed', detail: 'The backend hit an error. Your message is kept so you can retry.' },
    NOT_FOUND: { title: 'Resource not found', detail: 'Check the backend connection.' },
    ARTIFACT_INVALID: { title: 'Artifact is not valid', detail: 'The artifact from the engine cannot be used. Check the status again.' },
    UPSTREAM_AUTH: { title: 'The SmishX backend rejected the credentials', detail: 'The web server is not accepted by the SmishX backend. This is an operator configuration problem, not caused by your message. Tell the operator.' },
    MODEL_UNAVAILABLE: { title: 'The selected model cannot be used', detail: 'The model is rate limited or unavailable (its quota may be used up). Choose another model or try again later.' },
    UNKNOWN_MODEL: { title: 'Unknown model', detail: 'The backend does not know the selected model. Select “Kiểm tra lại kết nối” (Recheck connection) to reload the model list.' },
    DAILY_LIMIT_REACHED: { title: 'Daily analysis limit reached', detail: 'The free SmishX service has used all of its runs for today. Come back later; nothing is retried automatically.' },
    QUEUE_FULL: { title: 'The SmishX queue is full', detail: 'Too many messages are waiting. Try again later; nothing is retried automatically.' },
  },
  expired: { title: 'The result has expired or is gone', detail: 'The SmishX backend keeps a result for 1 hour and returns it only to the session that created it. Run the analysis again; the web never creates a result itself.' },
  backendOffline: { title: 'The SmishX backend is not ready', detail: 'The web server cannot reach the SmishX backend, or the backend reports it is not ready. The web never creates a result itself. Select “Kiểm tra lại kết nối” (Recheck connection) after an operator starts the service.' },
  recordedMiss: { title: 'No recorded result for this message', detail: 'The analysis service is offline, so only reviewed recorded messages can be replayed, matched character for character. The web never creates a result itself. Ask an operator to start the service, then try again.' },
  jobErrors: {
    LLM_QUOTA_EXCEEDED: { title: 'Model quota exhausted', detail: 'The LLM provider reported that the quota is used up, so the backend could not reach a decision. Choose another model or try again later.' },
    LLM_PROVIDER_ERROR: { title: 'The LLM provider reported an error', detail: 'The backend received no answer from the model, so there is no decision. You can retry or choose another model.' },
    LLM_INVALID_OUTPUT: { title: 'The model returned invalid output', detail: 'The model’s answer was not in the expected format, so the backend did not use it and did not guess a label.' },
    DEADLINE_EXCEEDED: { title: 'The analysis ran out of time', detail: 'The job exceeded the backend’s maximum time, so there is no decision.' },
    CANCELLED: { title: 'The analysis was cancelled', detail: 'The job was cancelled on request. There is no decision.' },
    INTERNAL: { title: 'The SmishX backend hit an internal error', detail: 'There is no decision for this run. You can retry.' },
  },
  retry: (seconds: number) => seconds < 90 ? `The backend suggests retrying in about ${seconds} seconds.` : seconds < 5400 ? `The backend suggests retrying in about ${Math.round(seconds / 60)} minutes.` : `The backend suggests retrying in about ${Math.round(seconds / 3600)} hours.`,
  stepNames: {
    extract_urls_brands: 'Extract URLs and brands from the message', redirect_chain: 'Follow the redirect chain', page_text: 'Read the page text',
    page_summary: 'Summarize the page', domain_info: 'Look up domain info (WHOIS)', screenshot_capture: 'Capture a page screenshot', screenshot_description: 'Describe the screenshot',
    brand_search: 'Find the brand’s official domain', final_decision: 'Make the decision', user_explanation: 'Write the explanation',
  },
  errorCode: 'Error code:',
  rawData: 'Raw data (JSON)',
  fields: { urls: 'URLs', brands: 'Brands', hops: 'Redirect hops', final_url: 'Final URL', registrar: 'Registrar', creation_date: 'Created', expiration_date: 'Expires', age_days: 'Age (days)', brand: 'Brand', top_domains: 'Top domains' },
  progress: {
    aria: 'Waiting for the analysis result',
    submitting: 'Sending the request to the SmishX backend…',
    queued: (position: number | null): ReactNode => <>Waiting in the queue{position !== null && <> · position <strong>{position}</strong></>}.</>,
    running: (step: ReactNode): ReactNode => <>Running{step ? <> · step: <strong>{step}</strong></> : '.'}</>,
    slow: (minutes: number) => `Taking longer than expected (over ${minutes} minutes). The job may still be running; you can keep waiting or cancel. The web does not stop or retry it for you.`,
    elapsed: (seconds: number) => `Elapsed: ${seconds} s`,
    stepsTitle: 'Steps', stepRunning: 'Running', stepUnreported: 'Not reported', stepsNote: 'Dimmed steps have not been reported by the backend; some may not run for this message.',
    note: 'You can cancel at any time; cancelling is best effort on the backend.',
  },
  evidenceStatus: { available: 'Available', unavailable: 'Unavailable', error: 'Collection error' },
  traceStatus: { completed: 'Completed', failed: 'Failed', skipped: 'Skipped', timeout: 'Timed out' },
  evidence: {
    fed: 'Fed to the decision prompt', notFed: 'Not fed to the decision prompt', noSummary: 'No summary provided',
    source: 'Source:', urlDisplayOnly: 'URL (display only, not clickable):',
  },
  deviations: (count: number) => `Deviations from the paper (${count})`,
  jobError: {
    code: 'Backend error code:', model: 'model',
    noDecision: 'No decision: the engine produced no label and the web does not infer one.',
    warnings: 'Engine warnings',
    evidenceTitle: (count: number) => `Show evidence collected (${count})`,
    noEvidence: 'No evidence was collected before the error.',
  },
  traceTitle: (count: number) => `Execution trace (${count})`,
  provenance: {
    recorded: 'Recorded run', live: 'Live agent',
    replay: (model: string | null | undefined, when: string | null) => `Recorded replay${model ? ` · ${model}` : ''}${when ? ` · recorded ${when}` : ''}`,
    run: (model: string | null | undefined, when: string | null) => `Live run${model ? ` · ${model}` : ''}${when ? ` · ${when}` : ''}`,
    recordedNote: 'This is the result of an earlier real run, not a new analysis.',
    notComparable: 'Not comparable to the paper.',
    provider: 'Model provider:',
  },
  availability: {
    recorded: 'The analysis service is offline; only reviewed recorded messages can be replayed (exact character match). Ask an operator to start the service, then select “Kiểm tra lại kết nối” (Recheck connection).',
    async: 'The SmishX backend is not ready: the web server cannot reach it, or it reports it is not ready. The web never creates a result itself. An operator needs to start the service, then select “Kiểm tra lại kết nối” (Recheck connection).',
    smishx: 'Cannot analyze yet: no SmishX service is connected and there is no recording to replay. An operator needs to start the service, then select “Kiểm tra lại kết nối” (Recheck connection).',
    other: 'Cannot analyze yet: the model is not integrated into the backend.',
    unknown: 'Unknown', offlineRecorded: 'Offline · recorded replay only', readyLive: 'Ready · Live agent', ready: 'Ready', notReady: 'Not ready',
    original: 'Original backend message',
  },
  notes: {
    model: (model: string) => `LLM model: ${model}.`, noModel: 'The engine did not say which LLM model it used.',
    notComparable: 'The model or tools differ from the paper’s setup.',
    brandSkipped: 'The step that finds the brand’s official domain (brand search) was skipped.',
    title: 'Engine notes', verbatim: (count: number) => `Verbatim from the engine (${count})`,
  },
  outcome: {
    caption: 'Classification from the engine', captionAgent: 'Result of the check', noVerdict: 'No result',
    labelRaw: 'Original engine label:', partial: 'Partial result', noPrediction: 'No result was given this time.',
    brand: 'Brand impersonated:', urls: 'URLs the model extracted from the message',
    urlsNote: 'Shown as text only, not clickable links. Do not open them unless you are sure.',
    explanationHeading: 'Explanation',
    explanationMissing: 'No explanation text was returned. We do not make one up.',
    languageNote: 'The explanation is in English, following the paper’s original prompt.',
    briefReason: 'Brief reason:', detailedReport: 'Show detailed report', advice: 'Advice', adviceGeneric: 'Advice',
    noExplanation: 'No explanation was given',
    scores: 'Model scores', scoresNote: 'Model scores are not assumed to be probabilities or calibrated confidence.',
    evidenceRich: (count: number) => `Show evidence (${count})`, evidencePlain: (count: number) => `Evidence (${count})`,
    noEvidence: 'No evidence in the response',
    investigate: 'Open Investigation', details: 'Response details',
    engineVersion: 'Engine version', endpoint: 'LLM endpoint', taxonomy: 'Taxonomy', analysisId: 'Analysis ID', latency: 'Processing time', method: 'Explanation method', steps: 'Execution steps provided',
  },
}

export const resultsCopy: Record<Lang, ScannerResultsCopy> = { vi, en }

// Plain wording for the SmishX result, which is always English. Technical wording stays in `en` above.
export const plainCopy = {
  more: 'More details', found: 'What we found in the message', checked: 'How we checked it', technical: 'Technical details (for researchers)',
  links: 'Links:', noLinks: 'Links: none found in this message', names: 'Companies or brands mentioned:',
  steps: {
    extract_urls_brands: 'Looked for links and company names in the message', redirect_chain: 'Checked where the link really goes', page_text: 'Read the words on the web page',
    page_summary: 'Made a short summary of the web page', domain_info: 'Checked who registered the web address and when', screenshot_capture: 'Took a picture of the web page',
    screenshot_description: 'Looked at the picture of the web page', brand_search: 'Looked for the company’s own website', final_decision: 'Decided whether it looks like a scam', user_explanation: 'Wrote the explanation',
  } as Record<string, string>,
}

// One wording for an engine's readiness, shared by the Scanner panel and the footer.
export function engineStateLabel(engine: EngineInfo | undefined, id: string, lang: Lang): string {
  const t = resultsCopy[lang].availability
  if (!engine) return t.unknown
  if (engine.mode === 'recorded') return t.offlineRecorded
  if (!engine.ready) return t.notReady
  return engine.mode === 'live' && id === 'smishx-agent' ? t.readyLive : t.ready
}

// Labels the SmishX engine returns stay as-is in data; only the display name is friendly.
const smishxLabelNames: Record<string, string> = { legitimate: 'Legitimate', phishing_or_spam: 'Phishing or spam' }
export const smishxLabelName = (label: string) => Object.hasOwn(smishxLabelNames, label) ? smishxLabelNames[label] : label

const viScanner = {
  title: 'Scanner SMS', subtitle: 'Đọc kỹ nội dung trước khi làm theo.',
  analyze: 'Phân tích SMS', analyzing: 'Đang phân tích',
  cancelAnalysis: 'Hủy phân tích', stopWaiting: 'Ngừng chờ',
  smsLabel: 'Tin nhắn SMS', clear: 'Xóa nội dung',
  hint: 'Dán tin nhắn cần kiểm tra. Không gửi OTP, mật khẩu, thông tin cá nhân hoặc chi tiết tài chính nhạy cảm.',
  placeholder: 'Nhập hoặc dán nội dung SMS tại đây…',
  sampleNote: 'Nội dung mẫu hư cấu', sentOnAnalyze: 'Nội dung chỉ được gửi khi bạn phân tích',
  characters: (count: string, max: string) => `${count} / ${max} ký tự Unicode`,
  samplesLegend: 'Thử với tin nhắn hư cấu',
  sampleNames: ['Lời nhắn', 'Ưu đãi', 'Yêu cầu xác minh'],
  samplesFootnote: 'Các mẫu chỉ để thử thao tác, chưa có nhãn hay kết luận từ model. Tên miền .example không phải liên kết.',
  compareModel: (model: string | undefined): ReactNode => <>Trong Compare, SmishX dùng model mặc định{model ? <>: <bdi>{model}</bdi></> : ''}. Kết quả từng engine hiện ngay khi engine đó xong; hai taxonomy không được gộp.</>,
  liveNotice: 'Live agent gửi nội dung SMS tới dịch vụ phân tích SmishX và các bên thứ ba mà dịch vụ dùng (hiện là Jina Reader và một API LLM). Dịch vụ này tải các URL trong tin trong sandbox cô lập. Chỉ dùng tin hư cấu hoặc tin không nhạy cảm.',
  recordedNotice: 'Dịch vụ phân tích đang offline. SmishX chỉ phát lại tin đã ghi, khớp chính xác từng ký tự; tin khác sẽ báo không có kết quả recorded.',
  submitHint: {
    checking: 'Đợi kiểm tra kết nối để biết engine có thể sử dụng.', disconnected: 'Kiểm tra lại kết nối backend để tiếp tục.', notReady: 'Chưa thể phân tích: engine được chọn chưa sẵn sàng.',
    partial: 'Có thể phân tích bằng engine sẵn sàng. Engine còn lại sẽ có trạng thái riêng.', normal: 'Chỉ gửi một yêu cầu khi bạn chủ động phân tích.',
  },
  resultsHeading: 'Kết quả phân tích', twoEngines: 'Hai engine độc lập',
  summary: { partial: 'Đã nhận kết quả một phần', errorCompare: 'Chưa có kết luận từ hai engine', error: 'Engine chưa đưa ra kết luận', ok: 'Đã nhận phản hồi từ engine' },
  waitingEngine: 'Đang chờ phản hồi.',
  pendingTitle: 'Đang chờ phản hồi', pendingBody: 'Engine đang xử lý yêu cầu. Kết luận sẽ xuất hiện khi backend trả kết quả.', pendingStop: 'Bạn có thể ngừng chờ. Trình duyệt không xác nhận việc dừng tác vụ trên máy chủ.',
  idleTitle: 'Chưa có kết luận',
  idle: { disconnected: 'Chưa kết nối được backend. Nội dung bạn nhập vẫn được giữ tại đây.', canRun: 'Nhập một tin nhắn và chọn Phân tích SMS để nhận phản hồi từ engine.', cannot: 'Bạn có thể nhập và thử các mẫu tin nhắn. Phân tích sẽ khả dụng khi engine sẵn sàng.' },
  researchLink: 'Tìm hiểu nghiên cứu trong lúc chờ',
  footnote: { compare: 'Giữ nguyên taxonomy từng engine. Không gộp điểm số hoặc suy ra engine tốt hơn từ một tin nhắn.', single: 'Kết quả AI có giới hạn. Hãy xác minh yêu cầu đáng ngờ qua kênh chính thức.' },
  boundary: { live: 'Trình duyệt của bạn không mở URL trong SMS; ở chế độ Live agent, dịch vụ phân tích SmishX tải URL trong sandbox cô lập.', plain: 'Không tự mở URL trong SMS.', tail: 'Không lưu nội dung trên trình duyệt. Khi engine chưa sẵn sàng, không có suy luận được thực hiện.' },
  validation: {
    blank: 'Hãy nhập nội dung SMS, không chỉ khoảng trắng.', unicode: 'Nội dung chứa ký tự Unicode không hợp lệ. Hãy kiểm tra và nhập lại.',
    tooLong: (max: string) => `Tin nhắn vượt giới hạn ${max} ký tự Unicode. Hãy rút ngắn nội dung.`,
  },
  mode: { checking: 'Đang kiểm tra engine…', disconnected: 'Cần kết nối lại backend', notReady: 'Engine chưa sẵn sàng để phân tích', partial: 'Một engine sẵn sàng; kết quả được trả riêng', ready: 'Sẵn sàng phân tích', deepDescription: 'Đọc kết luận và bằng chứng từ SmishX Agent' },
  announce: {
    partial: 'Đã nhận kết quả một phần. Đọc riêng kết quả của từng engine.', errorCompare: 'Cả hai engine chưa hoàn tất phân tích.', error: 'Engine chưa đưa ra kết luận.', ok: 'Đã nhận kết quả phân tích.',
    cancelled: 'Đã ngừng chờ phản hồi. Chưa xác nhận tác vụ trên máy chủ đã dừng.', failed: 'Yêu cầu phân tích chưa hoàn tất. Xem thông báo trong vùng kết quả.',
  },
}

export type ScannerCopy = typeof viScanner

const enScanner: ScannerCopy = {
  title: 'Scanner SMS', subtitle: 'Read the message carefully before acting on it.',
  analyze: 'Analyze SMS', analyzing: 'Analyzing',
  cancelAnalysis: 'Cancel analysis', stopWaiting: 'Stop waiting',
  smsLabel: 'SMS message', clear: 'Clear text',
  hint: 'Paste the message you want to check. Do not send OTPs, passwords, personal data or sensitive financial details.',
  placeholder: 'Type or paste the SMS text here…',
  sampleNote: 'Fictional sample text', sentOnAnalyze: 'The text is sent only when you analyze',
  characters: (count: string, max: string) => `${count} / ${max} Unicode characters`,
  samplesLegend: 'Try a fictional message',
  sampleNames: ['Note', 'Offer', 'Verification request'],
  samplesFootnote: 'Samples only demonstrate the controls; they carry no label or verdict from a model. Domains ending in .example or .test are not real sites.',
  compareModel: (model: string | undefined): ReactNode => <>In Compare, SmishX uses its default model{model ? <>: <bdi>{model}</bdi></> : ''}. Each engine’s result appears as soon as that engine finishes; the two taxonomies are never merged.</>,
  liveNotice: 'The Live agent sends the SMS text to the SmishX analysis service and to the third parties it uses (currently Jina Reader and an LLM API). The service loads the URLs in the message inside an isolated sandbox. Use fictional or non-sensitive messages only.',
  recordedNotice: 'The analysis service is offline. SmishX only replays recorded messages, matched character for character; any other message reports that there is no recorded result.',
  submitHint: {
    checking: 'Wait for the connection check to see which engine can be used.', disconnected: 'Recheck the backend connection to continue.', notReady: 'Cannot analyze yet: the selected engine is not ready.',
    partial: 'You can analyze with the ready engine. The other engine will show its own status.', normal: 'A request is sent only when you choose to analyze.',
  },
  resultsHeading: 'Analysis result', twoEngines: 'Two independent engines',
  summary: { partial: 'Partial result received', errorCompare: 'No verdict from either engine', error: 'The engine gave no verdict', ok: 'Response received from the engine' },
  waitingEngine: 'Waiting for a response.',
  pendingTitle: 'Waiting for a response', pendingBody: 'The engine is processing the request. The verdict appears when the backend returns a result.', pendingStop: 'You can stop waiting. The browser cannot confirm that the job stopped on the server.',
  idleTitle: 'No verdict yet',
  idle: { disconnected: 'Cannot reach the backend. The text you entered is kept here.', canRun: 'Enter a message and select Analyze SMS to get the engine’s response.', cannot: 'You can type and try the sample messages. Analysis becomes available when the engine is ready.' },
  researchLink: 'Read the research while you wait',
  footnote: { compare: 'Each engine keeps its own taxonomy. Scores are not merged, and no engine is judged better from a single message.', single: 'AI results have limits. Verify suspicious requests through official channels.' },
  boundary: { live: 'Your browser does not open URLs in the SMS; in Live agent mode, the SmishX analysis service loads URLs inside an isolated sandbox.', plain: 'URLs in the SMS are never opened automatically.', tail: 'Nothing is stored in the browser. When the engine is not ready, no inference is performed.' },
  validation: {
    blank: 'Enter the SMS text, not only whitespace.', unicode: 'The text contains invalid Unicode characters. Check it and enter it again.',
    tooLong: (max: string) => `The message exceeds the limit of ${max} Unicode characters. Shorten it.`,
  },
  mode: { checking: 'Checking the engine…', disconnected: 'Reconnect to the backend first', notReady: 'The engine is not ready to analyze', partial: 'One engine is ready; results are returned separately', ready: 'Ready to analyze', deepDescription: 'Read the verdict and evidence from the SmishX Agent' },
  announce: {
    partial: 'Partial result received. Read each engine’s result separately.', errorCompare: 'Neither engine finished the analysis.', error: 'The engine gave no verdict.', ok: 'Analysis result received.',
    cancelled: 'Stopped waiting. The job is not confirmed to have stopped on the server.', failed: 'The analysis request did not finish. See the message in the results area.',
  },
}

export const scannerCopy: Record<Lang, ScannerCopy> = { vi: viScanner, en: enScanner }

const viModel = {
  status: { available: 'Khả dụng', rate_limited: 'Tạm hết hạn mức', unavailable: 'Không khả dụng' },
  reason: 'Lý do:',
  quota: 'Hạn mức ước tính (backend tự đếm, nhà cung cấp có thể chặn sớm hơn):',
  remaining: (n: string) => ` còn khoảng ${n}`, perDay: (n: string) => ` / ${n} lượt mỗi ngày`, resets: (when: string) => `, đặt lại ${when}`,
  measuredOn: 'Đo trên', datasetFallback: 'bộ dữ liệu của nhóm', positive: (name: string) => `, lớp dương ${name}`,
  sameSetupFalse: 'Số đo này lấy từ một cách chạy khác với cách web đang gọi model nên có thể không còn đúng.', sameSetupTrue: 'Cùng cách chạy với model đang phục vụ.', measuredWith: 'Cách đo:',
  meter: 'Hạn mức còn lại ước tính',
  legend: 'Model LLM cho SmishX', hint: 'Mỗi lần phân tích dùng đúng một model. Nội dung SMS và ảnh chụp trang được gửi tới nhà cung cấp model bạn chọn.',
  recommended: 'Khuyên dùng', online: 'Lựa chọn trực tuyến khác', textOnly: 'Chỉ đọc chữ, không đọc được ảnh', home: 'Chạy trên máy tính ở nhà', notNow: ', hiện chưa dùng được', details: 'Chi tiết model', local: 'chạy local', api: 'qua API', vision: ' · đọc được ảnh', noVision: ' · không đọc ảnh', selected: 'Đã chọn:',
  limits: (left: string, total: string) => `Còn khoảng ${left} / ${total} lượt phân tích hôm nay trên toàn dịch vụ.`,
}
export type ModelCopy = typeof viModel
const enModel: ModelCopy = {
  status: { available: 'Available', rate_limited: 'Rate limited', unavailable: 'Unavailable' },
  reason: 'Reason:',
  quota: 'Estimated quota (counted by the backend; the provider may block earlier):',
  remaining: (n: string) => ` about ${n} left`, perDay: (n: string) => ` / ${n} runs per day`, resets: (when: string) => `, resets ${when}`,
  measuredOn: 'Measured on', datasetFallback: 'the team’s dataset', positive: (name: string) => `, positive class ${name}`,
  sameSetupFalse: 'This figure was measured with a different setup than the one the web calls, so it may no longer hold.', sameSetupTrue: 'Same setup as the model being served.', measuredWith: 'Measured with:',
  meter: 'Estimated quota left',
  legend: 'LLM model for SmishX', hint: 'Each analysis uses exactly one model. The SMS text and page screenshots are sent to the provider of the model you choose.',
  recommended: 'Recommended', online: 'Online alternative', textOnly: 'Text only, cannot read pictures', home: 'Runs on a home computer', notNow: ', not available now', details: 'Model details', local: 'runs locally', api: 'via API', vision: ' · can read images', noVision: ' · cannot read images', selected: 'Selected:',
  limits: (left: string, total: string) => `About ${left} / ${total} analyses left today across the whole service.`,
}
export const modelCopy: Record<Lang, ModelCopy> = { vi: viModel, en: enModel }

export const howCopy = {
  vi: {
    title: 'Cách hoạt động',
    steps: [
      <><strong>Bạn nhập tin.</strong> Web gửi nội dung tới backend khi bạn bấm “Phân tích SMS”.</>,
      <><strong>Dịch vụ SmishX phân tích.</strong> Trích URL và thương hiệu, theo chuỗi chuyển hướng, tra WHOIS, đọc nội dung trang, chụp ảnh trang, rồi LLM đưa ra phán quyết và lời giải thích. Bước nào chạy còn tùy tin nhắn và cấu hình.</>,
      <><strong>Web hiển thị từng bước.</strong> Mở Investigation từ kết quả để xem trạng thái, thời gian và bằng chứng mà dịch vụ trả về.</>,
    ],
    current: <><strong>Hiện tại:</strong> dịch vụ đang offline, nên kết quả là bản ghi của một lần chạy trước; không có phân tích mới.</>,
    noBrowse: 'Web không tự truy cập liên kết, tìm kiếm hay gọi LLM; các việc đó thuộc dịch vụ phân tích.',
    credit: 'Pipeline phân tích kế thừa từ paper SmishX (Wang và cộng sự, SOUPS 2025), có điều chỉnh ghi trong “Lưu ý từ engine”. Giao diện giải thích và Investigation do nhóm xây dựng.',
  },
  en: {
    title: 'How it works',
    steps: [
      <><strong>You enter a message.</strong> The web sends the text to the backend when you select “Analyze SMS”.</>,
      <><strong>The SmishX service analyzes it.</strong> It extracts URLs and brands, follows redirect chains, looks up WHOIS, reads page text, captures a page screenshot, then an LLM gives a verdict and an explanation. Which steps run depends on the message and the configuration.</>,
      <><strong>The web shows each step.</strong> Open Investigation from the result to see the status, timing and evidence the service returned.</>,
    ],
    current: <><strong>Right now:</strong> the service is offline, so the result is a recording of an earlier run; there is no new analysis.</>,
    noBrowse: 'The web does not open links, search or call an LLM itself; those jobs belong to the analysis service.',
    credit: 'The analysis pipeline is inherited from the SmishX paper (Wang et al., SOUPS 2025), with the deviations listed under “Engine notes”. The explanation UI and Investigation were built by the team.',
  },
}

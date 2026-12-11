import type { Lang } from '../../lib/lang'

// Page chrome for the two research pages. Artifact content from the backend is shown as received.
const vi = {
  resource: { loading: 'Đang đọc dữ liệu nghiên cứu…', invalidTitle: 'Artifact chưa hợp lệ', offlineTitle: 'Chưa kết nối được dữ liệu nghiên cứu',
    invalidBody: 'Dữ liệu chưa qua kiểm tra định dạng hoặc nguồn tham chiếu. Các kết quả chưa được hiển thị.', offlineBody: 'Kiểm tra kết nối backend rồi thử lại. Chưa có kết quả nào được thay bằng dữ liệu minh họa.', retry: 'Thử lại' },
  sources: 'Nguồn:',
  notProvided: 'Chưa cung cấp',
  averaging: { macro: 'macro', micro: 'micro', weighted: 'weighted', per_class: 'theo lớp', not_applicable: '' },
  unit: { fraction: 'tỷ lệ 0–1', percent: '%', count: 'số lượng', ms: 'ms' },
  eval: {
    dataset: 'Dataset', split: 'Split', samples: 'Mẫu đánh giá', web: 'Bằng chứng web', metricsSummary: 'Định nghĩa metrics và đơn vị',
    resultTitle: (title: string) => `Kết quả: ${title}`, metric: 'Chỉ số', modelVersion: 'Model / version', chartMetric: 'Metric cho biểu đồ',
    compareTitle: (name: string) => `So sánh trong cùng protocol: ${name}`, countUnit: 'số lượng',
    confusion: 'Confusion matrix —', confusionNote: 'Hàng là lớp thực tế; cột là lớp dự đoán. Đơn vị: số lượng. Thứ tự nhãn giữ nguyên artifact.',
    confusionTitle: (name: string) => `Confusion matrix: ${name}`, confusionTable: (name: string) => `Confusion matrix: ${name} — thực tế × dự đoán`, actualPredicted: 'Thực tế / Dự đoán',
  },
  errors: { heading: 'Phân tích lỗi', title: (model: string, evaluation: string) => `Phân tích lỗi: ${model} — ${evaluation}`, category: 'Nhóm lỗi', count: 'Số trường hợp', description: 'Mô tả', noCount: 'Chưa có số lượng' },
  chart: {
    show: 'Hiển thị biểu đồ', hide: 'Ẩn biểu đồ', loading: 'Đang tải biểu đồ… Bảng dữ liệu vẫn đọc được.', failed: 'Chưa tải được biểu đồ. Bảng dữ liệu vẫn có đầy đủ bên dưới.',
    matrixNote: 'Hàng: thực tế. Cột: dự đoán. Đơn vị: số lượng.', axisNote: (unit: string) => `Trục số bắt đầu từ 0. Đơn vị: ${unit}.`, fullLabels: 'Nhãn đầy đủ có trong bảng.', predicted: 'Dự đoán', actual: 'Thực tế',
  },
  page: {
    pairLabel: 'Hai nghiên cứu độc lập', contentsLabel: 'Mục lục nghiên cứu', contentsTitle: 'Trong nghiên cứu này', scope: 'Phạm vi', data: 'Dữ liệu & phương pháp', evaluation: 'Đánh giá', reproduction: 'Giới hạn & tái lập', sources: 'Nguồn & phiên bản',
    pendingTitle: 'Chờ artifacts nghiên cứu được duyệt', pendingBody: 'Chưa có bản công bố kèm nguồn, version và protocol cho nghiên cứu này. Các kết quả paper và kết quả nhóm sẽ được trình bày riêng khi có dữ liệu hợp lệ.',
    provenance: (version: string, schema: string) => `Artifact ${version} / schema ${schema}`,
    scopeHeading: 'Phạm vi nghiên cứu', noData: 'Chưa có dataset metadata, EDA hoặc pipeline được duyệt để công bố. Không coi dữ liệu cũ hay nhãn đề xuất là ground truth.',
    datasetVersion: 'Dataset ID / version', availability: 'Khả dụng dữ liệu', availabilityValues: { available: 'Có dữ liệu theo artifact', restricted: 'Giới hạn truy cập', pending: 'Chưa có dữ liệu' }, size: 'Kích thước', annotation: 'Annotation', quality: 'Chất lượng', duplicates: 'Trùng lặp',
    samplesUnit: (n: string) => `${n} mẫu. Đơn vị: số lượng.`, label: 'Nhãn', range: 'Khoảng / đặc trưng', countHeader: 'Số lượng',
    modelVersion: 'Model ID / version', nativeLabels: 'Native labels',
    evalNote: 'Chỉ đối chiếu model trong cùng dataset, split và protocol được artifact khai báo. Không có so sánh định lượng giữa hai engine.',
    paperResults: 'Kết quả của paper', groupResults: 'Kết quả của nhóm', noPaper: 'Chưa có kết quả paper kèm nguồn có thể kiểm tra.', noGroup: 'Chưa có kết quả thực nghiệm nhóm được bàn giao.',
    reproductionPending: 'Chờ cấu hình, dependencies, preprocessing, split/seed, lệnh tái lập và giới hạn do nhóm xác nhận. Chưa có cơ sở xác nhận đóng góp hoặc đáp ứng yêu cầu học thuật.',
    artifactSchema: 'Artifact / schema', protocolScope: 'Phạm vi protocol', reviewed: 'Rà soát công bố do bên bàn giao khai báo',
    reviewNote: 'Khả dụng và thông tin rà soát công bố không xác nhận tính đúng đắn khoa học, verification độc lập hay academic approval.', newTab: ' (mở tab mới)',
    noSources: 'Chưa có tài liệu nguồn được bàn giao cho bản công bố này. Không đưa số liệu từ trí nhớ hoặc Discovery lên thay cho paper gốc.',
    viguardScope1: 'Ứng dụng hướng tới phân loại SMS tiếng Việt để hỗ trợ người đọc nhận diện tin nhắn cần kiểm tra.',
    viguardScope2: 'Taxonomy dự kiến của sản phẩm:', viguardScope2Labels: 'Safe, Advertisement, Scam', viguardScope2Tail: 'Đây chưa phải xác nhận ground truth hoặc mapping của artifact huấn luyện.',
  },
}
export type ResearchCopy = typeof vi

const en: ResearchCopy = {
  resource: { loading: 'Reading research data…', invalidTitle: 'Artifact is not valid', offlineTitle: 'Could not reach the research data',
    invalidBody: 'The data has not passed the format or source-reference checks. The results are not shown.', offlineBody: 'Check the backend connection and try again. No result has been replaced with illustrative data.', retry: 'Try again' },
  sources: 'Sources:',
  notProvided: 'Not provided',
  averaging: { macro: 'macro', micro: 'micro', weighted: 'weighted', per_class: 'per class', not_applicable: '' },
  unit: { fraction: 'fraction 0–1', percent: '%', count: 'count', ms: 'ms' },
  eval: {
    dataset: 'Dataset', split: 'Split', samples: 'Evaluation samples', web: 'Web evidence', metricsSummary: 'Metric definitions and units',
    resultTitle: (title: string) => `Results: ${title}`, metric: 'Metric', modelVersion: 'Model / version', chartMetric: 'Metric for the chart',
    compareTitle: (name: string) => `Comparison within the same protocol: ${name}`, countUnit: 'count',
    confusion: 'Confusion matrix —', confusionNote: 'Rows are the actual class; columns are the predicted class. Unit: count. Label order follows the artifact.',
    confusionTitle: (name: string) => `Confusion matrix: ${name}`, confusionTable: (name: string) => `Confusion matrix: ${name} — actual × predicted`, actualPredicted: 'Actual / Predicted',
  },
  errors: { heading: 'Error analysis', title: (model: string, evaluation: string) => `Error analysis: ${model} — ${evaluation}`, category: 'Error group', count: 'Cases', description: 'Description', noCount: 'No count available' },
  chart: {
    show: 'Show chart', hide: 'Hide chart', loading: 'Loading the chart… The data table is still readable.', failed: 'The chart could not be loaded. The full data table is below.',
    matrixNote: 'Rows: actual. Columns: predicted. Unit: count.', axisNote: (unit: string) => `The value axis starts at 0. Unit: ${unit}.`, fullLabels: 'Full labels are in the table.', predicted: 'Predicted', actual: 'Actual',
  },
  page: {
    pairLabel: 'Two independent studies', contentsLabel: 'Research contents', contentsTitle: 'In this study', scope: 'Scope', data: 'Data & methods', evaluation: 'Evaluation', reproduction: 'Limits & reproducibility', sources: 'Sources & versions',
    pendingTitle: 'Waiting for reviewed research artifacts', pendingBody: 'There is no release with sources, version and protocol for this study yet. Paper results and group results will be shown separately once valid data exists.',
    provenance: (version: string, schema: string) => `Artifact ${version} / schema ${schema}`,
    scopeHeading: 'Research scope', noData: 'There is no reviewed dataset metadata, EDA or pipeline to publish yet. Old data and proposed labels are not treated as ground truth.',
    datasetVersion: 'Dataset ID / version', availability: 'Data availability', availabilityValues: { available: 'Data available per artifact', restricted: 'Restricted access', pending: 'No data yet' }, size: 'Size', annotation: 'Annotation', quality: 'Quality', duplicates: 'Duplicates',
    samplesUnit: (n: string) => `${n} samples. Unit: count.`, label: 'Label', range: 'Range / feature', countHeader: 'Count',
    modelVersion: 'Model ID / version', nativeLabels: 'Native labels',
    evalNote: 'Models are compared only within the same dataset, split and protocol declared by the artifact. There is no quantitative comparison between the two engines.',
    paperResults: 'Paper results', groupResults: 'Group results', noPaper: 'No paper results with checkable sources yet.', noGroup: 'No group experiment results have been handed over.',
    reproductionPending: 'Waiting for the configuration, dependencies, preprocessing, split/seed, reproduction commands and limits confirmed by the team. There is no basis yet to confirm the contribution or that academic requirements are met.',
    artifactSchema: 'Artifact / schema', protocolScope: 'Protocol scope', reviewed: 'Release review declared by the hand-over owner',
    reviewNote: 'Availability and release-review information do not confirm scientific correctness, independent verification or academic approval.', newTab: ' (opens in a new tab)',
    noSources: 'No source documents have been handed over for this release. Figures from memory or from Discovery are not put in place of the original paper.',
    viguardScope1: '', viguardScope2: '', viguardScope2Labels: '', viguardScope2Tail: '',
  },
}

export const researchCopy: Record<Lang, ResearchCopy> = { vi, en }

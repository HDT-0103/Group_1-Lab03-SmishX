import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Container } from '../../components/ui/Primitives'
import { api, ApiError } from '../../lib/api/client'
import type { components } from '../../lib/api/schema'
import { averagingName, decodeReport, formatNumber, originName, projects, safeSource, unitName } from './model'
import type { Artifact, ProjectId } from './model'
import { ChartPanel } from './ChartPanel'
import './research.css'

type Resource = { status: 'loading' } | { status: 'error'; invalid: boolean } | { status: 'ready'; artifact: Artifact | null }
function useResearch(project: ProjectId | null) {
  const [state, setState] = useState<Resource>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      if (project) return decodeReport(await api.researchReport(project, { signal: controller.signal }), project)
      const response = await api.researchProjects({ signal: controller.signal })
      if (!Array.isArray(response.projects) || response.projects.length !== 2 || !Object.entries(projects).every(([id, p]) => response.projects.some(item => item.project_id === id && item.engine_id === p.engine))) throw new Error('INVALID_RESPONSE')
      return null
    }
    void load().then(artifact => { if (!controller.signal.aborted) setState({ status: 'ready', artifact }) })
      .catch(error => { if (!controller.signal.aborted) setState({ status: 'error', invalid: !(error instanceof ApiError) || ['ARTIFACT_INVALID', 'INVALID_RESPONSE'].includes(error.code) }) })
    return () => controller.abort()
  }, [project, attempt])
  return { state, retry: () => { setState({ status: 'loading' }); setAttempt(value => value + 1) } }
}
function ResourceNotice({ state, retry }: ReturnType<typeof useResearch>) {
  if (state.status === 'ready') return null
  return <div className="research-resource" role="status">{state.status === 'loading' ? <p>Đang đọc dữ liệu nghiên cứu…</p> : <><h2>{state.invalid ? 'Artifact chưa hợp lệ' : 'Chưa kết nối được dữ liệu nghiên cứu'}</h2><p>{state.invalid ? 'Dữ liệu chưa qua kiểm tra định dạng hoặc nguồn tham chiếu. Các kết quả chưa được hiển thị.' : 'Kiểm tra kết nối backend rồi thử lại. Chưa có kết quả nào được thay bằng dữ liệu minh họa.'}</p><button type="button" className="button secondary" onClick={retry}>Thử lại</button></>}</div>
}
function Table({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return <div className="research-table-wrap" role="region" aria-labelledby={id} tabIndex={0}><table><caption id={id}>{title}</caption>{children}</table></div>
}
function Sources({ ids }: { ids: string[] }) {
  return <p className="research-source-refs">Nguồn: {ids.map((id, index) => <span key={index}>{index > 0 && ', '}<a href={`#source-${id}`}>{id}</a></span>)}</p>
}
function Note({ note }: { note: components['schemas']['ResearchSection'] }) {
  return <article className="rc-note"><p className="research-origin">{originName[note.origin]}</p><h3>{note.title}</h3>{note.paragraphs.map((text, i) => <p key={i}>{text}</p>)}{(note.configuration?.length ?? 0) > 0 && <dl className="research-definition">{note.configuration!.map((item, i) => <div key={i}><dt>{item.name}</dt><dd>{item.value}</dd></div>)}</dl>}<Sources ids={note.source_ids} /></article>
}
function Evaluation({ evaluation: e, artifact: a }: { evaluation: components['schemas']['ResearchEvaluation']; artifact: Artifact }) {
  const [metricId, setMetricId] = useState(e.metrics[0].id)
  const metric = e.metrics.find(m => m.id === metricId)!
  const dataset = a.datasets.find(d => d.id === e.dataset_id)!
  const rows = e.results.flatMap(row => {
    const score = row.scores.find(s => s.metric_id === metricId)
    const model = a.models.find(m => m.id === row.model_id)!
    return score ? [{ label: `${model.name} (${model.version})`, value: score.value }] : []
  })
  const context = (m: (typeof e.metrics)[number]) => [averagingName[m.averaging], m.class_label].filter(Boolean).join(' / ')
  const heading = (m: (typeof e.metrics)[number]) => <>{m.name}<small>{[context(m), unitName[m.unit]].filter(Boolean).join(' · ')}</small></>
  const modelHeading = (id: string) => { const model = a.models.find(m => m.id === id)!; return <>{model.name}<small>{model.version}</small></> }
  const cell = (row: (typeof e.results)[number], id: string) => { const score = row.scores.find(s => s.metric_id === id); return score ? formatNumber(score.value) : 'Chưa cung cấp' }
  // Many metrics read better as rows, with one column per model.
  const transposed = e.metrics.length > 6
  return <article className="research-evaluation" data-testid={`evaluation-${e.id}`}><h4>{e.title}</h4><p>{e.protocol}</p>
    <dl className="research-definition"><div><dt>Dataset</dt><dd>{dataset.name} / {dataset.version}</dd></div><div><dt>Split</dt><dd>{e.split}</dd></div><div><dt>Mẫu đánh giá</dt><dd>{formatNumber(e.sample_size)}</dd></div>{e.evidence && <div><dt>Bằng chứng web</dt><dd>{e.evidence}</dd></div>}</dl>
    <details className="research-details"><summary>Định nghĩa metrics và đơn vị</summary>{e.metrics.map(m => <p key={m.id}><strong>{m.name}</strong> — {m.definition} ({[unitName[m.unit], context(m)].filter(Boolean).join('; ')})</p>)}</details>
    <Table title={`Kết quả: ${e.title}`}>{transposed
      ? <><thead><tr><th scope="col">Chỉ số</th>{e.results.map(row => <th scope="col" key={row.model_id}>{modelHeading(row.model_id)}</th>)}</tr></thead><tbody>{e.metrics.map(m => <tr key={m.id}><th scope="row">{heading(m)}</th>{e.results.map(row => <td key={row.model_id}>{cell(row, m.id)}</td>)}</tr>)}</tbody></>
      : <><thead><tr><th scope="col">Model / version</th>{e.metrics.map(m => <th scope="col" key={m.id}>{heading(m)}</th>)}</tr></thead><tbody>{e.results.map(row => <tr key={row.model_id}><th scope="row">{modelHeading(row.model_id)}</th>{e.metrics.map(m => <td key={m.id}>{cell(row, m.id)}</td>)}</tr>)}</tbody></>}</Table>
    {e.results.length > 1 && <div className="research-comparison"><label>Metric cho biểu đồ<select value={metricId} onChange={event => setMetricId(event.target.value)}>{e.metrics.map(m => <option key={m.id} value={m.id}>{[m.name, context(m)].filter(Boolean).join(' / ')}</option>)}</select></label>{rows.length > 0 && <ChartPanel title={`So sánh trong cùng protocol: ${metric.name}`} data={{ kind: 'bars', labels: rows.map(r => r.label), values: rows.map(r => r.value), unit: unitName[metric.unit], maximum: metric.unit === 'fraction' ? 1 : metric.unit === 'percent' ? 100 : undefined }} />}</div>}
    {e.results.filter(row => row.confusion_matrix).map(row => { const matrix = row.confusion_matrix!; const model = a.models.find(m => m.id === row.model_id)!; return <div className="research-matrix" key={row.model_id}><h5>Confusion matrix — {model.name}</h5><p>Hàng là lớp thực tế; cột là lớp dự đoán. Đơn vị: số lượng. Thứ tự nhãn giữ nguyên artifact.</p><ChartPanel title={`Confusion matrix: ${model.name}`} data={{ kind: 'matrix', labels: matrix.labels, counts: matrix.counts }} /><Table title={`Confusion matrix: ${model.name} — thực tế × dự đoán`}><thead><tr><th scope="col">Thực tế / Dự đoán</th>{matrix.labels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>{matrix.counts.map((counts, i) => <tr key={i}><th scope="row">{matrix.labels[i]}</th>{counts.map((count, j) => <td key={j}>{formatNumber(count)}</td>)}</tr>)}</tbody></Table></div> })}
    <Sources ids={e.source_ids} />
  </article>
}
function Lab03Comparison({ artifact: a }: { artifact: Artifact }) {
  const rows = (['paper', 'group'] as const).flatMap(origin => a.evaluations.filter(e => e.origin === origin).flatMap(e => e.results.flatMap(result => {
    const accuracy = result.scores.find(s => s.metric_id === 'accuracy')
    const metric = e.metrics.find(m => m.id === 'accuracy')
    const model = a.models.find(m => m.id === result.model_id)!
    return accuracy && metric ? [{ key: `${e.id}-${model.id}`, source: origin === 'paper' ? 'Paper' : 'Nhóm tái tạo', model, evidence: e.evidence ?? 'Chưa cung cấp', accuracy: `${formatNumber(accuracy.value)}${metric.unit === 'percent' ? '%' : ''}`, samples: e.sample_size }] : []
  })))
  if (!rows.some(row => row.source === 'Nhóm tái tạo')) return null
  return <div className="lab03-comparison" data-testid="lab03-comparison">
    <aside className="lab03-warning"><h3>Không so sánh trực tiếp với paper</h3><p>Nhóm dùng mô hình khác GPT-4o và bằng chứng web thu thập sẵn, không phải truy cập trực tiếp. Chênh lệch số không cho biết riêng mô hình tốt hơn hay kém hơn.</p><p>Đây là số đo trên tập dữ liệu, không phải kết quả của bản demo SmishX trên trang Scanner.</p></aside>
    <Table title="Đặt cạnh nhau để biết nguồn, không để xếp hạng">
      <thead><tr><th scope="col">Nguồn</th><th scope="col">Model</th><th scope="col">Bằng chứng web</th><th scope="col">Số tin</th><th scope="col">Accuracy</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.source}</th><td>{row.model.name}<small>{row.model.version}</small></td><td>{row.evidence}</td><td>{formatNumber(row.samples)}</td><td>{row.accuracy}</td></tr>)}</tbody>
    </Table>
  </div>
}
function ErrorAnalysis({ artifact: a }: { artifact: Artifact }) {
  const groups = a.evaluations.flatMap(e => e.results.map(result => ({ e, model: a.models.find(m => m.id === result.model_id)!, items: a.error_analysis.filter(item => item.evaluation_id === e.id && item.model_id === result.model_id) }))).filter(group => group.items.length > 0)
  return <div className="research-errors"><h3>Phân tích lỗi</h3>{groups.map(({ e, model, items }) => <div key={`${e.id}-${model.id}`}>
    <Table title={`Phân tích lỗi: ${model.name} — ${e.title}`}>
      <thead><tr><th scope="col">Nhóm lỗi</th><th scope="col">Số trường hợp</th><th scope="col">Mô tả</th></tr></thead>
      <tbody>{items.map((item, i) => <tr key={i}><th scope="row">{item.category}</th><td>{item.count == null ? 'Chưa có số lượng' : formatNumber(item.count)}</td><td>{item.summary}</td></tr>)}</tbody>
    </Table>
    <Sources ids={[...new Set(items.flatMap(item => item.source_ids))]} />
  </div>)}</div>
}
function Lab03Application({ reproduced }: { reproduced: boolean }) {
  const criteria = ['Giải thích lý do', 'Kiểm tra đường dẫn', 'Hỗ trợ tiếng Việt', 'Giới hạn đã xác minh']
  const evidence = [
    { title: 'Tái tạo trên tập dữ liệu của paper', source: 'Thực nghiệm tái tạo của nhóm trên tập dữ liệu gốc', needed: 'Chờ nguồn dữ liệu, phiên bản mô hình, cách chia tập, giao thức và lệnh tái lập.' },
    { title: 'Đánh giá trên tập dữ liệu mới', source: 'Thực nghiệm của nhóm trên tập dữ liệu mới', needed: 'Chờ nguồn và quyền sử dụng dữ liệu, cách gán nhãn, kiểm soát trùng lặp và giao thức đánh giá.' },
    { title: 'Thử nghiệm loại bỏ ngữ cảnh', source: 'Thực nghiệm đối chứng có và không có ngữ cảnh của nhóm', needed: 'Chờ định nghĩa ngữ cảnh và hai cấu hình đối chứng trên cùng dữ liệu, mô hình và giao thức.' },
    { title: 'Khảo sát người dùng nhỏ', source: 'Khảo sát người dùng do nhóm thực hiện', needed: 'Chờ cách tuyển người tham gia, đồng thuận, nhiệm vụ khảo sát và cách tổng hợp phản hồi không định danh.' },
  ]
  return <>
    <section id="lab03-problem" tabIndex={-1} className="lab03-application">
      <h2>Vấn đề và người dùng mục tiêu</h2>
      <p>Người nhận SMS đáng ngờ cần hiểu vì sao một tin nhắn cần được kiểm tra, đường dẫn trong tin có thể dẫn tới đâu và nên làm gì tiếp theo trước khi cung cấp thông tin hoặc chuyển tiền.</p>
      <p>Ứng dụng hướng tới người dùng phổ thông, đặc biệt người lớn tuổi cần lời giải thích tiếng Việt dễ đọc và thao tác rõ ràng. Đây là mô tả nhu cầu dự kiến, chưa phải kết luận từ khảo sát người dùng.</p>
      <p className="research-muted">Mục tiêu cần kiểm chứng: giúp người đọc cân nhắc bằng chứng và giới hạn của hệ thống. Hai bộ máy phân tích vẫn chưa sẵn sàng; chưa có bằng chứng cải thiện.</p>
    </section>
    <section id="lab03-solutions" tabIndex={-1} className="lab03-application">
      <h2>Giải pháp hiện có</h2>
      <p>Khung khảo sát dưới đây chờ nhóm chọn giải pháp, kiểm tra tính năng và ghi nguồn, phiên bản, ngày khảo sát. Chờ nhóm xác minh. Dấu “—” nghĩa là chưa có thông tin đã xác minh, không có nghĩa giải pháp có hoặc thiếu tính năng.</p>
      <Table title="Khung so sánh giải pháp">
        <thead><tr><th scope="col">Giải pháp</th>{criteria.map(criterion => <th scope="col" key={criterion}>{criterion}</th>)}</tr></thead>
        <tbody>{['Giải pháp chưa xác định A', 'Giải pháp chưa xác định B'].map(solution => <tr key={solution}><th scope="row">{solution}</th>{criteria.map(criterion => <td key={criterion}>—</td>)}</tr>)}</tbody>
      </Table>
      <p className="research-muted">Trên màn hình nhỏ, đặt tiêu điểm vào bảng rồi dùng phím mũi tên để cuộn ngang.</p>
    </section>
    <section id="lab03-contributions" tabIndex={-1} className="lab03-application">
      <h2>Bản đồ đóng góp</h2>
      <div className="lab03-contributions">
        <article><h3>Tái sử dụng từ paper</h3><p className="research-origin">Nguồn dự kiến: paper SmishX và tài nguyên gốc</p><p>Chưa có danh mục phần tái sử dụng được nhóm xác minh. Chờ chỉ rõ phương pháp, mã nguồn hoặc dữ liệu kế thừa cùng nguồn và điều kiện sử dụng.</p></article>
        <article><h3>Đóng góp của nhóm (đang thực hiện)</h3><p className="research-origin">Nguồn dự kiến: hồ sơ đóng góp của nhóm Lab03</p><p>Chưa có nội dung đóng góp được bàn giao. Nhóm sẽ cung cấp mô tả thay đổi, phần khác với paper và bằng chứng đánh giá tương ứng.</p><p className="research-muted">Giao diện và việc dùng lại phương pháp chưa đủ để xác nhận đóng góp học thuật.</p></article>
      </div>
    </section>
    <section id="lab03-evidence" tabIndex={-1} className="lab03-application">
      <h2>Bằng chứng cần hoàn thiện</h2>
      <p className="research-muted">Kết quả không so sánh trực tiếp được với paper nếu khác tập dữ liệu hoặc giao thức.</p>
      <p>{reproduced ? 'Hồ sơ tái tạo đã có số liệu của nhóm; ba hồ sơ còn lại vẫn là khung chờ bằng chứng.' : 'Bốn hồ sơ dưới đây là khung thu thập bằng chứng của nhóm, chưa chứa số liệu hoặc kết quả từ paper.'}</p>
      {evidence.map((item, index) => <article className="lab03-evidence" key={item.title}>
        <h3>{item.title}</h3>
        {reproduced && index === 0
          ? <><p className="research-origin">Nguồn: {item.source}</p><p>Số liệu, cấu hình và giới hạn nằm ở mục <a href="#evaluation">Đánh giá</a> và <a href="#reproduction">Giới hạn và tái lập</a>.</p></>
          : <><p className="research-origin">Nguồn dự kiến: {item.source}</p><p className="lab03-empty">Chưa có dữ liệu</p><p>{item.needed}</p></>}
      </article>)}
    </section>
  </>
}
function ProjectPage({ project }: { project: ProjectId }) {
  const resource = useResearch(project)
  const { state } = resource
  const a = state.status === 'ready' ? state.artifact : null
  const sections = a?.sections ?? []
  const info = projects[project]
  const reproduced = project === 'lab03' && !!a?.evaluations.some(e => e.origin === 'group')
  return <Container className="rc-project"><header className="research-project-heading"><Link to="/research">Research Center</Link><h1>{info.name} Research</h1><p>{info.description}</p><nav aria-label="Hai nghiên cứu độc lập">{Object.entries(projects).map(([id, p]) => <Link key={id} to={`/research/${id}`} aria-current={id === project ? 'page' : undefined}>{p.name}</Link>)}</nav></header>
    <div className="research-reading-layout"><nav className="research-contents" aria-label="Mục lục nghiên cứu"><p>Trong nghiên cứu này</p><a href="#scope">Phạm vi</a>{project === 'lab03' && <><a href="#lab03-problem">Vấn đề và người dùng</a><a href="#lab03-solutions">Giải pháp hiện có</a><a href="#lab03-contributions">Bản đồ đóng góp</a><a href="#lab03-evidence">Bằng chứng cần hoàn thiện</a></>}<a href="#data">Dữ liệu & phương pháp</a><a href="#evaluation">Đánh giá</a><a href="#reproduction">{project === 'lab03' ? 'Giới hạn và tái lập' : 'Giới hạn & tái lập'}</a><a href="#sources">Nguồn & phiên bản</a></nav><div className="research-reading">
      <ResourceNotice {...resource} />
      {state.status === 'ready' && !a && <aside className="research-pending" data-testid="research-pending"><h2>Chờ artifacts nghiên cứu được duyệt</h2><p>Chưa có bản công bố kèm nguồn, version và protocol cho nghiên cứu này. Các kết quả paper và kết quả nhóm sẽ được trình bày riêng khi có dữ liệu hợp lệ.</p></aside>}
      {a && <aside className="research-provenance"><p>Artifact {a.artifact_version} / schema {a.schema_version}</p><p>{a.summary}</p><Sources ids={a.source_ids} /></aside>}
      <section id="scope" tabIndex={-1}><h2>Phạm vi nghiên cứu</h2>{project === 'viguard' ? <><p>Ứng dụng hướng tới phân loại SMS tiếng Việt để hỗ trợ người đọc nhận diện tin nhắn cần kiểm tra.</p><p>Taxonomy dự kiến của sản phẩm: <strong>Safe, Advertisement, Scam</strong>. Đây chưa phải xác nhận ground truth hoặc mapping của artifact huấn luyện.</p></> : <><p>Khu vực này dành cho paper SmishX, quá trình tái lập và phần đánh giá mới của nhóm Lab03.</p><p>{reproduced ? 'Nhóm Lab03 đã chọn Option 1 — Ứng dụng thực tiễn. Đã có số liệu tái tạo; đóng góp học thuật và các thực nghiệm còn lại đang thực hiện.' : 'Nhóm Lab03 đã chọn Option 1 — Ứng dụng thực tiễn. Đóng góp học thuật và dữ liệu thực nghiệm đang thực hiện, chưa có kết quả.'}</p><p>Hệ nhãn và giao thức đánh giá của SmishX độc lập với ViGuard.</p></>}{sections.filter(s => ['overview', 'threat_model'].includes(s.key)).map(s => <Note key={`${s.origin}-${s.key}`} note={s} />)}</section>
      {project === 'lab03' && <Lab03Application reproduced={reproduced} />}
      <section id="data" tabIndex={-1}><h2>Dữ liệu & phương pháp</h2>{!a?.datasets.length && <p className="research-muted">Chưa có dataset metadata, EDA hoặc pipeline được duyệt để công bố. Không coi dữ liệu cũ hay nhãn đề xuất là ground truth.</p>}
        {a?.datasets.map(d => <article className="research-dataset" key={d.id}><p className="research-origin">{originName[d.origin]}</p><h3>{d.name}</h3><p>{d.description}</p><dl className="research-definition"><div><dt>Dataset ID / version</dt><dd>{d.id} / {d.version}</dd></div><div><dt>Khả dụng dữ liệu</dt><dd>{{ available: 'Có dữ liệu theo artifact', restricted: 'Giới hạn truy cập', pending: 'Chưa có dữ liệu' }[d.availability]}</dd></div><div><dt>Kích thước</dt><dd>{d.size == null ? 'Chưa cung cấp' : formatNumber(d.size)}</dd></div><div><dt>Annotation</dt><dd>{d.annotation ?? 'Chưa cung cấp'}</dd></div><div><dt>Chất lượng</dt><dd>{d.quality ?? 'Chưa cung cấp'}</dd></div><div><dt>Trùng lặp</dt><dd>{d.duplicates == null ? 'Chưa cung cấp' : formatNumber(d.duplicates)}</dd></div></dl><Sources ids={d.source_ids} /></article>)}
        {a?.distributions.map(d => { const dataset = a.datasets.find(item => item.id === d.dataset_id)!; return <article key={d.id} className="research-distribution"><h3>{d.title}</h3><p>{dataset.name} / {dataset.version}. {d.population}; {formatNumber(d.sample_size)} mẫu. Đơn vị: số lượng.</p><ChartPanel title={d.title} data={{ kind: 'bars', labels: d.bins.map(b => b.label), values: d.bins.map(b => b.count), unit: 'số lượng' }} /><Table title={d.title}><thead><tr><th scope="col">{d.kind === 'class' ? 'Nhãn' : 'Khoảng / đặc trưng'}</th><th scope="col">Số lượng</th></tr></thead><tbody>{d.bins.map((bin, i) => <tr key={i}><th scope="row">{bin.label}</th><td>{formatNumber(bin.count)}</td></tr>)}</tbody></Table><Sources ids={d.source_ids} /></article> })}
        {sections.filter(s => ['methodology', 'features'].includes(s.key)).map(s => <Note key={`${s.origin}-${s.key}`} note={s} />)}
        {a?.models.map(model => <article key={model.id} className="research-model"><h3>{model.name}</h3><p className="research-origin">{originName[model.origin]}</p><p>{model.description}</p><dl className="research-definition"><div><dt>Model ID / version</dt><dd>{model.id} / {model.version}</dd></div><div><dt>Native labels</dt><dd>{model.labels.join(', ')}</dd></div></dl><Sources ids={model.source_ids} /></article>)}
      </section>
      <section id="evaluation" tabIndex={-1}><h2>Đánh giá</h2><p className="research-muted">Chỉ đối chiếu model trong cùng dataset, split và protocol được artifact khai báo. Không có so sánh định lượng giữa hai engine.</p>{project === 'lab03' && a && <Lab03Comparison artifact={a} />}{(['paper', 'group'] as const).map(origin => <section className="research-result-origin" key={origin} aria-label={project === 'lab03' ? (origin === 'paper' ? 'Kết quả của paper' : 'Kết quả của nhóm') : originName[origin]}><h3>{project === 'lab03' ? (origin === 'paper' ? 'Kết quả của paper' : 'Kết quả của nhóm') : originName[origin]}</h3>{!a?.evaluations.some(e => e.origin === origin) ? <p className="research-muted">{origin === 'paper' ? 'Chưa có kết quả paper kèm nguồn có thể kiểm tra.' : 'Chưa có kết quả thực nghiệm nhóm được bàn giao.'}</p> : a.evaluations.filter(e => e.origin === origin).map(e => <Evaluation key={e.id} evaluation={e} artifact={a} />)}</section>)}
        {a && a.error_analysis.length > 0 && <ErrorAnalysis artifact={a} />}
      </section>
      <section id="reproduction" tabIndex={-1}><h2>{project === 'lab03' ? 'Giới hạn và tái lập' : 'Giới hạn & tái lập'}</h2>{project === 'lab03' && <> <ul className="lab03-risks">
        <li>Nếu dùng mô hình thay thế GPT-4o, cần công bố tên, phiên bản và cấu hình; khác biệt mô hình có thể ảnh hưởng kết quả tái tạo.{reproduced ? ' Mô hình đã dùng được ghi trong cấu hình bên dưới.' : ' Chưa xác nhận mô hình thay thế nào.'}</li>
        <li>Khảo sát quy mô nhỏ có thể lệch về nhóm người tham gia và cách tuyển mẫu. Không suy rộng phản hồi của mẫu nhỏ thành hiệu quả cho mọi người dùng.</li>
        <li>Dữ liệu mới, cách gán nhãn hoặc giao thức khác làm hạn chế khả năng đối chiếu với paper. Cần kiểm soát trùng lặp và rò rỉ dữ liệu trước đánh giá.</li>
        <li>Giải thích và kiểm tra đường dẫn là mục tiêu cần kiểm chứng, chưa phải tính năng phân tích đang hoạt động. Không công bố SMS cá nhân hoặc thông tin nhận diện người tham gia.</li>
      </ul> </>}{!sections.some(s => ['reproduction', 'reproducibility', 'limitations', 'contribution'].includes(s.key)) && <p className="research-muted">Chờ cấu hình, dependencies, preprocessing, split/seed, lệnh tái lập và giới hạn do nhóm xác nhận. Chưa có cơ sở xác nhận đóng góp hoặc đáp ứng yêu cầu học thuật.</p>}{sections.filter(s => ['reproduction', 'reproducibility', 'limitations', 'contribution'].includes(s.key)).map(s => <Note key={`${s.origin}-${s.key}`} note={s} />)}</section>
      <section id="sources" tabIndex={-1}><h2>Nguồn & phiên bản</h2>{a ? <><dl className="research-definition"><div><dt>Artifact / schema</dt><dd>{a.artifact_version} / {a.schema_version}</dd></div><div><dt>Phạm vi protocol</dt><dd>{a.protocol}</dd></div><div><dt>Rà soát công bố do bên bàn giao khai báo</dt><dd>{a.release.reviewed_by} / {a.release.reviewed_at}</dd></div></dl><p className="research-muted">Khả dụng và thông tin rà soát công bố không xác nhận tính đúng đắn khoa học, verification độc lập hay academic approval.</p><ol className="research-citations">{a.citations.map(c => <li id={`source-${c.id}`} key={c.id} tabIndex={-1}><strong>{c.title}</strong><p>{c.locator}</p>{safeSource(c.url) && <a href={c.url} target="_blank" rel="noreferrer noopener">{c.url}<span className="research-sr"> (mở tab mới)</span></a>}</li>)}</ol></> : <p className="research-muted">Chưa có tài liệu nguồn được bàn giao cho bản công bố này. Không đưa số liệu từ trí nhớ hoặc Discovery lên thay cho paper gốc.</p>}</section>
    </div></div>
  </Container>
}
function ResearchIndex() {
  const resource = useResearch(null)
  return <Container className="rc-index"><header><h1>Research Center</h1><p>Hai nghiên cứu độc lập.<br />Đọc phương pháp, dữ liệu và bằng chứng đánh giá.</p></header><ResourceNotice {...resource} />{resource.state.status === 'ready' && <div className="research-projects">{Object.entries(projects).map(([id, p]) => <article key={id}><div><h2><Link to={`/research/${id}`}>{p.name}</Link></h2><p>{p.description}</p></div><Link className="research-project-link" to={`/research/${id}`}>Đọc nghiên cứu<span className="research-sr"> {p.name}</span></Link></article>)}</div>}<aside className="research-integrity" data-theme="dark"><h2>Nguồn gốc luôn đi cùng kết quả</h2><p>Original Paper Results và Group Results được giữ riêng. Thiếu dataset, protocol hoặc nguồn thì phần kết quả tiếp tục chờ; không thay bằng số liệu minh họa.</p><p>Hai engine hiện chưa sẵn sàng. Academic gate vẫn mở.</p></aside></Container>
}
export default function Research() {
  const { projectId } = useParams()
  useEffect(() => {
    const previous = document.title
    document.title = projectId === 'viguard' || projectId === 'lab03' ? `${projects[projectId].name} Research | ViGuard` : projectId === undefined ? 'Research Center | ViGuard' : 'Không tìm thấy nghiên cứu | ViGuard'
    return () => { document.title = previous }
  }, [projectId])
  return <div className="research">{projectId === undefined ? <ResearchIndex /> : projectId === 'viguard' || projectId === 'lab03' ? <ProjectPage key={projectId} project={projectId} /> : <Container className="rc-index"><h1>Không tìm thấy nghiên cứu</h1><Link to="/research">Trở về Research Center</Link></Container>}</div>
}

import { useEffect, useId, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router'
import { Container } from '../../components/ui/Primitives'
import { api, ApiError } from '../../lib/api/client'
import type { components } from '../../lib/api/schema'
import { decodeReport, formatNumber, originName, projects, safeSource } from './model'
import { researchCopy } from './copy'
import { langProps } from '../../lib/lang'
import type { Lang } from '../../lib/lang'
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
function ResourceNotice({ state, retry, lang = 'vi' }: ReturnType<typeof useResearch> & { lang?: Lang }) {
  if (state.status === 'ready') return null
  const t = researchCopy[lang].resource
  return <div className="research-resource" role="status" {...langProps(lang)}>{state.status === 'loading' ? <p>{t.loading}</p> : <><h2>{state.invalid ? t.invalidTitle : t.offlineTitle}</h2><p>{state.invalid ? t.invalidBody : t.offlineBody}</p><button type="button" className="button secondary" onClick={retry}>{t.retry}</button></>}</div>
}
function Table({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return <div className="research-table-wrap" role="region" aria-labelledby={id} tabIndex={0}><table><caption id={id}>{title}</caption>{children}</table></div>
}
function Sources({ ids, lang = 'vi' }: { ids: string[]; lang?: Lang }) {
  return <p className="research-source-refs">{researchCopy[lang].sources} {ids.map((id, index) => <span key={index}>{index > 0 && ', '}<a href={`#source-${id}`}>{id}</a></span>)}</p>
}
function Note({ note, lang = 'vi' }: { note: components['schemas']['ResearchSection']; lang?: Lang }) {
  return <article className="rc-note"><p className="research-origin">{originName[note.origin]}</p><h3>{note.title}</h3>{note.paragraphs.map((text, i) => <p key={i}>{text}</p>)}{(note.configuration?.length ?? 0) > 0 && <dl className="research-definition">{note.configuration!.map((item, i) => <div key={i}><dt>{item.name}</dt><dd>{item.value}</dd></div>)}</dl>}<Sources ids={note.source_ids} lang={lang} /></article>
}
function Evaluation({ evaluation: e, artifact: a, lang }: { evaluation: components['schemas']['ResearchEvaluation']; artifact: Artifact; lang: Lang }) {
  const t = researchCopy[lang]
  const [metricId, setMetricId] = useState(e.metrics[0].id)
  const metric = e.metrics.find(m => m.id === metricId)!
  const dataset = a.datasets.find(d => d.id === e.dataset_id)!
  const rows = e.results.flatMap(row => {
    const score = row.scores.find(s => s.metric_id === metricId)
    const model = a.models.find(m => m.id === row.model_id)!
    return score ? [{ label: `${model.name} (${model.version})`, value: score.value }] : []
  })
  const context = (m: (typeof e.metrics)[number]) => [t.averaging[m.averaging], m.class_label].filter(Boolean).join(' / ')
  const heading = (m: (typeof e.metrics)[number]) => <>{m.name}<small>{[context(m), t.unit[m.unit]].filter(Boolean).join(' · ')}</small></>
  const modelHeading = (id: string) => { const model = a.models.find(m => m.id === id)!; return <>{model.name}<small>{model.version}</small></> }
  const cell = (row: (typeof e.results)[number], id: string) => { const score = row.scores.find(s => s.metric_id === id); return score ? formatNumber(score.value, lang) : t.notProvided }
  // Many metrics read better as rows, with one column per model.
  const transposed = e.metrics.length > 6
  return <article className="research-evaluation" data-testid={`evaluation-${e.id}`}><h4>{e.title}</h4><p>{e.protocol}</p>
    <dl className="research-definition"><div><dt>{t.eval.dataset}</dt><dd>{dataset.name} / {dataset.version}</dd></div><div><dt>{t.eval.split}</dt><dd>{e.split}</dd></div><div><dt>{t.eval.samples}</dt><dd>{formatNumber(e.sample_size, lang)}</dd></div>{e.evidence && <div><dt>{t.eval.web}</dt><dd>{e.evidence}</dd></div>}</dl>
    <details className="research-details"><summary>{t.eval.metricsSummary}</summary>{e.metrics.map(m => <p key={m.id}><strong>{m.name}</strong> — {m.definition} ({[t.unit[m.unit], context(m)].filter(Boolean).join('; ')})</p>)}</details>
    <Table title={t.eval.resultTitle(e.title)}>{transposed
      ? <><thead><tr><th scope="col">{t.eval.metric}</th>{e.results.map(row => <th scope="col" key={row.model_id}>{modelHeading(row.model_id)}</th>)}</tr></thead><tbody>{e.metrics.map(m => <tr key={m.id}><th scope="row">{heading(m)}</th>{e.results.map(row => <td key={row.model_id}>{cell(row, m.id)}</td>)}</tr>)}</tbody></>
      : <><thead><tr><th scope="col">{t.eval.modelVersion}</th>{e.metrics.map(m => <th scope="col" key={m.id}>{heading(m)}</th>)}</tr></thead><tbody>{e.results.map(row => <tr key={row.model_id}><th scope="row">{modelHeading(row.model_id)}</th>{e.metrics.map(m => <td key={m.id}>{cell(row, m.id)}</td>)}</tr>)}</tbody></>}</Table>
    {e.results.length > 1 && <div className="research-comparison"><label>{t.eval.chartMetric}<select value={metricId} onChange={event => setMetricId(event.target.value)}>{e.metrics.map(m => <option key={m.id} value={m.id}>{[m.name, context(m)].filter(Boolean).join(' / ')}</option>)}</select></label>{rows.length > 0 && <ChartPanel lang={lang} title={t.eval.compareTitle(metric.name)} data={{ kind: 'bars', labels: rows.map(r => r.label), values: rows.map(r => r.value), unit: t.unit[metric.unit], integer: metric.unit === 'count', maximum: metric.unit === 'fraction' ? 1 : metric.unit === 'percent' ? 100 : undefined }} />}</div>}
    {e.results.filter(row => row.confusion_matrix).map(row => { const matrix = row.confusion_matrix!; const model = a.models.find(m => m.id === row.model_id)!; return <div className="research-matrix" key={row.model_id}><h5>{t.eval.confusion} {model.name}</h5><p>{t.eval.confusionNote}</p><ChartPanel lang={lang} title={t.eval.confusionTitle(model.name)} data={{ kind: 'matrix', labels: matrix.labels, counts: matrix.counts }} /><Table title={t.eval.confusionTable(model.name)}><thead><tr><th scope="col">{t.eval.actualPredicted}</th>{matrix.labels.map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead><tbody>{matrix.counts.map((counts, i) => <tr key={i}><th scope="row">{matrix.labels[i]}</th>{counts.map((count, j) => <td key={j}>{formatNumber(count, lang)}</td>)}</tr>)}</tbody></Table></div> })}
    <Sources ids={e.source_ids} lang={lang} />
  </article>
}
function Lab03Comparison({ artifact: a }: { artifact: Artifact }) {
  const rows = (['paper', 'group'] as const).flatMap(origin => a.evaluations.filter(e => e.origin === origin).flatMap(e => e.results.flatMap(result => {
    const accuracy = result.scores.find(s => s.metric_id === 'accuracy')
    const metric = e.metrics.find(m => m.id === 'accuracy')
    const model = a.models.find(m => m.id === result.model_id)!
    return accuracy && metric ? [{ key: `${e.id}-${model.id}`, source: origin === 'paper' ? 'Paper' : 'Group reproduction', model, evidence: e.evidence ?? 'Not provided', accuracy: `${formatNumber(accuracy.value, 'en')}${metric.unit === 'percent' ? '%' : ''}`, samples: e.sample_size }] : []
  })))
  if (!rows.some(row => row.source === 'Group reproduction')) return null
  return <div className="lab03-comparison" data-testid="lab03-comparison" lang="en">
    <aside className="lab03-warning"><h3>Not directly comparable with the paper</h3><p>The team used a model other than GPT-4o and pre-collected web evidence rather than live access. A numeric gap does not show whether the model alone is better or worse.</p><p>These are dataset measurements, not the results of the SmishX demo on the Scanner page.</p></aside>
    <Table title="Side by side to show provenance, not to rank">
      <thead><tr><th scope="col">Source</th><th scope="col">Model</th><th scope="col">Web evidence</th><th scope="col">Messages</th><th scope="col">Accuracy</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}><th scope="row">{row.source}</th><td>{row.model.name}<small>{row.model.version}</small></td><td>{row.evidence}</td><td>{formatNumber(row.samples, 'en')}</td><td>{row.accuracy}</td></tr>)}</tbody>
    </Table>
  </div>
}
function ErrorAnalysis({ artifact: a, lang }: { artifact: Artifact; lang: Lang }) {
  const t = researchCopy[lang]
  const groups = a.evaluations.flatMap(e => e.results.map(result => ({ e, model: a.models.find(m => m.id === result.model_id)!, items: a.error_analysis.filter(item => item.evaluation_id === e.id && item.model_id === result.model_id) }))).filter(group => group.items.length > 0)
  return <div className="research-errors"><h3>{t.errors.heading}</h3>{groups.map(({ e, model, items }) => <div key={`${e.id}-${model.id}`}>
    <Table title={t.errors.title(model.name, e.title)}>
      <thead><tr><th scope="col">{t.errors.category}</th><th scope="col">{t.errors.count}</th><th scope="col">{t.errors.description}</th></tr></thead>
      <tbody>{items.map((item, i) => <tr key={i}><th scope="row">{item.category}</th><td>{item.count == null ? t.errors.noCount : formatNumber(item.count, lang)}</td><td>{item.summary}</td></tr>)}</tbody>
    </Table>
    <Sources ids={[...new Set(items.flatMap(item => item.source_ids))]} lang={lang} />
  </div>)}</div>
}
function Lab03Application({ reproduced }: { reproduced: boolean }) {
  const criteria = ['Explains its reasoning', 'Checks links', 'Supports Vietnamese', 'Verified limits']
  const evidence = [
    { title: 'Reproduction on the paper’s dataset', source: 'The team’s reproduction experiment on the original dataset', needed: 'Waiting for the data source, model version, split, protocol and reproduction commands.' },
    { title: 'Evaluation on a new dataset', source: 'The team’s experiment on a new dataset', needed: 'Waiting for the data source and usage rights, labeling method, duplicate control and evaluation protocol.' },
    { title: 'Context ablation experiment', source: 'The team’s controlled experiment with and without context', needed: 'Waiting for the definition of context and two controlled configurations on the same data, model and protocol.' },
    { title: 'Small user survey', source: 'A user survey run by the team', needed: 'Waiting for the recruitment method, consent, survey tasks and a way to aggregate feedback without identifying people.' },
  ]
  return <>
    <section id="lab03-problem" tabIndex={-1} className="lab03-application">
      <h2>Problem and target users</h2>
      <p>People who receive a suspicious SMS need to understand why a message deserves checking, where the link in it may lead, and what to do next before giving out information or sending money.</p>
      <p>The application targets general users, especially older adults who need an easy-to-read explanation in Vietnamese and clear controls. This describes the expected need; it is not a conclusion from a user survey.</p>
      <p className="research-muted">Goal to verify: help readers weigh the evidence and the limits of the system. Both analysis engines are not ready yet; there is no evidence of improvement.</p>
    </section>
    <section id="lab03-solutions" tabIndex={-1} className="lab03-application">
      <h2>Existing solutions</h2>
      <p>The survey frame below waits for the team to choose solutions, check features and record the source, version and survey date. Waiting for the team to verify. A “—” means no verified information yet; it does not mean a solution has or lacks a feature.</p>
      <Table title="Solution comparison frame">
        <thead><tr><th scope="col">Solution</th>{criteria.map(criterion => <th scope="col" key={criterion}>{criterion}</th>)}</tr></thead>
        <tbody>{['Unidentified solution A', 'Unidentified solution B'].map(solution => <tr key={solution}><th scope="row">{solution}</th>{criteria.map(criterion => <td key={criterion}>—</td>)}</tr>)}</tbody>
      </Table>
      <p className="research-muted">On small screens, focus the table and use the arrow keys to scroll sideways.</p>
    </section>
    <section id="lab03-contributions" tabIndex={-1} className="lab03-application">
      <h2>Contribution map</h2>
      <div className="lab03-contributions">
        <article><h3>Reused from the paper</h3><p className="research-origin">Expected source: the SmishX paper and its original resources</p><p>There is no team-verified list of reused parts yet. Waiting for the inherited methods, code or data to be identified together with their sources and terms of use.</p></article>
        <article><h3>The team’s contributions (in progress)</h3><p className="research-origin">Expected source: the Lab03 team’s contribution record</p><p>No contribution content has been handed over. The team will provide a description of the changes, how they differ from the paper and the matching evaluation evidence.</p><p className="research-muted">The interface and reuse of the method are not enough to confirm an academic contribution.</p></article>
      </div>
    </section>
    <section id="lab03-evidence" tabIndex={-1} className="lab03-application">
      <h2>Evidence still to complete</h2>
      <p className="research-muted">Results cannot be compared directly with the paper if the dataset or protocol differs.</p>
      <p>{reproduced ? 'The reproduction record now has the team’s figures; the other three records are still frames waiting for evidence.' : 'The four records below are the team’s evidence-collection frames; they hold no figures or results from the paper yet.'}</p>
      {evidence.map((item, index) => <article className="lab03-evidence" key={item.title}>
        <h3>{item.title}</h3>
        {reproduced && index === 0
          ? <><p className="research-origin">Source: {item.source}</p><p>Figures, configuration and limits are in <a href="#evaluation">Evaluation</a> and <a href="#reproduction">Limits and reproducibility</a>.</p></>
          : <><p className="research-origin">Expected source: {item.source}</p><p className="lab03-empty">No data yet</p><p>{item.needed}</p></>}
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
  const lang: Lang = project === 'lab03' ? 'en' : 'vi'
  const t = researchCopy[lang]
  const p = t.page
  const reproduced = project === 'lab03' && !!a?.evaluations.some(e => e.origin === 'group')
  return <Container className="rc-project" {...langProps(lang)}><header className="research-project-heading"><Link to="/research">Research Center</Link><h1>{info.name} Research</h1><p>{info.description}</p><nav aria-label={p.pairLabel}>{Object.entries(projects).map(([id, p]) => <Link key={id} to={`/research/${id}`} aria-current={id === project ? 'page' : undefined}>{p.name}</Link>)}</nav></header>
    <div className="research-reading-layout"><nav className="research-contents" aria-label={p.contentsLabel}><p>{p.contentsTitle}</p><a href="#scope">{p.scope}</a>{project === 'lab03' && <><a href="#lab03-problem">Problem and users</a><a href="#lab03-solutions">Existing solutions</a><a href="#lab03-contributions">Contribution map</a><a href="#lab03-evidence">Evidence still to complete</a></>}<a href="#data">{p.data}</a><a href="#evaluation">{p.evaluation}</a><a href="#reproduction">{project === 'lab03' ? 'Limits and reproducibility' : p.reproduction}</a><a href="#sources">{p.sources}</a></nav><div className="research-reading">
      <ResourceNotice {...resource} lang={lang} />
      {state.status === 'ready' && !a && <aside className="research-pending" data-testid="research-pending"><h2>{p.pendingTitle}</h2><p>{p.pendingBody}</p></aside>}
      {a && <aside className="research-provenance"><p>{p.provenance(a.artifact_version, a.schema_version)}</p><p>{a.summary}</p><Sources ids={a.source_ids} lang={lang} /></aside>}
      <section id="scope" tabIndex={-1}><h2>{p.scopeHeading}</h2>{project === 'viguard' ? <><p>{p.viguardScope1}</p><p>{p.viguardScope2} <strong>{p.viguardScope2Labels}</strong>. {p.viguardScope2Tail}</p></> : <><p>This area covers the SmishX paper, the reproduction process and the Lab03 team’s new evaluation.</p><p>{reproduced ? 'The Lab03 team chose Option 1 — Practical application. Reproduction figures are available; the academic contribution and the remaining experiments are in progress.' : 'The Lab03 team chose Option 1 — Practical application. The academic contribution and experimental data are in progress; there are no results yet.'}</p><p>SmishX’s label system and evaluation protocol are independent of ViGuard.</p></>}{sections.filter(s => ['overview', 'threat_model'].includes(s.key)).map(s => <Note key={`${s.origin}-${s.key}`} note={s} lang={lang} />)}</section>
      {project === 'lab03' && <Lab03Application reproduced={reproduced} />}
      <section id="data" tabIndex={-1}><h2>{p.data}</h2>{!a?.datasets.length && <p className="research-muted">{p.noData}</p>}
        {a?.datasets.map(d => <article className="research-dataset" key={d.id}><p className="research-origin">{originName[d.origin]}</p><h3>{d.name}</h3><p>{d.description}</p><dl className="research-definition"><div><dt>{p.datasetVersion}</dt><dd>{d.id} / {d.version}</dd></div><div><dt>{p.availability}</dt><dd>{p.availabilityValues[d.availability]}</dd></div><div><dt>{p.size}</dt><dd>{d.size == null ? t.notProvided : formatNumber(d.size, lang)}</dd></div><div><dt>{p.annotation}</dt><dd>{d.annotation ?? t.notProvided}</dd></div><div><dt>{p.quality}</dt><dd>{d.quality ?? t.notProvided}</dd></div><div><dt>{p.duplicates}</dt><dd>{d.duplicates == null ? t.notProvided : formatNumber(d.duplicates, lang)}</dd></div></dl><Sources ids={d.source_ids} lang={lang} /></article>)}
        {a?.distributions.map(d => { const dataset = a.datasets.find(item => item.id === d.dataset_id)!; return <article key={d.id} className="research-distribution"><h3>{d.title}</h3><p>{dataset.name} / {dataset.version}. {d.population}; {p.samplesUnit(formatNumber(d.sample_size, lang))}</p><ChartPanel lang={lang} title={d.title} data={{ kind: 'bars', labels: d.bins.map(b => b.label), values: d.bins.map(b => b.count), unit: t.unit.count, integer: true }} /><Table title={d.title}><thead><tr><th scope="col">{d.kind === 'class' ? p.label : p.range}</th><th scope="col">{p.countHeader}</th></tr></thead><tbody>{d.bins.map((bin, i) => <tr key={i}><th scope="row">{bin.label}</th><td>{formatNumber(bin.count, lang)}</td></tr>)}</tbody></Table><Sources ids={d.source_ids} lang={lang} /></article> })}
        {sections.filter(s => ['methodology', 'features'].includes(s.key)).map(s => <Note key={`${s.origin}-${s.key}`} note={s} lang={lang} />)}
        {a?.models.map(model => <article key={model.id} className="research-model"><h3>{model.name}</h3><p className="research-origin">{originName[model.origin]}</p><p>{model.description}</p><dl className="research-definition"><div><dt>{p.modelVersion}</dt><dd>{model.id} / {model.version}</dd></div><div><dt>{p.nativeLabels}</dt><dd>{model.labels.join(', ')}</dd></div></dl><Sources ids={model.source_ids} lang={lang} /></article>)}
      </section>
      <section id="evaluation" tabIndex={-1}><h2>{p.evaluation}</h2><p className="research-muted">{p.evalNote}</p>{project === 'lab03' && a && <Lab03Comparison artifact={a} />}{(['paper', 'group'] as const).map(origin => <section className="research-result-origin" key={origin} aria-label={project === 'lab03' ? (origin === 'paper' ? p.paperResults : p.groupResults) : originName[origin]}><h3>{project === 'lab03' ? (origin === 'paper' ? p.paperResults : p.groupResults) : originName[origin]}</h3>{!a?.evaluations.some(e => e.origin === origin) ? <p className="research-muted">{origin === 'paper' ? p.noPaper : p.noGroup}</p> : a.evaluations.filter(e => e.origin === origin).map(e => <Evaluation key={e.id} evaluation={e} artifact={a} lang={lang} />)}</section>)}
        {a && a.error_analysis.length > 0 && <ErrorAnalysis artifact={a} lang={lang} />}
      </section>
      <section id="reproduction" tabIndex={-1}><h2>{project === 'lab03' ? 'Limits and reproducibility' : p.reproduction}</h2>{project === 'lab03' && <> <ul className="lab03-risks">
        <li>If a model replaces GPT-4o, its name, version and configuration must be published; a different model can affect the reproduction results.{reproduced ? ' The model used is recorded in the configuration below.' : ' No replacement model is confirmed yet.'}</li>
        <li>A small survey can be skewed by who took part and how they were recruited. Feedback from a small sample is not generalized into effectiveness for all users.</li>
        <li>New data, a different labeling method or a different protocol limit how far results can be compared with the paper. Duplicates and data leakage must be controlled before evaluation.</li>
        <li>Explanation and link checking are goals to verify, not an analysis feature that is already working. Personal SMS or information that identifies participants is not published.</li>
      </ul> </>}{!sections.some(s => ['reproduction', 'reproducibility', 'limitations', 'contribution'].includes(s.key)) && <p className="research-muted">{p.reproductionPending}</p>}{sections.filter(s => ['reproduction', 'reproducibility', 'limitations', 'contribution'].includes(s.key)).map(s => <Note key={`${s.origin}-${s.key}`} note={s} lang={lang} />)}</section>
      <section id="sources" tabIndex={-1}><h2>{p.sources}</h2>{a ? <><dl className="research-definition"><div><dt>{p.artifactSchema}</dt><dd>{a.artifact_version} / {a.schema_version}</dd></div><div><dt>{p.protocolScope}</dt><dd>{a.protocol}</dd></div><div><dt>{p.reviewed}</dt><dd>{a.release.reviewed_by} / {a.release.reviewed_at}</dd></div></dl><p className="research-muted">{p.reviewNote}</p><ol className="research-citations">{a.citations.map(c => <li id={`source-${c.id}`} key={c.id} tabIndex={-1}><strong>{c.title}</strong><p>{c.locator}</p>{safeSource(c.url) && <a href={c.url} target="_blank" rel="noreferrer noopener">{c.url}<span className="research-sr">{p.newTab}</span></a>}</li>)}</ol></> : <p className="research-muted">{p.noSources}</p>}</section>
    </div></div>
  </Container>
}
function ResearchIndex() {
  const resource = useResearch(null)
  return <Container className="rc-index"><header><h1>Research Center</h1><p>Hai nghiên cứu độc lập.<br />Đọc phương pháp, dữ liệu và bằng chứng đánh giá.</p></header><ResourceNotice {...resource} />{resource.state.status === 'ready' && <div className="research-projects">{Object.entries(projects).map(([id, p]) => <article key={id}><div><h2><Link to={`/research/${id}`}>{p.name}</Link></h2><p {...langProps(id === 'lab03' ? 'en' : 'vi')}>{p.description}</p></div><Link className="research-project-link" to={`/research/${id}`}>Đọc nghiên cứu<span className="research-sr"> {p.name}</span></Link></article>)}</div>}<aside className="research-integrity" data-theme="dark"><h2>Nguồn gốc luôn đi cùng kết quả</h2><p>Original Paper Results và Group Results được giữ riêng. Thiếu dataset, protocol hoặc nguồn thì phần kết quả tiếp tục chờ; không thay bằng số liệu minh họa.</p><p>Hai engine hiện chưa sẵn sàng. Academic gate vẫn mở.</p></aside></Container>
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

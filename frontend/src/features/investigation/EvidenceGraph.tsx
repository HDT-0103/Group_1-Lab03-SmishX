import { useMemo } from 'react'
import { ReactFlow, Controls, Position } from '@xyflow/react'
import type { Edge, Node, OnNodesChange } from '@xyflow/react'
import type { AnalysisResult } from '../../lib/api/client'
import { engineName } from '../scanner/model'
import { evidenceLayout, evidenceTitle } from './model'
import { investigationCopy } from './copy'
import { langForEngine } from '../../lib/lang'
import '@xyflow/react/dist/style.css'
import './graph.css'

export default function EvidenceGraph({ result, selected, onSelect }: { result: AnalysisResult; selected: number | null; onSelect: (index: number) => void }) {
  const lang = langForEngine(result.engine_id)
  const t = investigationCopy[lang]
  const nodes = useMemo<Node[]>(() => {
    const positions = evidenceLayout(result.evidence.length)
    return [{
      id: 'analysis', type: 'input', position: { x: 0, y: Math.max(0, result.evidence.length - 1) * 76 },
      data: { label: <><strong>{t.graph.root}</strong><span>{engineName(result.engine_id)}</span></> },
      selectable: false, focusable: false, sourcePosition: Position.Right, className: 'evidence-graph-root',
    }, ...result.evidence.map((item, index): Node => ({
      id: `evidence-${index}`, type: 'output', position: positions[index], targetPosition: Position.Left,
      data: { label: <><strong>{evidenceTitle(item, lang)}</strong><span>{t.evidenceStatus[item.status]}</span><small>{item.id || t.graph.idMissing}</small></> },
      selected: selected === index, ariaLabel: t.graph.node(evidenceTitle(item, lang), t.evidenceStatus[item.status], item.id || t.graph.idNone),
      className: 'evidence-graph-item', ariaRole: 'button',
    }))]
  }, [result, selected, lang, t])
  const edges = useMemo<Edge[]>(() => result.evidence.map((_, index) => ({
    id: `association-${index}`, source: 'analysis', target: `evidence-${index}`, type: 'smoothstep',
    selected: selected === index, selectable: false, focusable: false,
    ariaLabel: t.graph.edge,
  })), [result, selected, t])
  const choose = (id: string) => {
    if (!id.startsWith('evidence-')) return
    const index = Number(id.slice('evidence-'.length))
    if (Number.isInteger(index) && index >= 0 && index < result.evidence.length) onSelect(index)
  }
  function changes(changes: Parameters<OnNodesChange>[0]) {
    for (const change of changes) if (change.type === 'select' && change.selected) choose(change.id)
  }
  return <div className="investigation-graph" data-testid="evidence-graph">
    <ReactFlow nodes={nodes} edges={edges} onNodeClick={(_, node) => choose(node.id)} onNodesChange={changes}
      nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false} edgesFocusable={false}
      deleteKeyCode={null} selectionOnDrag={false} zoomOnScroll={false} zoomOnDoubleClick={false}
      minZoom={.1} maxZoom={1.8} fitView fitViewOptions={{ padding: .18, maxZoom: 1 }} forceColorMode="dark"
      ariaLabelConfig={{
        'node.a11yDescription.default': t.graph.keyboard,
        'node.a11yDescription.keyboardDisabled': t.graph.keyboard,
        'controls.ariaLabel': t.graph.controls, 'controls.zoomIn.ariaLabel': t.graph.zoomIn,
        'controls.zoomOut.ariaLabel': t.graph.zoomOut, 'controls.fitView.ariaLabel': t.graph.fit,
      }}>
      <Controls showInteractive={false} fitViewOptions={{ padding: .18, maxZoom: 1, duration: 0 }} />
    </ReactFlow>
  </div>
}

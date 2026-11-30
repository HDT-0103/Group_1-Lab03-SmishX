import { useMemo } from 'react'
import { ReactFlow, Controls, Position } from '@xyflow/react'
import type { Edge, Node, OnNodesChange } from '@xyflow/react'
import type { AnalysisResult } from '../../lib/api/client'
import { engineName } from '../scanner/model'
import { evidenceLayout, evidenceStatus, evidenceTitle } from './model'
import '@xyflow/react/dist/style.css'
import './graph.css'

export default function EvidenceGraph({ result, selected, onSelect }: { result: AnalysisResult; selected: number | null; onSelect: (index: number) => void }) {
  const nodes = useMemo<Node[]>(() => {
    const positions = evidenceLayout(result.evidence.length)
    return [{
      id: 'analysis', type: 'input', position: { x: 0, y: Math.max(0, result.evidence.length - 1) * 76 },
      data: { label: <><strong>Phản hồi phân tích</strong><span>{engineName(result.engine_id)}</span></> },
      selectable: false, focusable: false, sourcePosition: Position.Right, className: 'evidence-graph-root',
    }, ...result.evidence.map((item, index): Node => ({
      id: `evidence-${index}`, type: 'output', position: positions[index], targetPosition: Position.Left,
      data: { label: <><strong>{evidenceTitle(item)}</strong><span>{evidenceStatus[item.status]}</span><small>{item.id || 'ID chưa được cung cấp'}</small></> },
      selected: selected === index, ariaLabel: `${evidenceTitle(item)}. ${evidenceStatus[item.status]}. ID ${item.id || 'chưa có'}`,
      className: 'evidence-graph-item', ariaRole: 'button',
    }))]
  }, [result, selected])
  const edges = useMemo<Edge[]>(() => result.evidence.map((_, index) => ({
    id: `association-${index}`, source: 'analysis', target: `evidence-${index}`, type: 'smoothstep',
    selected: selected === index, selectable: false, focusable: false,
    ariaLabel: 'Bằng chứng nằm trong phản hồi phân tích',
  })), [result, selected])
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
        'node.a11yDescription.default': 'Nhấn Enter hoặc Space để chọn bằng chứng. Sơ đồ chỉ đọc.',
        'node.a11yDescription.keyboardDisabled': 'Nhấn Enter hoặc Space để chọn bằng chứng. Sơ đồ chỉ đọc.',
        'controls.ariaLabel': 'Điều khiển sơ đồ', 'controls.zoomIn.ariaLabel': 'Phóng to sơ đồ',
        'controls.zoomOut.ariaLabel': 'Thu nhỏ sơ đồ', 'controls.fitView.ariaLabel': 'Vừa khung nhìn',
      }}>
      <Controls showInteractive={false} fitViewOptions={{ padding: .18, maxZoom: 1, duration: 0 }} />
    </ReactFlow>
  </div>
}

import { useId, useRef, useState } from 'react'
import type { ReactNode, KeyboardEvent } from 'react'
import { m, useReducedMotion } from 'motion/react'
import { motionTokens } from '../../lib/motion'

export function Tabs({ label, items, selectedIndex, onSelect, sharedContent, className = '' }: {
  label: string; items: { label: string; content: ReactNode }[]
  selectedIndex?: number; onSelect?: (index: number) => void; sharedContent?: ReactNode; className?: string
}) {
  const [internal, setInternal] = useState(0)
  const selected = selectedIndex ?? internal
  const select = (index: number) => { setInternal(index); onSelect?.(index) }
  const reduced = useReducedMotion()
  const id = useId(); const refs = useRef<(HTMLButtonElement | null)[]>([])
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    if (event.key === 'ArrowRight') next = (index + 1) % items.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    else return
    event.preventDefault(); select(next); refs.current[next]?.focus()
  }
  return <div className={className}><div className="tab-list" role="tablist" aria-label={label}
    style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: 0, position: 'relative' }}>
    <m.span aria-hidden="true" className="tab-indicator" style={{ width: `${100 / items.length}%`, right: 'auto', left: 0 }}
      initial={false} animate={{ x: `${selected * 100}%` }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }} />
    {items.map((item, index) => <button key={item.label} ref={node => { refs.current[index] = node }} type="button" className="tab"
      id={`${id}-tab-${index}`} aria-controls={sharedContent ? `${id}-shared-panel` : `${id}-panel-${index}`} role="tab" aria-selected={selected === index} tabIndex={selected === index ? 0 : -1}
      onClick={() => select(index)} onKeyDown={event => navigate(event, index)}>{item.label}</button>)}
  </div>{sharedContent ? <div id={`${id}-shared-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${selected}`}>
    <m.div key={selected} initial={reduced ? false : { opacity: .6, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal, ease: motionTokens.easing.out }}>{items[selected].content}</m.div>
    {sharedContent}
  </div> : items.map((item, index) => <div key={item.label} id={`${id}-panel-${index}`} role="tabpanel" aria-labelledby={`${id}-tab-${index}`} tabIndex={0} hidden={selected !== index}><m.div initial={false} animate={{ opacity: selected === index || reduced ? 1 : .5, y: selected === index || reduced ? 0 : 4 }} transition={{ duration: reduced ? 0 : motionTokens.duration.normal }}>{item.content}</m.div></div>)}</div>
}

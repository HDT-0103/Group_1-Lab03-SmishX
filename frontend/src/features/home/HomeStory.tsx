import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { m, useReducedMotion, useScroll } from 'motion/react'
import { ArrowUpRight } from 'lucide-react'
import { Container } from '../../components/ui/Primitives'
import { Reveal } from '../../components/motion/Reveal'

const observations = [
  { label: 'Time', detail: 'An urgent request can make people skip checking. Take your time and check again.' },
  { label: 'Action', detail: 'Look closely at what the message asks you to do. Do not share private details until you know who sent it.' },
  { label: 'Link', detail: 'Read the web address and compare it with the official one. The .example address here is only an illustration.' },
]

export function MessageStudy() {
  const [selected, setSelected] = useState(0)
  return <div className="message-study"><div className="sms-paper"><div className="sms-paper-header"><span>Example SMS</span><span aria-hidden="true">↙</span></div><p className="sms-quote">Please <mark data-active={selected === 1}>confirm your account</mark> within <mark data-active={selected === 0}>30 minutes</mark>. Go to <mark data-active={selected === 2}>account.example</mark> to finish.</p><p className="sms-fiction">Made-up message · Not a model prediction</p></div><div className="message-observations"><div className="observation-controls" role="group" aria-label="Look at the example message">{observations.map((item, i) => <button type="button" key={item.label} aria-pressed={i === selected} onClick={() => setSelected(i)}>{item.label}</button>)}</div><p aria-live="polite" className="observation-detail">{observations[selected].detail}</p></div></div>
}

export function HomeJourney() {
  const ref = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start center', 'end center'] })
  return <section ref={ref} className="home-journey home-section" aria-labelledby="journey-title"><Container className="journey-layout"><div className="journey-intro"><p className="home-label">How to use it</p><Reveal section><h2 id="journey-title">Start with<br />one message.</h2></Reveal><p>Keep the steps simple.<br />Let the explanation go deeper.</p><Link className="home-text-link" to="/scanner">Go to Scanner<ArrowUpRight size={18} aria-hidden="true" /></Link></div><div className="journey-steps"><div className="journey-rail" aria-hidden="true"><m.span style={{ scaleY: reduced ? 1 : scrollYProgress }} /></div><ol>{[
    ['Enter the message', 'Paste a text message, or type an example with no private details.'],
    ['Choose an approach', 'Quick uses ViGuard ML and Deep uses SmishX Agent. Compare puts the two results side by side.'],
    ['Read the result and its limits', 'When an engine is ready, you see its analysis and evidence. If it is not connected, the screen says so.'],
  ].map(([title, copy], index) => <li key={title}><span className="journey-number">0{index + 1}</span><div><h3>{title}</h3><p>{copy}</p></div></li>)}</ol><p className="journey-disclaimer">This is a guide. No check is running here.</p></div></Container></section>
}

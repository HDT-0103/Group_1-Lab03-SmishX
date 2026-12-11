import { useState } from 'react'
import { Link } from 'react-router'
import { m, useReducedMotion } from 'motion/react'
import { ArrowDown, ArrowUpRight, Pause, Play } from 'lucide-react'
import { Container } from '../ui/Primitives'
import { SignalArtwork } from './SignalArtwork'
import { motionTokens } from '../../lib/motion'
import './SignalField.css'

export function SignalField({ serverOff }: { serverOff: boolean }) {
  const [paused, setPaused] = useState(false)
  const reduced = useReducedMotion()
  return <section className="hero-stage production-hero" data-theme="dark" aria-labelledby="home-title">
    <Container className="production-hero-inner">
      <div className="hero-edition"><span>ViGuard Intelligence</span><span>Vietnamese SMS · AI Security</span></div>
      <div className="production-art"><SignalArtwork paused={paused} /><span className="production-art-caption">Signal Field / interactive illustration</span></div>
      <div className="production-hero-copy"><m.h1 id="home-title" initial={reduced ? false : { opacity: .6, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.cinematic, ease: motionTokens.easing.out }}>Read closely.<br /><span>Know more.</span></m.h1>
        <p className="production-hero-description">One message can say a lot.<br />Look at its words and its context in two separate ways, using AI.</p>
        <div className="production-hero-actions"><Link className="button hero-check" to="/check">Check a suspicious message</Link><Link className="button prototype-cta" to="/scanner">Open the full scanner<ArrowUpRight size={19} aria-hidden="true" /></Link><Link className="hero-research-link" to="/research">The research behind it<ArrowUpRight size={16} aria-hidden="true" /></Link></div>
        {serverOff && <p className="hero-readiness" role="status">The analysis server is off. Please try again later.</p>}
      </div>
      <div className="production-hero-bottom"><a href="#read-between">Look closer at a message<ArrowDown size={16} aria-hidden="true" /></a><button className="hero-pause" type="button" aria-label={paused ? 'Resume motion' : 'Pause motion'} aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}<span>{paused ? 'Resume' : 'Pause'}</span></button></div>
    </Container>
  </section>
}

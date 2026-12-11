import { Link } from 'react-router'
import { ArrowUpRight, ArrowRight } from 'lucide-react'
import { Container } from '../components/ui/Primitives'
import { Reveal } from '../components/motion/Reveal'
import { SignalField } from '../components/hero/SignalField'
import { MessageStudy, HomeJourney } from '../features/home/HomeStory'
import { useEngineList } from '../features/home/useEngineList'
import './home.css'

export function Home() {
  const engines = useEngineList()
  const off = (id: string) => engines !== undefined && !engines.some(engine => engine.engine_id === id && engine.ready)
  return <div className="home-page" lang="en"><SignalField serverOff={off('smishx-agent')} />
    <section id="read-between" className="home-problem home-section" aria-labelledby="problem-title">
      <Container><div className="problem-layout"><div className="problem-copy"><p className="home-label">Pause for a moment</p><Reveal section><h2 id="problem-title">A short message.<br />A big question.</h2></Reveal><p>A familiar reminder. An urgent request. A link that needs a second look.</p><p>ViGuard looks at what a text message says and what surrounds it, so you know what to check before you act.</p><a className="home-text-link" href="#two-engines">See the two approaches<ArrowRight size={18} aria-hidden="true" /></a></div><MessageStudy /></div>
        <p className="problem-postscript">Spotting a warning sign is the start.<br /><span>Checking it is the next step.</span></p>
      </Container>
    </section>
    <section id="two-engines" aria-labelledby="engines-title" className="home-engines">
      <Container className="home-section engine-intro"><p className="home-label">Two separate engines</p><div className="home-split-heading"><Reveal section><h2 id="engines-title">Two approaches.<br />One message.</h2></Reveal><p>Each method looks at different information. The two studies keep their own labels, data and testing.</p></div></Container>
      <div className="engine-chapter ml-chapter"><Container className="engine-chapter-grid"><div className="engine-description"><p className="engine-name">ViGuard ML <span>Machine learning</span></p><h3>Read the structure.<br />Find the patterns.</h3><p>A machine learning method that sorts Vietnamese text messages by cleaning the text and picking out its features.</p><Link className="home-text-link" to="/research/viguard">About ViGuard ML<ArrowUpRight size={18} aria-hidden="true" /></Link></div>
        <div className="ml-method" aria-label="Illustration of the ViGuard ML method"><div className="method-caption"><span>Text → features → label</span><span>Method illustration</span></div><div className="ml-input"><span className="method-tag">Vietnamese SMS</span><p>Every message has<br />its own structure.</p><div className="text-segments" aria-hidden="true">{[42, 70, 26, 58, 38, 80, 24, 52, 68, 32, 48, 72].map((width, i) => <span key={i} style={{ width }} />)}</div></div><div className="feature-bridge" aria-hidden="true"><span /><span /><span /><span /><span /></div><div className="ml-labels"><span>ViGuard labels</span><div><span>Safe</span><span>Advertisement</span><span>Scam</span></div></div></div>
      </Container></div>
      <div className="engine-chapter agent-chapter" data-theme="dark"><Container className="engine-chapter-grid"><div className="agent-method" aria-label="Illustration of the SmishX Agent approach"><div className="method-caption"><span>Context & reasoning</span><span>Concept diagram</span></div><div className="agent-map"><div className="agent-source">Message<span>The text to look into</span></div><div className="agent-branches"><div>Context<span>What is it asking for?</span></div><div>Sources<span>What can be checked?</span></div></div><div className="agent-explanation">Explanation with sources<span>With its scope and limits</span></div></div><p>This is not real evidence or a real record of a check.</p></div>
        <div className="engine-description"><p className="engine-name">SmishX Agent <span>LLM-based agents</span></p><h3>Follow the context.<br />Understand the reason.</h3><p>Research that uses AI language model agents to study the context, gather related facts and explain the risk of a scam.</p><Link className="home-text-link" to="/research/lab03">Read the Lab03 research<ArrowUpRight size={18} aria-hidden="true" /></Link></div>
      </Container><Container><p className="engine-readiness">{off('viguard-ml') && 'ViGuard ML is not available yet. '}The diagrams show each method. They are not results.</p></Container></div>
    </section>
    <HomeJourney />
    <section className="home-research home-section" aria-labelledby="research-title"><Container><div className="research-heading"><p className="home-label">Science behind intelligence</p><Reveal section><h2 id="research-title">Clear methods.<br />Results you can check.</h2></Reveal><p>One site for two separate research projects, from the question and the method to results that can be repeated.</p></div><div className="research-index">
      <Link to="/research/viguard" className="research-entry"><span className="research-project">ViGuard</span><div><h3>Sorting Vietnamese SMS</h3><p>Data, features, testing and error review for the machine learning method.</p></div><ArrowUpRight aria-hidden="true" size={24} /></Link>
      <Link to="/research/lab03" className="research-entry"><span className="research-project">Lab03</span><div><h3>LLM-based agents & phishing</h3><p>The original paper, our repeat of its method and tests on a new dataset.</p></div><ArrowUpRight aria-hidden="true" size={24} /></Link>
      <div className="research-note"><span>Results need a source.</span><p>ViGuard results are not published yet. Numbers from the original paper do not replace our own results.</p></div>
    </div></Container></section>
    <section className="home-conclusion" data-theme="dark" aria-labelledby="conclusion-title"><Container><p className="home-label">Before you tap a link, take another look.</p><div className="conclusion-content"><h2 id="conclusion-title">Do not rush.<br />Read it closely.</h2><div><Link className="button" to="/scanner">Open Scanner<ArrowUpRight size={20} aria-hidden="true" /></Link></div></div><div className="conclusion-note"><span>Understand the words. Check the context. You decide.</span><p>Do not enter one-time codes or private details when testing. AI can help, but you still need to check.</p></div></Container></section>
  </div>
}

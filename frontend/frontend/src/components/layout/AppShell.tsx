import { PageTransition } from '../motion/Patterns'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Menu, ScanLine, X } from 'lucide-react'
import { Container } from '../ui/Primitives'
import './shell.css'
import { FooterEngines } from './FooterEngines'
import type { EngineStatus } from './FooterEngines'

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [scannerEngines, setScannerEngines] = useState<EngineStatus | null>(null)
  const menuButton = useRef<HTMLButtonElement>(null); const header = useRef<HTMLElement>(null)
  const location = useLocation(); const main = useRef<HTMLElement>(null); const previousPath = useRef(location.pathname)
  const links = [['/', 'Home'], ['/scanner', 'Scanner'], ['/investigation', 'Investigation'], ['/research', 'Research']]
  useEffect(() => {
    if (!menuOpen) return
    const outside = (event: PointerEvent) => { if (!header.current?.contains(event.target as Node)) setMenuOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMenuOpen(false); menuButton.current?.focus() } }
    const desktop = matchMedia('(min-width:781px)'); const resize = () => setMenuOpen(false)
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape); desktop.addEventListener('change', resize)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); desktop.removeEventListener('change', resize) }
  }, [menuOpen])
  useEffect(() => {
    if (previousPath.current === location.pathname) return
    previousPath.current = location.pathname
    main.current?.focus({ preventScroll: true }); window.scrollTo(0, 0)
  }, [location.pathname])
  return <><a className="skip-link" href="#main" lang="en">Skip to main content</a>
    <header ref={header} className="site-header" data-theme="dark" lang="en"><Container className="nav-row">
      <NavLink className="brandmark" to="/" aria-label="ViGuard — Home" onClick={() => setMenuOpen(false)}><ScanLine size={24} aria-hidden="true" />ViGuard.</NavLink>
      <nav className="nav-links desktop-navigation" aria-label="Main navigation">{links.map(([to, label]) => <NavLink key={to} className="nav-link" to={to} end={to === '/'}>{label}</NavLink>)}</nav>
      <button ref={menuButton} className="mobile-menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="mobile-navigation" onClick={() => setMenuOpen(value => !value)}>Menu{menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}</button>
    </Container><Container hidden={!menuOpen}><nav id="mobile-navigation" className="mobile-navigation" aria-label="Mobile navigation">{links.map(([to, label]) => <NavLink key={to} className="nav-link" to={to} end={to === '/'} onClick={() => { setMenuOpen(false); if (to === location.pathname) main.current?.focus({ preventScroll: true }) }}>{label}</NavLink>)}</nav></Container></header>
    <main id="main" tabIndex={-1} ref={main}><PageTransition key={location.pathname}><Outlet context={setScannerEngines} /></PageTransition></main>
    <footer className="site-footer" data-theme="dark" lang="en"><Container className="footer-main"><div><Link className="footer-signature" to="/" aria-label="ViGuard Intelligence — Home">ViGuard.</Link><p>An AI security site.<br />Two separate research projects.</p></div><nav className="footer-navigation" aria-label="Footer links"><Link to="/scanner">SMS scanner</Link><Link to="/research">Research</Link><Link to="/investigation">Investigation</Link><a href="/#read-between">Our approach</a></nav></Container><Container className="footer-row"><span>ViGuard Intelligence / Research-backed AI Security</span><span>Development version{scannerEngines && <> · <FooterEngines value={scannerEngines} /></>}</span></Container></footer>
  </>
}

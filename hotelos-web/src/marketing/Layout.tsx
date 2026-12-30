import { Suspense, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Menu, X } from 'lucide-react';
import { brand } from '../lib/brand';
import { useSession } from '../lib/hooks';
import { DemoLink, useHasDemo } from './DemoLink';
import './marketing.css';

const Mark = () => <img src="/favicon.svg" alt="" width={28} height={28} />;

export default function MarketingLayout() {
  const { pathname, hash } = useLocation();
  const session = useSession(); const demo = useHasDemo();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); else window.scrollTo(0, 0);
  }, [pathname, hash]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); document.getElementById('mk-menu-button')?.focus(); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const signIn = session ? <Link to={session.user.role === 'guest' ? '/stay' : '/app'}>Open {brand.name}</Link> : <Link to="/sign-in">Sign in</Link>;
  const links = <><Link to="/#people">What it does</Link><Link to="/#pilot">How a pilot works</Link><NavLink to="/pricing">Pricing</NavLink><NavLink to="/security">Security</NavLink></>;
  return (
    <div className="mk">
      <a className="mk-skip" href="#main">Skip to content</a>
      <header className="mk-head"><div className="mk-wrap">
        <Link to="/" className="mk-logo"><Mark />{brand.name}</Link>
        <nav className="mk-nav" aria-label="Main">{links}</nav>
        <div className="mk-head__end"><span className="mk-signin">{signIn}</span><DemoLink className="mk-btn-light" />
          <button type="button" id="mk-menu-button" className="mk-menu" aria-expanded={open} aria-controls="mk-menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button></div>
        <nav id="mk-menu" className="mk-drop" aria-label="Menu" hidden={!open} onClick={() => setOpen(false)}>{links}<Link to="/demo">Book a walkthrough</Link>{signIn}</nav>
      </div></header>
      <main id="main" tabIndex={-1}><Suspense fallback={<div className="mk-wait" />}><Outlet /></Suspense></main>
      <footer className="mk-foot"><div className="mk-wrap">
        <div><Link to="/" className="mk-logo"><Mark />{brand.name}</Link><p>One system for guest requests, housekeeping, maintenance and management across a hotel group.</p></div>
        <nav aria-label="Footer">{demo && <Link to="/sign-in">Live demo</Link>}<Link to="/demo">Book a walkthrough</Link><NavLink to="/pricing">Pricing</NavLink><NavLink to="/security">Security</NavLink><NavLink to="/privacy">Privacy</NavLink><Link to="/sign-in?as=guest">Guest sign in</Link></nav>
        {brand.contactEmail && <p><a href={`mailto:${brand.contactEmail}`}>{brand.contactEmail}</a></p>}
      </div></footer>
    </div>
  );
}

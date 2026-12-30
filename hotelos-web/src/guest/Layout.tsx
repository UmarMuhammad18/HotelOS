import { Suspense, useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { BellRing, CircleUserRound, Gift, KeyRound, MessageCircle, ReceiptText } from 'lucide-react';
import { Skeleton } from '../ui';
import { useLive, useProperty } from '../lib/hooks';
import manifest from './guest.webmanifest?url&no-inline';
import { captureInstall } from './install';
import { useStay } from './shared';
import './guest.css';

/** The guest app installs as its own page, opening on the stay instead of the staff app. */
function useGuestPage() {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]'); const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const was = { href: link?.getAttribute('href'), theme: theme?.content, title: document.title };
    link?.setAttribute('href', manifest); if (theme) theme.content = '#4a0c22'; document.title = 'Your stay';
    const stop = captureInstall();
    return () => { stop(); if (was.href) link?.setAttribute('href', was.href); if (theme && was.theme) theme.content = was.theme; document.title = was.title; };
  }, []);
}
const tabs = [
  { to: '/stay', label: 'Stay', Icon: KeyRound }, { to: '/stay/requests', label: 'Requests', Icon: BellRing }, { to: '/stay/messages', label: 'Messages', Icon: MessageCircle },
  { to: '/stay/offers', label: 'Offers', Icon: Gift }, { to: '/stay/bill', label: 'Bill', Icon: ReceiptText },
];

export default function GuestLayout() {
  const lost = useLive(); useGuestPage();
  const home = useStay().data; const known = useProperty(); const property = home?.property ?? known; const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const count: Record<string, [number, string]> = { '/stay/requests': [home?.activeRequests ?? 0, 'in progress'], '/stay/messages': [home?.unreadMessages ?? 0, 'unread'] };
  return (
    <div className="g">
      <a className="g-skip" href="#main">Skip to content</a>
      <header className="g-top"><div><Link to="/stay" className="g-top__name">{property?.name ?? 'Your stay'}</Link><NavLink to="/stay/details" className="g-top__me"><CircleUserRound size={20} aria-hidden="true" />Your details</NavLink></div></header>
      <div role="status" className="g-lost">{lost && <p className="g-note">Can't reach the hotel right now. What you see may be out of date. Trying again.</p>}</div>
      <main id="main" tabIndex={-1} className="g-main"><Suspense fallback={<Skeleton height={120} count={3} />}><Outlet /></Suspense></main>
      <nav className="g-tabs" aria-label="Your stay"><div>{tabs.map(({ to, label, Icon }) => { const [n, what] = count[to] ?? [0, '']; return (
        <NavLink key={to} to={to} end={to === '/stay'}><span className="g-tabs__icon"><Icon size={22} aria-hidden="true" />{n > 0 && <b><span aria-hidden="true">{n > 9 ? '9+' : n}</span></b>}</span>{label}{n > 0 && <span className="sr-only">, {n} {what}</span>}</NavLink>); })}</div></nav>
    </div>
  );
}

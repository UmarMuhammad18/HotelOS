import { StrictMode, Suspense, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource/young-serif';
import './styles/tokens.css';
import './styles/base.css';
import { page, Recover } from './app/Recover';
import { Skeleton, Toaster } from './ui';
import { queryClient, useSession } from './lib/hooks';
import type { Role } from './lib/types';

const p = {
  MLayout: page(() => import('./marketing/Layout')), Home: page(() => import('./marketing/Home')), Pricing: page(() => import('./marketing/Pricing')),
  Demo: page(() => import('./marketing/Demo')), Security: page(() => import('./marketing/Security')), Privacy: page(() => import('./marketing/Privacy')),
  NotFound: page(() => import('./marketing/NotFound')), SignIn: page(() => import('./auth/SignIn')), Shell: page(() => import('./app/Shell')),
  Today: page(() => import('./staff/Today')), Rooms: page(() => import('./staff/Rooms')), Tasks: page(() => import('./staff/Tasks')),
  Guests: page(() => import('./staff/Guests')), GuestPage: page(() => import('./staff/GuestPage')), Inbox: page(() => import('./staff/Inbox')), Handover: page(() => import('./staff/Handover')),
  Portfolio: page(() => import('./manage/Portfolio')), Insights: page(() => import('./manage/Insights')), Revenue: page(() => import('./manage/Revenue')),
  Reviews: page(() => import('./manage/Reviews')), Team: page(() => import('./manage/Team')), Settings: page(() => import('./manage/Settings')), Audit: page(() => import('./manage/Audit')),
  GLayout: page(() => import('./guest/Layout')), GHome: page(() => import('./guest/Home')), GRequests: page(() => import('./guest/Requests')),
  GMessages: page(() => import('./guest/Messages')), GBill: page(() => import('./guest/Bill')), GOffers: page(() => import('./guest/Offers')), GStay: page(() => import('./guest/Stay')),
};

/** Once someone is in, fetch the rest of their pages quietly, so moving around keeps working when the wifi does not. */
const mine = (role: Role) => (Object.keys(p) as (keyof typeof p)[]).filter((k) => (role === 'guest' ? /^G[A-Z]/.test(k) : /^(Today|Rooms|Tasks|Guests|GuestPage|Inbox|Handover)$/.test(k) || (role !== 'staff' && /^(Insights|Revenue|Reviews|Team|Audit)$/.test(k)) || (role === 'admin' && /^(Portfolio|Settings)$/.test(k))));
function usePagesReady(role?: Role) {
  useEffect(() => {
    if (!role) return;
    const t = setTimeout(() => mine(role).forEach((k) => { p[k].load().catch(() => {}); }), 2000);
    return () => clearTimeout(t);
  }, [role]);
}
function Allow({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const s = useSession(); const loc = useLocation(); usePagesReady(s?.user.role);
  if (!s) return <Navigate to={`/sign-in${roles.includes('guest') ? '?as=guest' : ''}`} state={{ from: loc.pathname + loc.search }} replace />;
  if (!roles.includes(s.user.role)) return <Navigate to={s.user.role === 'guest' ? '/stay' : '/app'} replace />;
  return children;
}
const staff: Role[] = ['staff', 'manager', 'admin']; const mgmt: Role[] = ['manager', 'admin'];

createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queryClient}><BrowserRouter><Recover><Suspense fallback={<div style={{ padding: 24 }}><Skeleton height={320} /></div>}>
    <Routes>
      <Route element={<p.MLayout />}>
        <Route index element={<p.Home />} /><Route path="pricing" element={<p.Pricing />} /><Route path="demo" element={<p.Demo />} />
        <Route path="security" element={<p.Security />} /><Route path="*" element={<p.NotFound />} /><Route path="privacy" element={<p.Privacy />} />
      </Route>
      <Route path="sign-in" element={<p.SignIn />} />
      <Route path="app" element={<Allow roles={staff}><p.Shell /></Allow>}>
        <Route index element={<p.Today />} /><Route path="rooms" element={<p.Rooms />} /><Route path="tasks" element={<p.Tasks />} />
        <Route path="guests" element={<p.Guests />} /><Route path="guests/:id" element={<p.GuestPage />} />
        <Route path="inbox" element={<p.Inbox />} /><Route path="inbox/:stayId" element={<p.Inbox />} /><Route path="handover" element={<p.Handover />} />
        <Route path="insights" element={<Allow roles={mgmt}><p.Insights /></Allow>} /><Route path="revenue" element={<Allow roles={mgmt}><p.Revenue /></Allow>} />
        <Route path="reviews" element={<Allow roles={mgmt}><p.Reviews /></Allow>} /><Route path="team" element={<Allow roles={mgmt}><p.Team /></Allow>} />
        <Route path="audit" element={<Allow roles={mgmt}><p.Audit /></Allow>} />
        <Route path="portfolio" element={<Allow roles={['admin']}><p.Portfolio /></Allow>} /><Route path="settings" element={<Allow roles={['admin']}><p.Settings /></Allow>} />
      </Route>
      <Route path="stay" element={<Allow roles={['guest']}><p.GLayout /></Allow>}>
        <Route index element={<p.GHome />} /><Route path="requests" element={<p.GRequests />} /><Route path="messages" element={<p.GMessages />} />
        <Route path="bill" element={<p.GBill />} /><Route path="offers" element={<p.GOffers />} /><Route path="details" element={<p.GStay />} />
      </Route>
    </Routes></Suspense></Recover><Toaster /></BrowserRouter></QueryClientProvider></StrictMode>,
);

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown, Menu, Search, Siren } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { getSession, setSession } from '../lib/api';
import { brand } from '../lib/brand';
import { departmentLabel } from '../lib/format';
import { selectProperty, signOut, useApi, useConfig, useLive, useProperty, useSession } from '../lib/hooks';
import type { Overview, Property, User } from '../lib/types';
import { Button, Dialog, Segmented, toast, Mark } from '../ui';
import { RoomSheet } from '../staff/RoomSheet';
import { TaskSheet } from '../staff/TaskSheet';
import { useSheets } from '../staff/sheets';
import { initials } from '../staff/bits';
import { Command } from './Command';
import { EmergencyDialog } from './Emergency';
import { navFor, sectionOf, type NavItem } from './nav';
import { Notifications } from './Notifications';
import { ForcedPassword, PasswordForm } from './Password';
import { Popover } from './Popover';
import { getTheme, setTheme, watchTheme, type Theme } from './theme';
import './shell.css';

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const roleLabel = { admin: 'Administrator', manager: 'Manager', staff: 'Team member', guest: 'Guest' };

export default function Shell() {
  const s = useSession();
  useEffect(watchTheme, []);
  if (!s) return null;
  return s.user.mustChangePassword ? <ForcedPassword name={s.user.name} /> : <Frame user={s.user} />;
}

function Frame({ user }: { user: User }) {
  const property = useProperty();
  const location = useLocation();
  const { roomId, taskId, openTask, closeRoom, closeTask } = useSheets();
  const [panel, setPanel] = useState<'command' | 'emergency' | 'more' | 'password' | null>(null);
  // A dialog reports its close a moment later, when another may already be open. Only close the one that asked.
  const shut = (which: typeof panel) => () => setPanel((p) => (p === which ? null : p));
  const overview = useApi<Overview>('/overview');
  const demo = useConfig().data?.demoMode;
  const nav = navFor(user.role);
  const here = sectionOf(location.pathname, nav);
  const unread = overview.data?.unreadMessages ?? 0;
  const urgent = (overview.data?.needsAttention ?? []).filter((t) => t.priority === 'emergency' && t.status !== 'done' && t.status !== 'cancelled');
  useFreshSession();

  // useLive keeps the first callback it is given, so route it through a ref.
  const open = useRef(openTask);
  open.current = openTask;
  const lost = useLive((e) => {
    if (e.type === 'task.created' && e.task.priority === 'emergency')
      toast(`Emergency${e.task.roomNumber ? ` in room ${e.task.roomNumber}` : ''}: ${e.task.title}`, { label: 'Open', run: () => open.current(e.task.id) });
  });

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPanel((p) => (p === 'command' ? null : 'command')); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  useEffect(() => { document.title = [here?.label, property?.name, brand.name].filter(Boolean).join(' | '); }, [here?.label, property?.name]);
  const main = useRef<HTMLElement>(null);
  const path = useRef(location.pathname);
  useEffect(() => { if (path.current !== location.pathname) { path.current = location.pathname; main.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); } }, [location.pathname]);

  const item = (n: NavItem, onClick?: () => void) => (
    <NavLink key={n.to} to={n.to} end={n.to === '/app'} className="nav__item" onClick={onClick}>
      <n.icon size={20} aria-hidden /><span>{n.label}</span>
      {n.to === '/app/inbox' && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread}</span>}
    </NavLink>
  );
  const group = (g: NavItem['group'], label: string, onClick?: () => void) => {
    const list = nav.filter((n) => n.group === g);
    return list.length > 0 && <div className="nav__group" role="group" aria-label={label}>{list.map((n) => item(n, onClick))}</div>;
  };
  const tabs = ['/app', '/app/rooms', '/app/tasks', '/app/inbox'].map((to) => nav.find((n) => n.to === to)!);
  const inMore = here && !tabs.includes(here);
  const emergency = () => setPanel('emergency');

  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side">
        <Link to="/app" className="side__brand"><Mark size={24} />{brand.name}</Link>
        <PropertySwitch property={property} />
        <nav aria-label="Main" className="nav">{group('floor', 'Running the hotel')}{group('manage', 'Management')}{group('admin', 'Administration')}</nav>
        {demo && <p className="side__demo">Demo data. Nothing here is a real guest.</p>}
      </aside>

      <header className="top">
        <div className="top__property"><PropertySwitch property={property} />{demo && <span className="top__demo">Demo<span className="top__demo-more"> data</span></span>}</div>
        <button type="button" className="top__search" onClick={() => setPanel('command')}><Search size={18} aria-hidden /><span>Search or ask HotelOS</span><kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd></button>
        <div className="top__tools">
          <button type="button" className="top__emergency" onClick={emergency}><Siren size={18} aria-hidden /><span>Report emergency</span></button>
          <Notifications />
          <Account user={user} onPassword={() => setPanel('password')} />
        </div>
      </header>

      <main id="main" className="main" ref={main} tabIndex={-1}>
        <div role="status">{lost && <p className="lost">Can't reach HotelOS. What you see may be out of date. Trying again.</p>}</div>
        {urgent.length > 0 && <div className="alarm" role="alert"><Siren size={20} aria-hidden />
          <p><b>{urgent[0].roomNumber ? `Emergency in room ${urgent[0].roomNumber}` : 'Emergency'}</b> {urgent[0].title}{urgent.length > 1 && `, and ${urgent.length - 1} more`}</p>
          <Button size="sm" onClick={() => openTask(urgent[0].id)}>Open</Button></div>}
        <Outlet />
      </main>

      <nav className="tabs" aria-label="Main">
        {tabs.map((n) => item(n))}
        <button type="button" className={`nav__item${inMore ? ' active' : ''}`} onClick={() => setPanel('more')}><Menu size={20} aria-hidden /><span>More</span></button>
      </nav>

      <Dialog open={panel === 'more'} onClose={shut('more')} title="More" sheet>
        <nav aria-label="More pages" className="more">{nav.filter((n) => !tabs.includes(n)).map((n) => item(n, shut('more')))}</nav>
        <Button variant="danger" onClick={emergency}><Siren size={18} aria-hidden />Report emergency</Button>
      </Dialog>
      <Command open={panel === 'command'} onClose={shut('command')} />
      <EmergencyDialog open={panel === 'emergency'} onClose={shut('emergency')} />
      <Dialog open={panel === 'password'} onClose={shut('password')} title="Change password"><PasswordForm onDone={shut('password')} /></Dialog>
      <RoomSheet id={taskId ? null : roomId} onClose={closeRoom} />
      <TaskSheet id={taskId} onClose={closeTask} />
    </div>
  );
}

/** Picks up role, property and name changes made since sign-in. */
function useFreshSession() {
  const me = useApi<{ user: User; properties: Property[] }>('/me');
  useEffect(() => {
    const s = getSession();
    if (!s || !me.data || s.user.id !== me.data.user.id) return;
    const { user, properties } = me.data;
    if (JSON.stringify([s.user, s.properties]) === JSON.stringify([user, properties])) return;
    setSession({ ...s, user, properties, propertyId: properties.some((p) => p.id === s.propertyId) ? s.propertyId : properties[0]?.id ?? null });
  }, [me.data]);
}

function PropertySwitch({ property }: { property: Property | null }) {
  const list = useSession()?.properties ?? [];
  const navigate = useNavigate();
  const { pathname } = useLocation();
  if (!property) return null;
  const name = <span className="prop__name"><b>{property.name}</b>{" "}<small>{property.roomCount} rooms, {property.city}</small></span>;
  if (list.length < 2) return <div className="prop">{name}</div>;
  return (
    <Popover label={`${property.name} ${property.roomCount} rooms, ${property.city}. Change hotel`} className="prop" align="start" button={<>{name}<ChevronsUpDown size={16} aria-hidden /></>}>
      {(close) => <ul className="menu">{list.map((p) => <li key={p.id}><button type="button" aria-current={p.id === property.id || undefined} onClick={() => {
        close();
        if (p.id === property.id) return;
        // Anything open belongs to the old hotel, so go back to the section it came from.
        navigate(pathname.split('/').slice(0, 3).join('/'));
        selectProperty(p.id);
      }}><span><b>{p.name}</b><small>{p.city}</small></span>{p.id === property.id && <Check size={18} aria-hidden />}</button></li>)}</ul>}
    </Popover>
  );
}

function Account({ user, onPassword }: { user: User; onPassword: () => void }) {
  const [theme, setT] = useState<Theme>(getTheme);
  const navigate = useNavigate();
  return (
    <Popover label={`Your account, ${initials(user.name)}`} className="top__me" button={<span aria-hidden>{initials(user.name)}</span>}>
      {(close) => (
        <div className="account">
          <div><b>{user.name}</b><small>{user.department ? departmentLabel[user.department] : roleLabel[user.role]}</small>{user.email && <small>{user.email}</small>}</div>
          <div className="stack stack--tight"><span className="field__label">Appearance</span>
            <Segmented label="Appearance" value={theme} onChange={(t) => { setTheme(t); setT(t); }} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }, { value: 'system', label: 'System' }]} /></div>
          <Button block onClick={() => { close(); onPassword(); }}>Change password</Button>
          <Button block onClick={() => { signOut(); navigate('/sign-in'); }}>Sign out</Button>
        </div>
      )}
    </Popover>
  );
}

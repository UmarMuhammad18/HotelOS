import { useEffect, useId, useRef, useState, cloneElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode, type Ref } from 'react';
import { Link } from 'react-router';
import { X } from 'lucide-react';
import type { Room } from '../lib/types';
import './ui.css';

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger';
type Size = 'sm' | 'md' | 'lg';
const cls = (...p: (string | false | null | undefined)[]) => p.filter(Boolean).join(' ');

export function Button({ variant = 'secondary', size = 'md', busy, icon, block, className, children, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement>; variant?: Variant; size?: Size; busy?: boolean; icon?: boolean; block?: boolean }) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined}
      className={cls('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, icon && 'btn--icon', block && 'btn--block', className)}>
      {children}
    </button>
  );
}
export function ButtonLink({ to, variant = 'secondary', size = 'md', className, children }: { to: string; variant?: Variant; size?: Size; className?: string; children: ReactNode }) {
  return <Link to={to} className={cls('btn', `btn--${variant}`, size !== 'md' && `btn--${size}`, className)}>{children}</Link>;
}

/** Wraps one input/select/textarea and wires its label, hint and error. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactElement<Record<string, unknown>> }) {
  const id = useId();
  const described = [hint && `${id}-h`, error && `${id}-e`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>{label}</label>
      {cloneElement(children, { id, className: cls('input', children.props.className as string), 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}
      {hint && <span className="field__hint" id={`${id}-h`}>{hint}</span>}
      {error && <span className="field__error" id={`${id}-e`} role="alert">{error}</span>}
    </div>
  );
}

/** The H-shaped mark, matching the favicon. */
export function Mark({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="var(--claret)" /><g fill="var(--blush)"><rect x="7" y="6" width="4.5" height="20" /><rect x="20.5" y="6" width="4.5" height="20" /><rect x="13.75" y="13.75" width="4.5" height="4.5" /></g></svg>;
}
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return <header className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="page-head__actions">{children}</div>}</header>;
}
export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cls('panel', className)}>{title && <div className="panel__head"><h2>{title}</h2>{action}</div>}<div className="panel__body" style={title ? undefined : { paddingTop: 16 }}>{children}</div></section>;
}
export type Tone = 'idle' | 'ok' | 'warn' | 'bad' | 'info' | 'brand';
export function Tag({ tone = 'idle', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cls('tag', tone !== 'idle' && `tag--${tone}`)}>{children}</span>;
}
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <div className="segmented" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
export function Dialog({ open, onClose, title, sheet, children }: { open: boolean; onClose: () => void; title: string; sheet?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={cls('dialog', sheet && 'dialog--sheet')} aria-labelledby={id} onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      {open && <><div className="dialog__head"><h2 id={id}>{title}</h2><Button variant="quiet" icon size="sm" aria-label="Close" onClick={onClose}><X size={18} /></Button></div><div className="dialog__body">{children}</div></>}
    </dialog>
  );
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}
export function Skeleton({ height = 80, count = 1 }: { height?: number; count?: number }) {
  return <div role="status" aria-label="Loading" style={{ display: 'grid', gap: 8 }}>{Array.from({ length: count }, (_, i) => <div key={i} className="skeleton" style={{ height }} />)}</div>;
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return <Empty title="This didn't load" action={retry && <Button onClick={retry}>Try again</Button>}>{error instanceof Error ? error.message : 'Check your connection and try again.'}</Empty>;
}

type ToastItem = { id: number; text: string; bad?: boolean; action?: { label: string; run: () => void } };
let push: (t: Omit<ToastItem, 'id'>) => void = () => {};
/** toast('Task created') or toast.error('...'). An action can offer undo. */
export const toast = Object.assign((text: string, action?: ToastItem['action']) => push({ text, action }), { error: (e: unknown) => push({ text: e instanceof Error ? e.message : String(e), bad: true }) });
export function Toaster() {
  const [items, set] = useState<ToastItem[]>([]);
  const box = useRef<HTMLDivElement>(null);
  // Re-showing the popover lifts it above any dialog opened since.
  useEffect(() => { const el = box.current; if (!el?.showPopover) return; if (el.matches(':popover-open')) el.hidePopover(); if (items.length) el.showPopover(); }, [items]);
  useEffect(() => {
    push = (t) => { const id = Date.now() + Math.random(); set((s) => [...s.slice(-2), { ...t, id }]); setTimeout(() => set((s) => s.filter((x) => x.id !== id)), t.action || t.bad ? 7000 : 4000); };
    return () => { push = () => {}; };
  }, []);
  return <div ref={box} popover="manual" className="toasts" role="status" aria-live="polite">{items.map((t) => <div key={t.id} className={cls('toast', t.bad && 'toast--bad')}><span>{t.text}</span>{t.action && <button onClick={() => { t.action!.run(); set((s) => s.filter((x) => x.id !== t.id)); }}>{t.action.label}</button>}</div>)}</div>;
}

export type RoomState = 'ready' | 'occupied' | 'dirty' | 'cleaning' | 'ooo';
export const roomState = (r: Pick<Room, 'occupied' | 'housekeeping' | 'outOfOrder'>): RoomState =>
  r.outOfOrder ? 'ooo' : r.housekeeping === 'cleaning' ? 'cleaning' : r.occupied ? 'occupied' : r.housekeeping === 'dirty' ? 'dirty' : 'ready';
export const roomStateLabel: Record<RoomState, string> = { ready: 'Ready', occupied: 'Occupied', dirty: 'Needs cleaning', cleaning: 'Being cleaned', ooo: 'Out of order' };
type RackRoom = Pick<Room, 'id' | 'number' | 'floor' | 'occupied' | 'housekeeping' | 'outOfOrder' | 'openTasks'>;
/** The key rack. Top floor first. */
export function Rack({ rooms, onSelect, keySize }: { rooms: RackRoom[]; onSelect?: (id: string) => void; keySize?: number }) {
  const floors = [...new Set(rooms.map((r) => r.floor))].sort((a, b) => b - a);
  return (
    <div className="rack" style={keySize ? ({ '--key': `${keySize}px` } as React.CSSProperties) : undefined}>
      {floors.map((f) => (
        <div className="rack__floor" key={f}><span aria-label={`Floor ${f}`}>{f}</span><div className="rack__rooms">
          {rooms.filter((r) => r.floor === f).sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map((r) => {
            const s = roomState(r);
            return <button key={r.id} type="button" className="key" data-state={s} onClick={() => onSelect?.(r.id)}
              aria-label={`Room ${r.number}, ${roomStateLabel[s].toLowerCase()}${r.openTasks ? `, ${r.openTasks} open ${r.openTasks === 1 ? 'task' : 'tasks'}` : ''}`}>{r.number}{r.openTasks > 0 && <span className="key__count" data-count={r.openTasks} />}</button>;
          })}
        </div></div>
      ))}
    </div>
  );
}
export function RackLegend() {
  const v: Record<RoomState, string> = { ready: 'ready', occupied: 'occupied', dirty: 'dirty', cleaning: 'cleaning', ooo: 'ooo' };
  return <div className="rack-legend">{(Object.keys(v) as RoomState[]).map((s) => <span key={s}><i style={{ '--k': `var(--room-${v[s]})` } as React.CSSProperties} />{roomStateLabel[s]}</span>)}</div>;
}

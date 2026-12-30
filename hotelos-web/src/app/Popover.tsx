import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button that opens a small panel. Closes on Escape, outside press, or when `close` is called. */
export function Popover({ label, button, className, align = 'end', children }:
  { label: string; button: ReactNode; className?: string; align?: 'start' | 'end'; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', press);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', press); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className="pop" ref={root}>
      <button ref={trigger} type="button" className={className} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={`pop__panel pop__panel--${align}`}>{children(() => { setOpen(false); trigger.current?.focus(); })}</div>}
    </div>
  );
}

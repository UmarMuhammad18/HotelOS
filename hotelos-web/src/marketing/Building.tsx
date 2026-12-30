import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check } from 'lucide-react';
import { Button, Tag } from '../ui';
import { doors, stories, type Story } from './stories';

const FLOORS = [5, 4, 3, 2, 1];
const COLS = 12;
/** Rooms already waiting when the page opens. All even, because phones show the even side of the corridor. */
const waiting: Record<string, string> = { '412': 'ac', '308': 'towels', '204': 'late', '510': 'repeat', '106': 'smoke' };
const no = (f: number, c: number) => `${f}${String(c + 1).padStart(2, '0')}`;
const storyFor = (room: string): Story => stories.find((s) => s.id === waiting[room]) ?? stories[Number(room) % 4];
/** A fixed scatter of lit, dim and curtained windows, so the building looks lived in and never reshuffles. */
const look = (f: number, c: number) => ['dark', 'lit', 'dark', 'drawn', 'lamp', 'dark', 'lit'][(f * 5 + c * 3 + ((f * c) % 4)) % 7];

type Phase = 'ask' | 'sending' | 'job' | 'answered';
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function Building() {
  const [room, setRoom] = useState('412');
  const [story, setStory] = useState<Story>(stories[0]);
  const [phase, setPhase] = useState<Phase>('ask');
  const [wires, setWires] = useState<string[]>([]);
  const facade = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);

  const pick = (r: string, s = storyFor(r)) => { setRoom(r); setStory(s); setPhase('ask'); };

  // The bell wire: out of the window, down the gap between rooms, along the ceiling, into the right door.
  const draw = useCallback(() => {
    const box = facade.current; if (!box) return;
    const o = box.getBoundingClientRect();
    const w = box.querySelector(`[data-room="${room}"] .bld-win`)?.getBoundingClientRect();
    if (!w) return;
    setWires(story.to.flatMap((d) => {
      const b = box.querySelector(`[data-door="${d}"] .bld-bell`)?.getBoundingClientRect(); if (!b) return [];
      const cell = box.querySelector(`[data-room="${room}"]`)!.getBoundingClientRect();
      const x0 = w.right - o.left, y0 = w.top + w.height / 2 - o.top, x1 = cell.right - o.left, x2 = b.left + b.width / 2 - o.left;
      const y1 = box.querySelector('.bld-ground')!.getBoundingClientRect().top - o.top + 7, y2 = b.top - o.top + 2;
      return [`M${x0} ${y0}H${x1}V${y1}H${x2}V${y2}`];
    }));
  }, [room, story]);
  useLayoutEffect(() => {
    draw();
    const ro = new ResizeObserver(draw); if (facade.current) ro.observe(facade.current);
    return () => ro.disconnect();
  }, [draw]);

  useEffect(() => {
    if (phase !== 'sending') return;
    const t = setTimeout(() => setPhase('job'), reduced() ? 0 : 1100);
    return () => clearTimeout(t);
  }, [phase]);
  // The button that was pressed goes away, so hand keyboard focus to the step that replaced it.
  useEffect(() => {
    if (moveFocus.current && (phase === 'job' || phase === 'answered')) { next.current?.focus({ preventScroll: true }); moveFocus.current = false; }
  }, [phase]);

  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => { // Keep the chosen request visible where the row scrolls sideways.
    const box = chips.current, on = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [story]);

  const onKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowUp: [1, 0], ArrowDown: [-1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    const dc = step[1] * (window.matchMedia('(max-width: 699px)').matches ? 2 : 1);
    const f = Math.min(5, Math.max(1, Number(room[0]) + step[0])), c = Number(room.slice(1)) - 1 + dc;
    if (c < 0 || c >= COLS) return;
    const r = no(f, c); pick(r);
    facade.current?.querySelector<HTMLButtonElement>(`[data-room="${r}"]`)?.focus();
  };

  const arrived = phase === 'job' || phase === 'answered';
  const status = { ask: '', sending: 'Sending', job: `${story.team} ${story.to.length > 1 ? 'have' : 'has'} the task: ${story.task}. Reply to room ${room}: ${story.reply}`, answered: story.end }[phase];

  return (
    <div className="bld-stage">
      <div className="bld" data-phase={phase} data-urgent={story.id === 'smoke' || undefined} ref={facade}>
        <div className="bld-roof" aria-hidden="true"><span>Aldermoor</span></div>
        <div className="bld-rooms" role="group" aria-label="Rooms in the example hotel. Use the arrow keys to move between them." onKeyDown={onKeys}>
          {FLOORS.map((f) => Array.from({ length: COLS }, (_, c) => {
            const r = no(f, c), on = r === room;
            return (
              <button key={r} type="button" className="bld-room" data-room={r} data-look={look(f, c)} data-side={c % 2 ? 'even' : 'odd'}
                data-waiting={(waiting[r] && !on) || undefined} aria-pressed={on} tabIndex={on ? 0 : -1}
                aria-label={`Room ${r}${waiting[r] ? `, asking: ${storyFor(r).chip.toLowerCase()}` : ''}`} onClick={() => pick(r)}>
                <span className="bld-win"><i /></span>
                <span className="bld-key">{on && phase === 'answered' ? <Check size={12} strokeWidth={3.5} /> : r}</span>
              </button>
            );
          }))}
        </div>
        <div className="bld-ground">
          {doors.map((d) => <div key={d.id} className="bld-bay" data-door={d.id} data-on={(arrived && story.to.includes(d.id)) || undefined}>
            <span className="bld-bell" /><span className="bld-door" /><span className="bld-label">{d.label}</span>
          </div>)}
        </div>
        <svg className="bld-wires" aria-hidden="true">
          {phase !== 'ask' && wires.map((d) => <g key={`${room}${story.id}${d}`}><path d={d} pathLength={1} className="out" />{phase === 'answered' && <path d={d} pathLength={1} className="back" />}</g>)}
        </svg>
      </div>

      <div className="slip">
        <div className="slip-pick" ref={chips} role="group" aria-label={`What room ${room} asks for`}>
          {stories.map((s) => <button key={s.id} type="button" aria-pressed={s.id === story.id} onClick={() => pick(room, s)}>{s.chip}</button>)}
        </div>
        <div className="slip-steps" data-phase={phase}>
          <section data-step="ask">
            <h2>Room {room} asks</h2>
            <p className="slip-say">{story.message}</p>
            {(phase === 'ask' || phase === 'sending') && <Button variant="primary" busy={phase === 'sending'} onClick={() => { moveFocus.current = true; setPhase('sending'); }}>{phase === 'sending' ? 'Sending' : 'Send the message'}</Button>}
          </section>
          <section data-step="job" data-off={!arrived || undefined} ref={phase === 'job' ? next : undefined} tabIndex={-1}>
            <h2>{arrived ? `${story.team} ${story.to.length > 1 ? 'act' : 'acts'}` : 'A team acts'}</h2>
            {arrived ? <>
              <p className="slip-task"><strong>{story.task}</strong><Tag tone={story.tone}>{story.tag}</Tag></p>
              <p className="slip-note">{story.note}</p>
              {phase === 'job' && <Button variant="primary" onClick={() => { moveFocus.current = true; setPhase('answered'); }}>{story.action}</Button>}
            </> : <p className="slip-note">Send the message and watch which door it reaches.</p>}
          </section>
          <section data-step="answered" data-off={!arrived || undefined} ref={phase === 'answered' ? next : undefined} tabIndex={-1}>
            <h2>The guest hears back</h2>
            {arrived ? <>
              <p className="slip-say slip-say--reply">{story.reply}</p>
              {phase === 'answered' && <><p className="slip-end"><Check size={16} strokeWidth={3} aria-hidden="true" />{story.end}</p>
                <Button variant="quiet" onClick={() => pick(room, story)}>Play it again</Button></>}
            </> : <p className="slip-note">Room {room} gets an answer straight away, and another when the task is done.</p>}
          </section>
        </div>
        <p className="sr-only" role="status">{status}</p>
      </div>
      <p className="bld-cap">An example at Aldermoor, our made-up demo hotel. Press any window to change rooms.</p>
    </div>
  );
}

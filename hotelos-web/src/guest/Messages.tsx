import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { SendHorizontal } from 'lucide-react';
import { Button, Skeleton, toast } from '../ui';
import { api } from '../lib/api';
import { useApi, useSend } from '../lib/hooks';
import { day, time } from '../lib/format';
import type { Message, Task } from '../lib/types';
import { LoadError, Title, useStay } from './shared';

const starters = ['What time is breakfast?', 'Can I have extra pillows?', 'Is there parking nearby?'];

export default function Messages() {
  const h = useStay().data; const q = useApi<Message[]>('/guest/messages'); const qc = useQueryClient(); const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null); const box = useRef<HTMLTextAreaElement>(null); const tz = h?.property.timezone; const hotel = h?.property.name ?? 'the hotel';
  const send = useSend((t: string) => api<{ messages: Message[]; task?: Task }>('/guest/messages', { body: { text: t } }), ['guest']);
  const list = q.data ?? []; const last = list.at(-1)?.id;
  useLayoutEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [last, send.isPending, q.isPending]);
  // Reading the thread clears the unread badge on the tab bar.
  useEffect(() => { if (last) qc.invalidateQueries({ queryKey: ['guest', '/guest/stay'] }); }, [last, qc]);
  useLayoutEffect(() => { const b = box.current; if (b) { b.style.height = 'auto'; b.style.height = `${Math.min(140, b.scrollHeight + 2)}px`; } }, [text]);
  const go = (t: string) => { const v = t.trim(); if (!v || send.isPending) return; setText(''); send.mutate(v, { onError: (e) => { setText(v); toast.error(e); } }); };
  return (
    <div className="g-chat">
      <Title sub={`Our assistant answers first and passes things to the team. People who work at ${hotel} are shown by name.`}>Messages</Title>
      {q.isPending ? <Skeleton height={56} count={4} /> : !q.data ? <LoadError error={q.error} retry={() => q.refetch()} /> : (
        <div className="g-log" role="log" aria-label="Conversation">
          {!list.length && !send.isPending && <div className="g-stack"><p className="g-muted">Nothing here yet. Ask us anything, or start with one of these.</p><div className="g-starters">{starters.map((s) => <Button key={s} onClick={() => go(s)}>{s}</Button>)}</div></div>}
          {list.map((m, i) => { const d = day(m.createdAt, tz); const prev = list[i - 1]; const newDay = !prev || day(prev.createdAt, tz) !== d; const first = newDay || prev.author !== m.author || prev.authorName !== m.authorName; return (
            <div key={m.id} className="g-turn" data-from={m.author}>{newDay && <p className="g-day">{d}</p>}
              {first && <p className="g-who">{m.author === 'guest' ? 'You' : m.author === 'assistant' ? 'HotelOS assistant, automatic reply' : `${m.authorName}, ${hotel}`}</p>}
              <div className="g-bubble"><p>{m.text}</p>{m.taskId && list[i + 1]?.taskId !== m.taskId && <Link to="/stay/requests">See your request</Link>}</div><time className="g-time" dateTime={m.createdAt}>{time(m.createdAt, tz)}</time></div>); })}
          {send.isPending && <div className="g-turn" data-from="guest"><div className="g-bubble" style={{ opacity: .7 }}><p>{send.variables}</p></div><span className="g-time">Sending</span></div>}
        </div>)}
      <div ref={end} className="g-end" />
      <form className="g-compose" onSubmit={(e) => { e.preventDefault(); go(text); }}><div><label className="sr-only" htmlFor="msg">Message</label>
        <textarea ref={box} id="msg" className="input" rows={1} maxLength={2000} placeholder="Write a message" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); go(text); } }} />
        <Button type="submit" variant="primary" icon aria-label="Send" disabled={!text.trim() || send.isPending}><SendHorizontal size={20} /></Button></div></form>
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ListChecks } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { ApiError, api } from '../lib/api';
import { ago, day, statusLabel, time } from '../lib/format';
import { useApi, useProperty, useSend } from '../lib/hooks';
import type { Message, Room, Task, Thread } from '../lib/types';
import { Button, ButtonLink, Empty, ErrorState, PageHead, Skeleton, Tag } from '../ui';
import { GuestName } from './bits';
import { plural, today } from './logic';
import { NewTask } from './NewTask';
import { useSheets } from './sheets';

const asGuest = (t: Thread) => ({ name: t.guestName, vip: t.vip });

export default function Inbox() {
  const { stayId } = useParams();
  const threads = useApi<Thread[]>('/inbox');
  const waiting = threads.data?.filter((t) => t.unread > 0).length ?? 0;
  return (
    <div className="inboxpage" data-open={stayId ? '' : undefined}>
      <PageHead title="Inbox" sub={threads.data ? (waiting ? `${plural(waiting, 'conversation needs', 'conversations need')} a reply.` : 'You are up to date.') : 'Messages from guests.'} />
      <div className="inbox">
        <nav className="inbox__list" aria-label="Conversations">
          {threads.isPending ? <Skeleton height={68} count={6} /> : threads.error ? <ErrorState error={threads.error} retry={() => threads.refetch()} />
            : threads.data.length === 0 ? <Empty title="No messages yet">When a guest writes from their phone, the conversation starts here.</Empty>
              : <ul>{threads.data.map((t) => <li key={t.stayId}><Link to={`/app/inbox/${t.stayId}`} aria-current={t.stayId === stayId ? 'page' : undefined} data-unread={t.unread > 0 || undefined}>
                <span className="row__key" data-none={!t.roomNumber || undefined}>{t.roomNumber ?? '–'}</span>
                <span className="inbox__who"><b><GuestName guest={asGuest(t)} /></b><span>{t.lastMessage ? `${t.lastMessage.author === 'guest' ? '' : t.lastMessage.author === 'assistant' ? 'HotelOS: ' : 'Us: '}${t.lastMessage.text}` : 'No messages yet'}</span></span>
                <span className="inbox__when">{t.lastMessage && <small>{ago(t.lastMessage.createdAt)}</small>}{t.unread > 0 && <span className="count" aria-label={`${t.unread} unread`}>{t.unread}</span>}</span>
              </Link></li>)}</ul>}
        </nav>
        <section className="inbox__thread" aria-label="Conversation">{stayId ? <Conversation key={stayId} stayId={stayId} listed={threads.data?.find((t) => t.stayId === stayId)} /> : <Empty title="Choose a conversation">Messages from guests, replies, and the tasks they led to appear here.</Empty>}</section>
      </div>
    </div>
  );
}

function Conversation({ stayId, listed }: { stayId: string; listed?: Thread }) {
  const chat = useApi<{ thread: Thread; messages: Message[] }>(`/inbox/${stayId}`);
  const rooms = useApi<Room[]>('/rooms');
  const tz = useProperty()?.timezone;
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const send = useSend((t: string) => api<Message>(`/inbox/${stayId}`, { body: { text: t } }), ['inbox']);
  const end = useRef<HTMLDivElement>(null);
  const count = chat.data?.messages.length ?? 0;
  useLayoutEffect(() => { const box = end.current; if (box) box.scrollTop = box.scrollHeight; }, [count]);
  // Opening a conversation marks it read on the server, so refresh the counts that still say otherwise.
  const unread = listed?.unread ?? 0;
  useEffect(() => {
    if (!chat.data || !unread) return;
    qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === '/inbox' });
    qc.invalidateQueries({ queryKey: ['overview'] });
  }, [chat.dataUpdatedAt, unread, chat.data, qc]);

  if (chat.isPending) return <div className="inbox__pad"><Skeleton height={56} count={4} /></div>;
  if (!chat.data) return chat.error instanceof ApiError && chat.error.status === 404 ? <Empty title="This conversation isn't here" action={<ButtonLink to="/app/inbox">Back to inbox</ButtonLink>}>It may belong to another hotel.</Empty> : <ErrorState error={chat.error} retry={() => chat.refetch()} />;
  const { thread, messages } = chat.data;
  const post = () => { const t = text.trim(); if (t && !send.isPending) send.mutate(t, { onSuccess: () => setText('') }); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); post(); } };
  const sorted = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return (
    <>
      <header className="inbox__head">
        <Link className="inbox__back" to="/app/inbox" aria-label="Back to inbox"><ChevronLeft size={22} aria-hidden /></Link>
        <div><h2><Link to={`/app/guests/${thread.guestId}`}><GuestName guest={asGuest(thread)} /></Link></h2><small>{thread.roomNumber ? `Room ${thread.roomNumber}` : 'Not checked in yet'}</small></div>
        <Button size="sm" onClick={() => setAdding(true)}>New task</Button>
      </header>
      <div className="inbox__scroll" ref={end} role="log" aria-label="Messages" tabIndex={0}>
        {sorted.length === 0 && <Empty title="Start the conversation">Your message goes to the guest's HotelOS page.</Empty>}
        {sorted.map((m, i) => {
          const date = today(tz, new Date(m.createdAt));
          const fresh = i === 0 || today(tz, new Date(sorted[i - 1].createdAt)) !== date;
          return <div key={m.id} className="msgwrap">{fresh && <p className="msg__day">{date === today(tz) ? 'Today' : day(m.createdAt, tz)}</p>}
            <div className="msg" data-from={m.author}><p>{m.text}</p><small>{m.author === 'assistant' ? 'HotelOS, automatic reply' : m.authorName}, {time(m.createdAt, tz)}</small></div>
            {m.taskId && <TaskChip id={m.taskId} from={m.author} />}</div>;
        })}
      </div>
      <form className="inbox__compose" onSubmit={(e) => { e.preventDefault(); post(); }}>
        <label className="sr-only" htmlFor="reply">Reply to {thread.guestName}</label>
        <textarea id="reply" className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} placeholder={`Reply to ${thread.guestName.split(' ')[0]}`} />
        <Button type="submit" variant="primary" busy={send.isPending} disabled={!text.trim()}>Send reply</Button>
        {send.error && <p className="field__error" role="alert">{send.error.message}</p>}
      </form>
      <NewTask open={adding} onClose={() => setAdding(false)} seed={{ guestId: thread.guestId, guestName: thread.guestName, roomId: rooms.data?.find((r) => r.number === thread.roomNumber)?.id }} />
    </>
  );
}
/** The job a message turned into. */
function TaskChip({ id, from }: { id: string; from: Message['author'] }) {
  const task = useApi<Task>(`/tasks/${id}`);
  const { openTask } = useSheets();
  if (!task.data) return null;
  return <button type="button" className="msg__task" data-from={from} onClick={() => openTask(id)}><ListChecks size={16} aria-hidden /><span>Task: {task.data.title}</span><Tag tone={task.data.status === 'done' ? 'ok' : 'idle'}>{statusLabel[task.data.status]}</Tag></button>;
}

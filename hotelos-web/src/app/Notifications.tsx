import { Bell, CircleAlert, Info, ListChecks, MessageSquare } from 'lucide-react';
import { useNavigate } from 'react-router';
import { api } from '../lib/api';
import { ago } from '../lib/format';
import { useApi, useSend } from '../lib/hooks';
import type { Notification } from '../lib/types';
import { Button, Empty, ErrorState, Skeleton, toast } from '../ui';
import { Popover } from './Popover';

const icons = { task: ListChecks, message: MessageSquare, alert: CircleAlert, info: Info };

export function Notifications() {
  const list = useApi<Notification[]>('/notifications');
  const read = useSend((ids?: string[]) => api('/notifications/read', { body: ids ? { ids } : {} }), ['notifications']);
  const navigate = useNavigate();
  const unread = list.data?.filter((n) => !n.read).length ?? 0;
  return (
    <Popover label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="top__btn"
      button={<><Bell size={20} aria-hidden />{unread > 0 && <span className="count count--pin" aria-hidden>{unread > 99 ? '99+' : unread}</span>}</>}>
      {(close) => (
        <section aria-label="Notifications" className="notes">
          <div className="notes__head"><h2>Notifications</h2>{unread > 0 && <Button size="sm" variant="quiet" busy={read.isPending} onClick={() => read.mutate(undefined, { onError: toast.error })}>Mark all read</Button>}</div>
          {list.isPending ? <Skeleton height={56} count={3} /> : list.error ? <ErrorState error={list.error} retry={() => list.refetch()} />
            : list.data.length === 0 ? <Empty title="Nothing new">Assignments, messages and alerts for you appear here.</Empty>
              : <ul className="notes__list">{list.data.map((n) => {
                const Icon = icons[n.kind] ?? Info;
                return <li key={n.id}><button type="button" className="notes__item" data-unread={!n.read || undefined} data-kind={n.kind} onClick={() => {
                  if (!n.read) read.mutate([n.id]);
                  close();
                  if (n.link?.startsWith('/')) navigate(n.link);
                }}>
                  <Icon size={18} aria-hidden /><span><b>{n.title}</b>{n.body && <span>{n.body}</span>}<small>{ago(n.createdAt)}{!n.read && <span className="sr-only">, unread</span>}</small></span>
                </button></li>;
              })}</ul>}
        </section>
      )}
    </Popover>
  );
}

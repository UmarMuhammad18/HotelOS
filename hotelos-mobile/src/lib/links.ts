/** Turns a link sent by the API (a web path such as "/app/tasks?task=12") into a screen in this app. */
export function toScreen(link: string | null | undefined, role: 'staff' | 'guest'): string {
  const home = role === 'guest' ? '/stay' : '/staff';
  if (!link) return home;
  const path = link.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:[^/]*(?=\/(?:app|stay|staff)\b))?/i, '/').replace(/^\/{2,}/, '/');
  const [clean, search = ''] = path.split('#')[0].split('?');
  const query = new Map(search.split('&').filter(Boolean).map((p) => { const [k, v = ''] = p.split('='); return [k, safeDecode(v)] as const; }));
  const [area, section, id] = clean.split('/').filter(Boolean);
  const pick = (...keys: string[]) => (id ? safeDecode(id) : undefined) ?? keys.map((k) => query.get(k)).find(Boolean);
  const at = (base: string, value?: string) => value ? `${base}/${encodeURIComponent(value)}` : null;

  if (role === 'guest') {
    if (area !== 'stay') return home;
    return ['requests', 'messages', 'offers', 'bill'].includes(section) ? `/stay/${section}` : home;
  }
  if (area !== 'app' && area !== 'staff') return home;
  switch (section) {
    case 'tasks': case 'task': return at('/staff/task', pick('task', 'taskId', 'id', 'open')) ?? '/staff/shift';
    case 'rooms': case 'room': return at('/staff/room', pick('room', 'roomId', 'id')) ?? '/staff/rooms';
    case 'inbox': case 'thread': return at('/staff/thread', pick('stay', 'stayId', 'id')) ?? '/staff/inbox';
    case 'handover': return '/staff/handover';
    case 'notifications': return '/staff/notifications';
    default: return home;
  }
}
const safeDecode = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };

/**
 * Changes made on shift, sent in the order they were made.
 *
 * Every task status and housekeeping change goes through here, online or not. Online, it leaves
 * straight away. Offline, it waits on the device and replays later. Before replaying something
 * that waited, we look at what the server holds now: if someone else changed the same thing in
 * the meantime, the change is held as a conflict for a person to decide, never forced through.
 *
 * No React or React Native in this file, so it runs under plain `node --test`.
 */
export interface Change {
  id: string;
  userId: string;
  propertyId: string | null;
  entity: 'task' | 'room';
  entityId: string;
  /** "Room 203" or "TK-118, Fresh towels" */
  label: string;
  /** "Mark clean" */
  action: string;
  body: Record<string, unknown>;
  /** Who has the task afterwards, by name, so the screen can show it before the server answers. */
  assignee?: { id: string; name: string } | null;
  /** What the person was looking at when they made the change, and what it should become. */
  from: string;
  to: string;
  createdAt: number;
  /** True once the change has had to wait, which means the server may have moved on. */
  waited: boolean;
  failures: number;
  conflict: Conflict | null;
}
export interface Conflict { kind: 'changed' | 'rejected'; message: string; now: string | null }
export type NewChange = Pick<Change, 'userId' | 'propertyId' | 'entity' | 'entityId' | 'label' | 'action' | 'body' | 'assignee' | 'from' | 'to'>;
export interface Remote { state: string; describe: string }

export interface QueueDeps {
  load(): Promise<Change[] | null>;
  save(items: Change[]): Promise<void>;
  /** Sends the change. Rejects with an error carrying `status` (0 when unreachable). */
  send(change: Change): Promise<unknown>;
  /** What the server holds now for the thing this change is about. */
  current(change: Change): Promise<Remote>;
  /** Called once the server has the change. `result` is null when it was already in that state. */
  applied(change: Change, result: unknown): void;
  conflicted?(change: Change): void;
  changed(items: Change[]): void;
  now?(): number;
  id?(): string;
}

const statusOf = (e: unknown) => typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : 0;
const messageOf = (e: unknown) => e instanceof Error ? e.message : 'This change was not accepted.';
const MAX_SERVER_FAILURES = 5;

export class ChangeQueue {
  private items: Change[] = [];
  private user: string | null = null;
  private sending: string | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private seq = 0;
  private deps: QueueDeps;
  constructor(deps: QueueDeps) { this.deps = deps; }

  /** Changes belonging to the signed-in person, oldest first. */
  list(): Change[] { return this.items.filter((c) => c.userId === this.user); }
  /** All changes on this device, whoever made them. */
  all(): Change[] { return this.items; }

  async load() {
    const saved = (await this.deps.load()) ?? [];
    this.items = [...saved.map((c) => ({ ...c, waited: true })), ...this.items];
    this.deps.changed(this.list());
  }
  /** One phone can be shared across shifts: only the signed-in person's changes are sent. */
  setUser(userId: string | null) { this.user = userId; this.deps.changed(this.list()); }

  add(input: NewChange): Change {
    const change: Change = {
      ...input, id: this.deps.id?.() ?? `${Date.now().toString(36)}-${(this.seq++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: this.deps.now?.() ?? Date.now(), waited: false, failures: 0, conflict: null,
    };
    this.commit([...this.items, change]);
    return change;
  }
  /** Takes back a change that has not been sent. False when it is already on its way. */
  cancel(id: string): boolean {
    if (this.sending === id || !this.items.some((c) => c.id === id)) return false;
    this.commit(this.items.filter((c) => c.id !== id));
    return true;
  }
  /** Resolve a conflict by sending this person's version anyway. */
  force(id: string) {
    this.patch(id, (c) => ({ ...c, from: c.conflict?.now ?? c.from, conflict: null, failures: 0, waited: c.conflict?.now != null }));
    return this.flush();
  }
  /** Resolve a conflict by keeping what the server has. Later changes built on this one are dropped with it. */
  discard(id: string) {
    const target = this.items.find((c) => c.id === id);
    if (!target) return;
    const from = this.items.indexOf(target);
    this.commit(this.items.filter((c, i) => c.id !== id && !(i > from && c.entity === target.entity && c.entityId === target.entityId && c.id !== this.sending)));
  }

  /** Sends everything that can be sent. Safe to call at any time and from several places at once. */
  flush(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      try { do { this.again = false; await this.run(); } while (this.again); } finally { this.running = null; }
    })();
    return this.running;
  }

  private async run() {
    const skipped = new Set<string>();
    for (;;) {
      const held = new Set(this.list().filter((c) => c.conflict).map((c) => `${c.entity}:${c.entityId}`));
      const next = this.list().find((c) => !c.conflict && !skipped.has(c.id) && !held.has(`${c.entity}:${c.entityId}`));
      if (!next) return;
      this.sending = next.id;
      try {
        if (next.waited) {
          const remote = await this.deps.current(next);
          if (remote.state === next.to) { this.deps.applied(next, null); this.remove(next.id); continue; }
          if (remote.state !== next.from) { this.hold(next.id, { kind: 'changed', message: remote.describe, now: remote.state }); continue; }
        }
        const result = await this.deps.send(next);
        // Hand over the fresh copy first, so the screen never flashes back to the old state.
        this.deps.applied(next, result);
        this.remove(next.id);
      } catch (e) {
        const status = statusOf(e);
        const serverFault = status >= 500;
        const failures = next.failures + (serverFault ? 1 : 0);
        if (status === 0 || status === 401 || status === 408 || status === 429 || (serverFault && failures < MAX_SERVER_FAILURES)) {
          // Can't be sent now. Keep the order: nothing overtakes a change that is waiting.
          this.commit(this.items.map((c) => c.userId === next.userId ? { ...c, waited: true, failures: c.id === next.id ? failures : c.failures } : c));
          return;
        }
        this.hold(next.id, { kind: 'rejected', message: messageOf(e), now: null });
      } finally { this.sending = null; }
    }
  }

  private hold(id: string, conflict: Conflict) {
    this.patch(id, (c) => ({ ...c, conflict }));
    const held = this.items.find((c) => c.id === id);
    if (held) this.deps.conflicted?.(held);
  }
  private patch(id: string, f: (c: Change) => Change) { this.commit(this.items.map((c) => c.id === id ? f(c) : c)); }
  private remove(id: string) { this.commit(this.items.filter((c) => c.id !== id)); }
  private commit(items: Change[]) {
    this.items = items;
    void this.deps.save(items);
    this.deps.changed(this.list());
  }
}

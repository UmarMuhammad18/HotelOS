import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { setSession } from '../lib/api';
import type { Property, Stay, Task, User } from '../lib/types';
import { CheckOut } from './CheckIn';
import Tasks from './Tasks';

const now = new Date().toISOString();
const user = { id: 'me', name: 'Mo Reed', email: null, role: 'manager', department: null, propertyIds: ['p'] } as User;
const property = { id: 'p', name: 'Test', currency: 'GBP', timezone: 'Europe/London' } as Property;
const task = { id: 't', propertyId: 'p', ref: 'T-1', title: 'Fix tap', description: '', department: 'maintenance', priority: 'normal', status: 'open', source: 'staff', roomId: null, roomNumber: '206', guestId: null, guestName: null, assignee: null, createdAt: now, dueAt: null, startedAt: null, completedAt: null, overdue: false } as Task;

type Reply = { status?: number; body: unknown };
const calls: { method: string; path: string; body: unknown }[] = [];
let answer: (method: string, path: string, body: unknown) => Reply | Promise<Reply>;
beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
beforeEach(() => {
  calls.length = 0;
  setSession({ token: 'x', user, properties: [property], propertyId: 'p' });
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const path = new URL(url).pathname.replace('/api', '');
    calls.push({ method: init.method!, path, body });
    const r = await answer(init.method!, path, body);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
});
const show = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

it('moves a task at once and puts it back when the server refuses', async () => {
  let refuse!: () => void;
  const held = new Promise<Reply>((r) => { refuse = () => r({ status: 409, body: { error: { code: 'conflict', message: 'No' } } }); });
  answer = (m, p) => (m === 'PATCH' ? held : { body: p === '/tasks' ? [task] : [] });
  show(<Tasks />);
  await userEvent.click(await screen.findByRole('button', { name: 'Take it: Fix tap' }));
  const start = await screen.findByRole('button', { name: 'Start: Fix tap' });
  expect(start).toBeInTheDocument();
  expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'assigned', assigneeId: 'me' });
  refuse();
  expect(await screen.findByRole('button', { name: 'Take it: Fix tap' })).toBeInTheDocument();
});

it('checks out with money owing only after an explicit choice', async () => {
  answer = (_m, _p, body) => ((body as { force?: boolean })?.force ? { body: {} } : { status: 409, body: { error: { code: 'balance_due', message: 'Owes' } } });
  const stay = { id: 's', roomNumber: '206', checkOut: '2026-01-02', balanceMinor: 12400 } as Stay;
  const closed = vi.fn();
  show(<CheckOut open onClose={closed} stay={stay} name="Ada Moss" />);
  await userEvent.click(screen.getByRole('button', { name: 'Check out' }));
  const force = await screen.findByRole('button', { name: 'Check out with balance owing' });
  expect(force).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(force);
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(calls.map((c) => c.body)).toEqual([{}, { force: true }]);
});

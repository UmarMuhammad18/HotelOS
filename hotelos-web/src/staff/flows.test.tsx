import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { setSession } from '../lib/api';
import type { Property, Stay, Task, User } from '../lib/types';
import { CheckOut } from './CheckIn';
import { minorAmount } from './logic';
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

const owing = (n: number) => ({ currency: 'GBP', lines: [{ id: 'l', date: '2026-01-01', description: 'Room', category: 'room', amountMinor: 12400 }], totalMinor: 12400, paidMinor: 12400 - n, balanceMinor: n });
const leaving = { id: 's', status: 'in_house', roomNumber: '206', checkOut: '2026-01-02', balanceMinor: 12400 } as Stay;

it('checks out with money owing only after an explicit choice', async () => {
  answer = (m) => ({ body: m === 'GET' ? owing(12400) : {} });
  const closed = vi.fn();
  show(<CheckOut open onClose={closed} stay={leaving} name="Ada Moss" />);
  await userEvent.click(await screen.findByText('Check out without payment'));
  const force = screen.getByRole('button', { name: 'Check out with balance owing' });
  expect(force).toBeDisabled();
  await userEvent.click(screen.getByRole('checkbox'));
  await userEvent.click(force);
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: '/stays/s/check-out', body: { force: true } }]);
});

it('takes payment, then checks out without forcing', async () => {
  let due = 12400;
  answer = (m, p, body) => {
    if (m === 'POST' && p.endsWith('/payments')) { due -= (body as { amountMinor: number }).amountMinor; return { status: 201, body: owing(due) }; }
    return { body: m === 'GET' ? owing(due) : {} };
  };
  const closed = vi.fn();
  show(<CheckOut open onClose={closed} stay={leaving} name="Ada Moss" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Record £124.00' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Check out' }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ amountMinor: 12400, method: 'card' }, {}]);
});

it('keeps bills away from teams that do not handle them', async () => {
  setSession({ token: 'x', user: { ...user, role: 'staff', department: 'housekeeping' }, properties: [property], propertyId: 'p' });
  answer = () => ({ status: 409, body: { error: { code: 'balance_due', message: '£124.00 is still to pay on this bill.' } } });
  show(<CheckOut open onClose={vi.fn()} stay={leaving} name="Ada Moss" />);
  await userEvent.click(screen.getByRole('button', { name: 'Check out' }));
  expect(await screen.findByText(/Ask the front desk/)).toBeInTheDocument();
  expect(screen.queryByText('Check out without payment')).toBeNull();
  expect(calls.some((c) => c.path.includes('folio'))).toBe(false);
});

it.each([['120.50', 12050], ['£1,240.5', 124050], ['12,50', 1250], ['0', null], ['-5', null], ['1.234', null], ['abc', null]])('reads the amount %s', (text, minor) => expect(minorAmount(text)).toBe(minor));

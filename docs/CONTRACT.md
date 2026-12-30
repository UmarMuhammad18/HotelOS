# HotelOS contract

The single source of truth between `hotelos-api`, `hotelos-web`, `hotelos-mobile` and `hotel_ai`.
TypeScript shapes live in `hotelos-web/src/lib/types.ts` (mirrored in `hotelos-mobile/src/lib/types.ts`).

## Ground rules

- JSON, camelCase. Timestamps are ISO-8601 UTC strings. Calendar dates are `YYYY-MM-DD` in the property's timezone.
- Money is an integer in minor units (`amountMinor`) in the property's `currency` (two-decimal currencies only). Payment lines on a folio are negative.
- Errors: `{ "error": { "code": "snake_case", "message": "Sentence a user can act on" } }` with 400/401/403/404/409/422/429/500/503.
- Auth: `Authorization: Bearer <jwt>`. Only `/api/health`, `/api/config`, `/api/auth/*` and `POST /api/leads` are public.
- Property scope: staff endpoints take `?propertyId=`. Omitted means the user's first property. A property the user has no access to is 403. An object id belonging to another property is 404.
- Numbers shown to managers are always computed from stored rows. Nothing is hard-coded.
- AI proposes, people approve: predictions and rate changes stay `pending` until a person accepts. The exception is routing a guest message into a task, which is immediate.
- Everything works with no LLM key and no `hotel_ai`: the API has a deterministic keyword router, template handover writer and rule-based predictor.

## Roles

| Role | Scope | Can |
|---|---|---|
| `admin` | all properties in the organisation | everything, incl. team, settings, integrations, audit, portfolio |
| `manager` | assigned properties | everything operational + insights, revenue, reviews, team (read), audit (read) |
| `staff` | assigned properties | rooms, tasks, guests, inbox, handover, suggestions; default view filtered to own `department` |
| `guest` | own stay only | `/api/guest/*` |

## Public

- `GET /api/health` -> `{status:"ok", version, uptimeSeconds}`
- `GET /api/config` -> `{demoMode, paymentsEnabled, aiProvider:"rules"|"advisor"}`
- `POST /api/auth/login` `{email,password}` -> `{token, user: User, properties: Property[]}`
- `POST /api/auth/guest` `{bookingRef,lastName}` (case-insensitive) -> `{token, user: User, stay: Stay}` (409 `booking_not_unique` when two hotels hold an open stay with the same reference and surname)
- `POST /api/leads` `{name,email,company,rooms?,message?}` -> 201 `{id}`

Demo logins (seeded only when `DEMO_MODE=true`; also exposed by `/api/auth/demo` `{as:"admin"|"manager"|"staff"|"guest"}` which returns the same shape as a normal login, 404 when demo mode is off):
`admin@hotelos.app`/`admin123`, `manager@hotelos.app`/`manager123`, `demo@hotelos.app`/`staff123` (housekeeping), guest `BK-1000`/`Harrington`.

## Session

- `GET /api/me` -> `{user, properties, stay?}`
- `POST /api/me/password` `{currentPassword,newPassword}` (10+ characters) -> 204. While `mustChangePassword` is true every other staff endpoint answers 403 `password_change_required`, and `/ws` closes with 4403
- `POST /api/me/push-token` `{token, platform}` -> 204 ; `DELETE /api/me/push-token` `{token}` -> 204

## Operations (staff, manager, admin)

- `GET /api/overview` -> `Overview`
- `GET /api/rooms` -> `Room[]` ; `GET /api/rooms/:id` -> `Room & {tasks: Task[]}`
- `PATCH /api/rooms/:id` `{housekeeping?, outOfOrder?, doNotDisturb?, note?}` -> `Room`
- `GET /api/tasks?status=active|done|all&department=&assignee=me|<id>&roomId=&q=` -> `Task[]` (`active` = open, assigned, in_progress; default)
- `POST /api/tasks` `{title,description?,department,priority?,roomId?,guestId?,assigneeId?,dueAt?}` -> 201 `Task`
- `GET /api/tasks/:id` -> `Task & {events: TaskEvent[]}`
- `PATCH /api/tasks/:id` `{status?,priority?,department?,assigneeId?(null clears),title?,description?,dueAt?}` -> `Task`. Assigning an `open` task makes it `assigned`.
- `POST /api/tasks/:id/notes` `{text}` -> 201 `TaskEvent`
- `GET /api/staff` -> `StaffMember[]` (for assignment)
- `GET /api/guests?status=in_house|arriving|departed|all&q=` -> `GuestSummary[]`
- `GET /api/guests/:id` -> `GuestDetail`
- `PATCH /api/guests/:id` `{vip?, preferences?, notes?, accessibility?}` -> `GuestDetail`
- `POST /api/stays/:id/check-in` `{roomId}` -> `Stay` ; `POST /api/stays/:id/check-out` -> `Stay` (room becomes vacant + dirty, a turnover task is created; 409 `balance_due` if folio is unpaid unless `{force:true}`)
- `GET /api/stays/:id/folio` -> `Folio` ; `POST /api/stays/:id/payments` `{amountMinor, method:"card"|"cash"|"transfer", reference?}` -> 201 `Folio` (both: front desk staff, managers, admins only, as is checking out with `force`; records a payment taken at the desk, never more than the balance: 409 `more_than_due` or `nothing_to_pay`; `reference` is printed on the bill; audited). A 409 `balance_due` for an early departure shortens the bill as described under Guest portal
- `GET /api/inbox` -> `Thread[]` ; `GET /api/inbox/:stayId` -> `{thread: Thread, messages: Message[]}` (marks read)
- `POST /api/inbox/:stayId` `{text}` -> 201 `Message`
- `GET /api/suggestions?status=pending` -> `Suggestion[]` ; `POST /api/suggestions/:id/accept` -> `{suggestion, task}` ; `POST /api/suggestions/:id/dismiss` -> `{suggestion}`
- `GET /api/handover` -> `Handover[]` newest first (max 20) ; `POST /api/handover` `{note?}` -> 201 `Handover` ; `POST /api/handover/:id/acknowledge` -> `Handover`
- `GET /api/notifications` -> `Notification[]` ; `POST /api/notifications/read` `{ids?: string[]}` (omitted = all) -> 204
- `GET /api/activity?limit=50` -> `Activity[]`
- `POST /api/assistant` `{text}` -> `{reply, tasks: Task[], links: {label, to}[]}` staff ask in plain words ("AC broken in 206", "which rooms are ready?")
- `POST /api/emergency` `{roomId?, details}` -> 201 `Task`. Skips AI. Security + front desk notified.

## Management (manager, admin)

- `GET /api/insights?days=7|30|90` -> `Insights`
- `GET /api/revenue?days=30` -> `Revenue`
- `POST /api/revenue/suggestions/:id/accept|dismiss` -> `RateSuggestion`
- `GET /api/reviews?status=unanswered|all` -> `Review[]` ; `POST /api/reviews/:id/draft` -> `{draft}` ; `POST /api/reviews/:id/respond` `{response}` -> `Review`
- `GET /api/audit?limit=100` -> `AuditEntry[]`
- `GET /api/team` -> `TeamMember[]`

## Administration (admin)

- `GET /api/portfolio?days=30` -> `Portfolio`
- `POST /api/team` `{name,email,role,department (required for staff),propertyIds}` -> 201 `{member, temporaryPassword}` ; `PATCH /api/team/:id` `{role?,department?,propertyIds?,active?}` -> `TeamMember`
- `POST /api/team/:id/reset-password` -> `{temporaryPassword}` (not yourself; signs that person out everywhere)
- `PATCH /api/properties/:id` `{name?,wifiName?,wifiPassword?,checkInTime?,checkOutTime?,phone?,quietHoursStart?,quietHoursEnd?}` -> `Property`
- `GET /api/integrations/keys` -> `ApiKey[]` ; `POST /api/integrations/keys` `{name,propertyId}` -> 201 `ApiKey & {secret}` (shown once) ; `DELETE /api/integrations/keys/:id` -> 204
- `POST /api/integrations/import` `{propertyId, kind:"rooms"|"reservations", csv, dryRun}` -> `ImportResult`
- `GET /api/guests/:id/export` -> full personal data JSON ; `DELETE /api/guests/:id/personal-data` -> 204 (anonymise)
- Machine access, header `X-Api-Key`: `PUT /api/v1/reservations/:externalRef`, `PATCH /api/v1/rooms/:number`, `POST /api/v1/events` `{roomNumber?, text, source}` -> `{task: Task | null}`. Idempotent.

## Guest portal (`guest`)

- `GET /api/guest/stay` -> `GuestHome`
- `GET /api/guest/requests` -> `Task[]` (own; internal notes never exposed) ; `POST /api/guest/requests` `{kind, details?, preferredTime?}` -> 201 `Task` (`kind` is a `RequestKind`)
- `GET /api/guest/messages` -> `Message[]` ; `POST /api/guest/messages` `{text}` -> 201 `{messages: Message[], task?: Task}` (guest message + any assistant reply)
- `GET /api/guest/folio` -> `Folio` ; `POST /api/guest/folio/pay` -> `{status:"redirect", url}` | `{status:"pay_at_desk"}` (409 `nothing_to_pay`, or `payment_processing` while a bank is still confirming an earlier payment)
- `GET /api/guest/offers` -> `Offer[]` ; `POST /api/guest/offers/:id/accept` -> `Offer` (adds folio line and task)
- `PATCH /api/guest/preferences` `{preferences?, doNotDisturb?, language?}` -> `GuestHome`
- `POST /api/guest/checkout` -> `{stay, folio}` (409 `balance_due`). Folio, 409 message and Pay always show the same amount; leaving early shows the shortened-stay total once the guest starts check-out. Trying to check out early leaves the stay in house with its dates unchanged, but the unslept nights (never the first) are left out of `Folio`, `balanceMinor`, the payment page and the desk's limit until midnight at the hotel, or until the booking dates change. No extra fields
- `POST /api/guest/review` `{rating 1-5, comment}` -> 201 `Review`

## Live updates

WebSocket `/ws`. First client frame: `{type:"auth", token, propertyId?}` within 5 s, otherwise closed 4401. Server replies `{type:"ready"}`. Then:

`{type:"task.created"|"task.updated", task}` · `{type:"room.updated", room}` · `{type:"message.created", message, stayId}` · `{type:"notification", notification}` · `{type:"activity", activity}` · `{type:"suggestion.updated", suggestion}`

Staff sockets receive their property only. Guest sockets receive only their own tasks and messages. Clients refetch on reconnect. Server pings every 30 s.

## Demo mode

`DEMO_MODE=true` seeds an organisation "Aldermoor Hotels" (fictional) with three properties: Aldermoor London (GBP, 48 rooms, 6 floors), Aldermoor Bath (GBP, 24 rooms), Aldermoor Edinburgh (GBP, 32 rooms), 90 days of history relative to *now*, and a slow live simulation (`GET /api/demo/simulation` -> `{running}`, toggle `POST /api/demo/simulation` `{running}`; `POST /api/demo/reset`; admin only; 404 outside demo mode).

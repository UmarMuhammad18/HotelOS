# hotelos-api

The HotelOS server: staff and guest API, live updates, reports, integrations, and the built web app, all from one process and one SQLite file. Node 22.13 or later, no build step.

The contract with the apps is in [`docs/CONTRACT.md`](../docs/CONTRACT.md) and [`types.ts`](../hotelos-web/src/lib/types.ts). `npm test` checks real responses against `types.ts`.

## Run it

```bash
npm ci
cp .env.example .env            # then set JWT_SECRET: openssl rand -base64 48
DEMO_MODE=true npm run dev      # http://localhost:8080, with the fictional Aldermoor Hotels
```

To serve the web app from the same address, build it first (`npm run build` in `hotelos-web`). While you work on the web app, run Vite and let it proxy to this port.

For a real hotel, leave `DEMO_MODE` off, use a fresh database, and create the organisation:

```bash
npm run create-org -- --org "Example Hotels" --property "Example London" --city London \
  --currency GBP --timezone Europe/London --admin-name "Ana Reed" --admin-email ana@example.com
```

It prints the first admin's password once. Leave out the options to be asked for each one. Then sign in and import rooms and reservations under Settings.

| Command | What it does |
|---|---|
| `npm start` / `npm run dev` | Run the server / run it and restart on changes |
| `npm test` | All tests, over real HTTP and WebSocket against an in-memory database |
| `npm run create-org` | New organisation, first hotel, first admin |
| `npm run reset-password -- name@example.com` | New temporary password, signed out everywhere |
| `npm run leads` | Demo requests from the website (`-- --csv` for a spreadsheet) |
| `npm run backup` | Checked copy of the live database in `data/backups` (or `-- /path/file.db`) |

## Docker

Build from the repository root. The image builds the web app, runs as the `node` user and keeps its data in `/data`.

```bash
docker build -f hotelos-api/Dockerfile -t hotelos .
docker run -p 8080:8080 -v hotelos:/data -e JWT_SECRET="$(openssl rand -base64 48)" -e DEMO_MODE=true hotelos
```

`/data` must be writable by user 1000. Run one container per database: rate limits and live sockets are held in memory.

## Settings

| Variable | Default | Notes |
|---|---|---|
| `JWT_SECRET` | none | Required, 32 characters or more. The server will not start without it. Changing it signs everyone out. |
| `PORT`, `HOST` | `8080`, `0.0.0.0` | |
| `DATABASE_FILE` | `./data/hotelos.db` | Relative to `hotelos-api`. Schema updates run at start. |
| `PUBLIC_WEB_URL` | none | The address people open. Used for payment return links. With `https://` it also turns on HSTS. |
| `WEB_DIST` | `../hotelos-web/dist` | Built web app. Ignored when the folder is missing. |
| `CORS_ORIGINS` | none | Other sites allowed to call the API from a browser, separated by commas. |
| `TRUST_PROXY` | off | Number of proxies in front, usually `1`. Without it, limits per address see only the proxy. |
| `SESSION_HOURS` | `24` | How long staff stay signed in. |
| `DEMO_MODE` | `false` | Adds Aldermoor Hotels with public passwords. Demo accounts stop working when it is off. |
| `SIMULATION` | `true` | Small live events. Demo mode only. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | none | Set both, and `PUBLIC_WEB_URL`, or neither. Without them guests are asked to pay at the desk. Send these events to `/api/stripe/webhook`: `checkout.session.completed`, `.expired`, `.async_payment_succeeded` and `.async_payment_failed`. |
| `PUSH_ENABLED` | `true` | Phone notifications through Expo. |
| `PYTHON_ADVISOR_URL`, `PYTHON_ADVISOR_TOKEN` | none | Optional `hotel_ai` service. |
| `PYTHON_ADVISOR_TIMEOUT_MS` | `2500` | After this the built-in rules answer. |
| `LEADS_WEBHOOK_URL` | none | Receives `{type: "lead.created", lead}` for each demo request. |

## Endpoints

All under `/api`, JSON, with `Authorization: Bearer <token>`. Staff calls take `?propertyId=`.

| Area | Paths | Who |
|---|---|---|
| Public | `/health` `/config` `/auth/login` `/auth/guest` `/auth/demo` `/leads` | Anyone |
| Session | `/me` `/me/password` `/me/push-token` | Signed in |
| Operations | `/overview` `/rooms` `/tasks` `/staff` `/guests` `/stays/:id/check-in` `/stays/:id/check-out` `/stays/:id/folio` `/stays/:id/payments` `/inbox` `/suggestions` `/handover` `/notifications` `/activity` `/assistant` `/emergency` | Staff, managers, admins |
| Management | `/insights` `/revenue` `/reviews` `/audit` `/team` (read) | Managers, admins |
| Administration | `/portfolio` `/team` `/team/:id/reset-password` `/properties/:id` `/integrations/*` `/guests/:id/export` `/guests/:id/personal-data` `/demo/*` | Admins |
| Guest portal | `/guest/*` | The guest, for their own stay |
| Connected systems | `/v1/*` with `X-Api-Key` | One hotel per key |
| Payments | `/stripe/webhook` | Stripe, signature checked |

Live updates are on `/ws`. Money is in minor units. On a folio, payments are negative lines, so the lines add up to the balance.

### Connecting another system

Create a key under Settings. It is shown once and stored hashed.

```bash
curl -X PUT https://your-address/api/v1/reservations/PMS-1042 -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"firstName":"Tara","lastName":"Quinn","checkIn":"2026-05-31","checkOut":"2026-06-02","roomNumber":"204","rateMinor":18900}'
curl -X PATCH https://your-address/api/v1/rooms/204 -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"housekeeping":"clean"}'
curl -X POST https://your-address/api/v1/events -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"roomNumber":"204","text":"Shower is leaking","source":"WhatsApp"}'
```

- Reservations are matched on the reference, so sending one again updates it. Send only what changed. `status` can be `booked`, `in_house`, `departed` or `cancelled`. Guests sign in with this reference and their last name.
- Events answer `{ "task": Task | null }`. Send an `Idempotency-Key` header to make retries safe for two days. Without one, an identical event within about five minutes counts as a retry.

### CSV import

Columns can be in any order. Capitals, spaces, dashes and underscores in the header do not matter. Commas, semicolons and tabs all work, and so do quoted values. Up to 5,000 rows or 1.5 MB. Rows with a problem are skipped and listed by line number, and the rest are saved. A dry run reports the same result and saves nothing.

| Rooms | Also accepted | Notes |
|---|---|---|
| `number` (required) | room, room number, room no | Up to 12 characters |
| `floor` | level | Taken from the number when missing |
| `type` | room type, category | standard, deluxe or suite. Common names such as twin and superior are mapped. |
| `rate` | nightly rate, price, base rate | `189` or `189.50` |
| `note` | notes, comment | |

| Reservations | Also accepted | Notes |
|---|---|---|
| `booking_ref` (required) | reference, confirmation number, reservation | The guest signs in with it |
| `check_in`, `check_out` (required) | arrival, departure, from, to | `2026-05-31` or `31/05/2026` (day first) |
| `last_name` (required) | surname, family name, or one `guest name` column | `Quinn, Tara` and `Tara Quinn` both work |
| `first_name` | given name, forename | |
| `email`, `phone`, `language` | mobile, lang | Language is a two-letter code |
| `room`, `room_type`, `adults`, `rate` | room number, guests, pax, nightly rate | The room must exist and be free |
| `source`, `vip`, `status`, `notes` | channel, state, comments | Status: booked, in house, departed, cancelled |

## How it decides things

- **Guest messages** go through a keyword reader in `src/ai/classify.js` that knows English and the common phrases in French, German, Spanish, Italian and Portuguese. Emergencies (fire, smoke, medical, gas, flooding, someone trapped, threats) create a task and alert security, the front desk and managers before anything else happens, and never wait for a network call. If nothing matches, a person is asked to read the message and no task is made. With `hotel_ai` connected, it gets a say in ordinary messages. It receives the guest's first name, preferences, room and dates, but no surname, email or phone number.
- **Repeats**: the same kind of problem in the same room within 24 hours is raised one level and guest relations are asked to check in.
- **Quiet hours**: noisy work that is not urgent is due 90 minutes after they end, and the guest is told.
- **Suggestions** need evidence: a stated preference, or the same request on two earlier stays. A person accepts each one.
- **Rates**: the forecast is what is booked plus the usual late bookings for that weekday over the last eight weeks. Changes are proposed with a reason and apply only when someone accepts.
- **Response times** leave out planned room turnovers. The time-saved estimate is spelled out next to the number.

## Security notes

- Every query is limited to one hotel, and accounts are re-checked on every request. A password change signs out other devices. Deactivating someone ends their session at once.
- A guest link closes at the end of the day after checkout.
- Sign-in allows, in 15 minutes, 10 wrong attempts per account from one address, 40 per address, and 200 per account from everywhere. A temporary password opens nothing until it is changed.
- Passwords are hashed with bcrypt and API keys with SHA-256. Neither can be read back.
- Erasing a guest removes the person and keeps nights, revenue and timings. Backups made earlier still hold the data, so delete old ones on a schedule.
- Card details never reach this server. Amounts come from the folio, never from the browser.

## Layout

`src/core` holds the hotel's rules, `src/ai` the message reader, suggestions, handover writer and staff assistant, `src/routes` the HTTP layer, `src/demo` the demo data. Only `src/db` knows which SQLite driver is in use. To change the schema, append to `src/db/migrations.js`.

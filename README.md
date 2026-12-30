# HotelOS

One system for guest requests, housekeeping, maintenance and management, built for hotel groups. A guest's message becomes a task for the right team, staff see it live, the guest hears back, and managers see how every property is keeping up.

It sits beside the property management system a hotel already has. It does not replace it.

## Try it

Needs Node 22.13 or later.

```bash
(cd hotelos-web && npm ci && npm run build)
cd hotelos-api && npm ci
DEMO_MODE=true JWT_SECRET=$(openssl rand -base64 48) npm start
```

Open http://localhost:8080 and choose **Try the live demo**. The data belongs to Aldermoor Hotels, a made-up group of three.

| Demo role | Sign in with |
|---|---|
| Group administrator | `admin@hotelos.app` / `admin123` |
| Hotel manager | `manager@hotelos.app` / `manager123` |
| Housekeeper | `demo@hotelos.app` / `staff123` |
| Guest | booking `BK-1000`, last name `Harrington` |

These accounts exist only when `DEMO_MODE=true`. Or use Docker: `JWT_SECRET=$(openssl rand -base64 48) docker compose up --build`.

## What is here

| Folder | What it is |
|---|---|
| [`hotelos-web`](hotelos-web) | The website, the staff and management web app, and the guest portal (React, TypeScript, Vite) |
| [`hotelos-mobile`](hotelos-mobile) | iOS and Android app for staff and guests (Expo, React Native) |
| [`hotelos-api`](hotelos-api) | API, live updates, reports, demo data; also serves the web app (Node, SQLite) |
| [`hotel_ai`](hotel_ai) | Optional AI advisor (Python, FastAPI). HotelOS runs fully without it. |
| [`docs`](docs) | [Contract](docs/CONTRACT.md), [deployment](docs/DEPLOY.md), [demo walkthrough](docs/DEMO_WALKTHROUGH.md) |

## How it behaves

- **People decide.** Routing a guest message to a team is automatic. Suggestions, rate changes and review replies wait for a person.
- **Emergencies do not depend on AI.** Fixed rules look for fire, smoke, medical and security reports, create the task and alert people first.
- **Hotels are kept apart.** Staff see only the properties they are assigned to, guests see only their own stay, and sensitive actions are logged.
- **Numbers come from records.** Reports are calculated from stored tasks, stays and folios, and estimates show their method.

## Not included yet

Direct connectors to specific property management systems (CSV import and an API are included), single sign-on, two-step sign-in, security certifications, and app store listings.

## Develop

Run `npm run dev` in `hotelos-api` and in `hotelos-web`; Vite passes API calls through. Each package has its own `npm test` (`pytest` in `hotel_ai`), and CI runs them all.

To rename the product, change `hotelos-web/src/lib/brand.ts`, then `index.html` and `public/manifest.webmanifest`, `hotelos-mobile/app.json`, and search for any remaining mentions of HotelOS.

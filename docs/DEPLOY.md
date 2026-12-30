# Deployment

One container serves the website, web app, guest portal and API from one address. Keep the public demo and any real hotel as **separate deployments with separate databases**.

## Public demo on Render

1. In Render choose **New > Blueprint** and pick this repository. It reads `render.yaml`. The disk needs a paid plan.
2. Set `PUBLIC_WEB_URL` to the address Render gives you, or your own domain. Leave the Stripe values empty at first.
3. Open the address and check `/api/health`, then sign in to the demo.

Any host that runs a container with a persistent folder at `/data` works the same way. Run one instance: the database is a single file and live connections are held in memory.

For pitches, run a second, private demo and share its address only with the people you are meeting. Anyone using the public demo can change or reset its data while you present.

## A real hotel

1. Deploy again with `DEMO_MODE=false`, a fresh disk and its own `JWT_SECRET`.
2. In a shell on the service, run `node src/cli/create-org.js` and answer the questions. It prints the first administrator's password once.
3. Sign in, set your own password, then go to **Settings** to fill in hotel details and import rooms, then reservations. Preview first: it lists every row with a problem.
4. Add the team under **Team**.
5. Schedule `node src/cli/backup.js` every day, copy the file off the server, and test a restore before the pilot starts.

## Website on Vercel (optional)

`vercel.json` builds `hotelos-web`. The site then needs an API elsewhere: set `VITE_API_URL` to its address in Vercel, and add the Vercel address to `CORS_ORIGINS` on the API. Without both, sign-in will not work. Serving everything from one container avoids this.

## Before real guests use it

- [ ] Complete the legal details on the privacy page and agree data processing terms with the hotel
- [ ] Set `contactEmail` in `hotelos-web/src/lib/brand.ts` and the full `/og.png` address in `index.html`
- [ ] HTTPS on your own domain, `TRUST_PROXY=1`, `PUBLIC_WEB_URL` set
- [ ] Booking references that cannot be guessed. Guests sign in with a reference and last name, so avoid simple running numbers
- [ ] Staff and guests on separate internet addresses where possible: 40 failed sign-ins from one address pause new sign-ins there for 15 minutes
- [ ] Daily off-site backups, with a restore tested
- [ ] An independent security test
- [ ] Stripe in test mode first, with a real webhook and the events listed in the [API README](../hotelos-api/README.md), then live keys
- [ ] The mobile app tried on real iPhones and Android phones ([steps](../hotelos-mobile/README.md))
- [ ] A named person at the hotel who knows what staff do if HotelOS is unavailable

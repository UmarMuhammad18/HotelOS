# HotelOS mobile

One app for iOS and Android, for two kinds of people:

- **Hotel team**: my shift, the key rack, task and room screens, inbox, handover, notifications and emergency reports. Managers and administrators also get Today and can switch property.
- **Guests**: room and wifi, requests with live status, messages, offers, bill, payment and check-out.

Expo SDK 58, React Native 0.88, expo-router, TypeScript strict. It talks to `hotelos-api` as described in `../docs/CONTRACT.md`.

## Run it

```bash
cd hotelos-mobile
npm install
cp .env.example .env      # set EXPO_PUBLIC_API_URL
npx expo start
```

Start the API first (`../hotelos-api`), with `DEMO_MODE=true` if you want the one-tap demo roles on the sign-in screen.

| Where | How |
|---|---|
| Your phone, quickest | Install Expo Go, join the same wifi as your computer, scan the QR code. Expo Go must support SDK 58. |
| Simulator or emulator | Press `i` (needs a Mac with Xcode) or `a` (needs Android Studio). |
| Browser, for a quick look | Press `w`. The phone app is the product; the browser build is for development. |
| Development build | `npx eas-cli@latest build --profile development`, install it, then `npx expo start --dev-client`. Needed for push notifications on Android, which Expo Go doesn't support. |

On a phone, `localhost` means the phone. Use your computer's wifi address, such as `http://192.168.1.10:8080`. If `EXPO_PUBLIC_API_URL` is empty in development, the app tries port 8080 on the computer running Expo.

Anyone can point an installed app at another copy of HotelOS with "Connect to a different server" on the sign-in screen.

## Check it

```bash
npm run typecheck
npm test                                   # offline queue and link routing, plain node:test (Node 22.18+)
npx expo export --platform ios --platform android
npx expo install --check                   # dependency versions against the SDK
npx expo-doctor
```

## How it's put together

```
src/app        screens; the folder names are the routes (staff/, stay/ for guests)
src/ui         shared components: rack, task rows, sheets, conversation
src/theme      colours and type, the same values as hotelos-web/src/styles/tokens.css
src/lib        api, session, live socket, saved data, change queue, push, links
```

**Working offline.** Everything loaded is saved on the phone for up to 72 hours and shown with "Offline, showing 14:05". Task status and housekeeping changes always go through `src/lib/queue.ts`. With no signal they wait on the phone and replay in order. Before replaying, the app checks whether someone else changed the same task or room; if so the change is held and the person chooses. Emergencies, messages, new tasks and assignments are never queued: the app says plainly that they need a connection. Times are recorded when the server receives a change, not when it was made offline.

**What's stored on the phone.** The sign-in token is in the iOS Keychain or Android Keystore. Saved hotel data, which includes guest names and messages, is in ordinary app storage, protected by the phone's own encryption, and removed on sign-out. Unsent changes are kept through a sign-out and only ever sent by the person who made them. Require a screen lock on shared phones.

**Notifications.** The app explains why first, then asks the phone's permission question, then registers with `POST /api/me/push-token`. Tapping a notification opens the screen named by its `link`.

## Put it in the stores

These need you: they involve your identity, your money or a legal statement, so nobody can do them for you.

1. **Expo account.** Run `npx eas-cli@latest login`. `app.json` already names an EAS project (`extra.eas.projectId`). If you don't own that project, delete the id and run `npx eas-cli@latest init`.
2. **Apple Developer Program** membership, as an organisation if you want your company's name on the listing (Apple asks for a D-U-N-S number).
3. **Google Play Console** account. Google verifies your identity.
4. **A public API over https.** Store builds refuse plain `http` addresses. Set it for each environment:
   ```bash
   npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_API_URL --value https://your-api.example.com --visibility plaintext
   ```
   Do the same for `preview`.
5. **Push credentials.** iOS: accept EAS's offer to create a push key during the first build. Android: create a Firebase project, download `google-services.json`, add `"googleServicesFile": "./google-services.json"` under `android` in `app.json` (it's in `.gitignore`, so upload it as an EAS file variable instead of committing it), and upload the FCM V1 service account key with `npx eas-cli@latest credentials`.

Then build, try it on real phones, and submit:

```bash
npx eas-cli@latest build --profile preview --platform all      # installable test builds
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --profile production --platform ios
npx eas-cli@latest submit --profile production --platform android   # goes to the internal testing track
```

The first Android release has to be uploaded by hand in the Play Console; `submit` works after that.

**Store forms, which only you can answer truthfully:**

- A public privacy policy address. Check the page in the web app with someone qualified before you rely on it.
- Apple's App Privacy and Google's Data safety. Going by the code, the app handles: name, email, messages, bookings and purchases (linked to the person, for the app to work) and a push token. It has no advertising, analytics or tracking code, and doesn't ask for location, camera, contacts or microphone. Add whatever your own server and hosting do.
- Working sign-in details for the reviewers. A server with `DEMO_MODE=true` and made-up guests is ideal.
- Screenshots, description, age rating, support address and category.
- Payments: the app opens a web page to pay for a hotel stay, which is a real-world service, so Apple's and Google's in-app purchase systems don't apply. Say so in the review notes.

The bundle id and package name are both `com.hotelos.mobile`. They can't be changed after the first release, so be sure of the name before you submit.

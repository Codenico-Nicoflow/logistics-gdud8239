# Push notifications: the groundwork

## Why

The notifications module (role-scoped alerts such as "today's מסכם is not done by 19:00") is only worth building if
alerts reach a phone with the app closed. This branch shows that they do before any of that is designed: it lets a
device register for Web Push and lets an admin send a test to their own devices.

## What iOS allows

- Web Push works on iPhone since iOS 16.4, but **only for the app added to the home screen** (Safari → Share → Add
  to Home Screen). A Safari tab has no `PushManager` at all.
- The permission prompt appears only from a tap inside the installed app.
- Every push must show a notification. iOS revokes push for an app that receives silent ones, so the service worker
  always shows one.
- Each device registers separately. A device that deleted the app or revoked permission makes the push service
  answer 404/410, and its row is deleted then.

## What it adds

- **`push_subscriptions`**: one row per user × device endpoint, with `battalion_id` and the usual RLS policy. A
  user's devices are deleted with the user.
- **`PushService`** (`apps/api/src/push/`, global): `sendToUser(userId, { title, body, url?, tag? })` sends with
  urgency `high` and a 12-hour TTL. It deletes devices the push service reports gone and logs other failures
  without throwing. The future notifications module sends through it.
- **Routes**:
  - `GET /push`: the VAPID public key and how many devices this user has.
  - `POST /push/subscriptions` and `DELETE /push/subscriptions`: every signed-in user, own devices only.
  - `POST /push/test`: admin only, sends to the admin's own devices.
- **Only real push services accepted**: the server POSTs to whatever endpoint is registered, so it accepts https
  endpoints only, and only on Apple's, Google's, Mozilla's and Microsoft's push hosts (`push-endpoint.ts`).
  Otherwise any signed-in user could make the API send requests to an address of their choosing.
- **`apps/web/public/sw.js`**: a hand-written service worker that only shows pushes and opens the app on tap. It
  caches nothing and handles no fetch, so a deploy can never leave a stale build on a phone. It is served
  `no-cache` (vercel.json).
- **מערכת ← התראות** (admin): this device's state, which is one of:
  - not supported
  - needs installing
  - blocked
  - off
  - on

  The screen has buttons to turn push on or off for this device and to send a test to my devices.

## Setup (once)

```bash
npx web-push generate-vapid-keys
```

On Render, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address; Apple rejects a
localhost subject). Changing the key pair invalidates every registered device. Without the keys the screen says
push is not set up and nothing is sent.

## Out of scope here

The notifications themselves come next, on top of `PushService`: what triggers one, who gets it (by נשקיה /
אפסנאות access, admins get all), a stored in-app list with a bell, and per-user preferences. In-app freshness is by
polling, not websockets (decided).

# Notifications: the foundation

## Why

Push to a closed iPhone app was proven in `feat-push-spike`. This branch adds what every notification goes
through: who receives it, the stored bell, and turning it on for each person's own devices. The notifications
themselves (the 19:00 מסכם and the rest) come in the PRs after this one.

## The rule (agreed with the product owner)

A notification means **someone must act, or something broke**. A routine action (ניפוק, הזדכה, קליטה, an edit)
never sends one. Adding a kind to `apps/api/src/notifications/notification-types.ts` is a product decision.

The agreed catalog. All times are Asia/Jerusalem, and each scheduled check fires once per battalion per day:

| Type | When | Who |
|---|---|---|
| `MESAKEM_NOT_FINISHED` | 19:00, "סיים יום" not pressed, only while a service period is active | armory + admins |
| `EVENING_COUNT_OPEN` | 20:00, today's EVENING count not closed. The admins' copy also lists older counts reopened and not re-signed | armory + admins |
| `MORNING_COUNT_OPEN` | 10:00, today's MORNING count not closed | armory + admins |
| `MESAKEM_CORRECTED` | right away, a signed מסכם changed and its count reopened | admins, not the actor |
| `JOB_FAILED` | right away: DB backup, daily snapshot or ימי יציאה post failed | the platform admin only |
| `QM_RETURN_OVERRIDE` | right away: released from the armory while still holding אפסנאות gear | quartermaster + admins, not the actor |
| `QM_COUNT_MISSING` | right away: an אפסנאות count with a missing line (only lines actually counted) | quartermaster + admins, not the counter |
| `PERIOD_ENDED_HOLDINGS` | 10:00 the day after a period's last day, if anyone still holds, one per world | that world + admins |

Deliberately not notified:
- each transaction
- דרוש טיפול (a backlog, not an event: it belongs as a badge on its rail item)
- a weapon issued beyond its company's allocation (the confirm dialog is enough)
- a reminder that אפסנאות has not counted

## Who is who

- **armory:** `logistics` with `armoryAccess`.
- **quartermaster:** `logistics` with `quartermasterAccess`.
- **admins:** `admin`.

Never a stand-in (`actsForId`) and never a deactivated user. Other roles get nothing, so they have no bell. A
platform admin gets their own battalion's admin notifications, plus `JOB_FAILED` from every battalion (that one
comes later).

## What it adds

- **`notifications` table:** one row per recipient, with `battalion_id` and RLS.
  - Read state is per person.
  - `UNIQUE (user_id, dedupe_key)` makes a scheduled check idempotent: a restart mid-run cannot notify twice.
  - `resolved_at` marks one whose request was met later (shown as טופל).
  - Rows are pruned after 30 days. The real record lives in the domain tables.
- **`NotificationsService`** (global):
  - `notify({ type, audience, title, body, url?, dedupeKey?, exceptUserId? })` writes the rows and pushes each
    one. It never throws: the work that caused a notification must not fail because a notification could not
    be sent.
  - `resolve(type, dedupeKey)` marks matching rows טופל.
- **Routes:** `GET /notifications`, `POST /notifications/:id/read` and `POST /notifications/read-all`. Each
  person sees and marks only their own.
- **The bell** (`NotificationBell`):
  - It sits in the phone's top bar and at the top of the desktop rail, for admin and logistics only.
  - It polls every 60 seconds and refetches on focus. It also refreshes at once when the service worker reports
    a push. No websockets (decided).
  - Tapping a notification marks it read and opens its screen. The panel has "סמן הכל כנקרא".
- **החשבון שלי ← התראות:** every admin and logistics user turns push on or off for this device. The admin test
  stays here. The old `/system/notifications` address redirects.
- **`EnablePushBanner`:** shown on a device that could receive push and does not. It's a one-line call to action,
  or the add-to-home-screen steps on an iPhone in Safari. Waving it off hides it for 30 days on that device.

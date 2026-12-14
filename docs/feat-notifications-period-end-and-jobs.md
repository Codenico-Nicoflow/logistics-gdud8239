# Notifications: end of a period, and failed jobs

The last two kinds in the agreed catalog (`docs/feat-notifications-foundation.md`).

## Equipment still held after a period (`PERIOD_ENDED_HOLDINGS`)

At 10:00 Israel time on the day after a service period's last day, per battalion (`PeriodEndService`):
- The check covers periods whose `endsAt` was yesterday and that are not PLANNING. A period that was only planned
  never ran.
- **Armory:** if any soldier has an open signature, armory staff and admins are told how many soldiers. The
  notification links to חתימות.
- **אפסנאות:** if the quartermaster module is on and any soldier holds אפסנאות equipment, quartermaster staff and
  admins are told how many. It links to חיילים וציוד.
- Each world gets only its own number, and only if it is above zero. It is sent once (the dedupe key is the
  period).

The day after was chosen over the last day itself (decided): the check covers what was actually left unreturned
once the period was over.

## A failed scheduled job (`JOB_FAILED`)

These failures notify the **platform operator only**, never a battalion's admins (decided):
- **The 18:05 full DB backup:** the dump failed, or it was stored but not posted to its private Slack channel.
- **The 18:00 daily snapshot, per battalion:** it failed, or Slack refused it. A battalion with no channel has no
  Slack by choice, and that is not a failure.
- **The Thursday ימי יציאה post, per battalion:** it failed. "No channel" and "another instance already sent this
  week" are not failures.

`NotificationsService.jobFailed` looks for operators (`isPlatformAdmin`, not a stand-in) in every battalion
instead of assuming they sit in one. It writes each row inside that battalion's scope and names the battalion
the job failed for. It is sent at most once per job, battalion and day, and success never notifies. All three
jobs run only in production, so a developer's machine reports nothing.

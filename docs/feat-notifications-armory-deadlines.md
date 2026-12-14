# Notifications: the armory's daily deadlines

The first notifications on top of `docs/feat-notifications-foundation.md`. All times are Israel time, checked
per battalion, and only while a service period is running (`findOperationalServicePeriod`). Outside reserve
duty nobody fills a מסכם.

| Check | Done means | Who |
|---|---|---|
| 19:00 מסכם | "סיים יום" was pressed for today (a `daily_summary_snapshots` row exists). Typed numbers alone are not done | armory + admins |
| 20:00 evening count | today's EVENING `count_sessions` row is closed | armory + admins |
| 10:00 morning count | today's MORNING count is closed | armory + admins |

- **Reopened counts (admins only, decided):** a correction to an older מסכם reopens a count that no daily check
  looks at again. The 20:00 check also lists older counts that are open and have a reopen record:
  - If today's count is also open, the list goes into the admins' copy of the reminder.
  - If today's count is closed, the admins get it on its own.

  The logistics staff are not told a מסכם was corrected.
- **Once per day:** each reminder's dedupe key is the day (`ArmoryDeadlinesService.deadlineKey`), so a restart
  cannot repeat it.
- **טופל:** "סיים יום" resolves the מסכם reminder as soon as the day is kept, whatever Slack does. Closing a count
  resolves that count's reminder. The admins' reopened list has its own key, so closing today's count does not
  mark it טופל while the old counts are still unsigned.

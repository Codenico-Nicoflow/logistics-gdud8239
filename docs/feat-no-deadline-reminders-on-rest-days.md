# No deadline reminders on rest days

The armory's deadline reminders (מסכם 19:00, evening count 20:00, morning count 10:00) are skipped on Shabbat, on a Yom Tov (Rosh Hashana, Yom Kippur, Sukkot/Pesach first and last days, Shemini Atzeret, Shavuot) and on Yom HaAtzma'ut. Chol HaMoed and Fridays still notify.

The date comes from `@hebcal/core` (`apps/api/src/common/rest-day.ts`), computed in-process with the Israeli schedule, not from a web API: a reminder must not depend on a third party being up at 19:00. It is pinned to v5 because v7 is ESM-only and the API is CommonJS. The check sits in `ArmoryDeadlinesService.everyBattalion`, so all three reminders share it. `period-end` (10:00) is untouched.

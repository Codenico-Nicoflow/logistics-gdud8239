import { flags, getHolidaysOnDate } from '@hebcal/core';

/**
 * A day the armory is closed (except for emergencies): Shabbat, a Yom Tov (Rosh Hashana, Yom Kippur, the first and
 * last days of Sukkot/Pesach, Shavuot) and Yom HaAtzma'ut. Computed from the Hebrew calendar in-process, not from a
 * web API: a reminder job must not depend on a third party being reachable at 19:00. Chol HaMoed is a working day.
 * `iso` is the Israeli calendar date (`YYYY-MM-DD`).
 */
export function isArmoryRestDay(iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number);
  if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 6) return true;
  const events = getHolidaysOnDate(new Date(y, m - 1, d, 12), true) ?? [];
  return events.some((e) => (e.getFlags() & flags.CHAG) !== 0 || e.getDesc() === "Yom HaAtzma'ut");
}

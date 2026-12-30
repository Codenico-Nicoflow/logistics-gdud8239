import { describe, expect, it } from 'vitest';
import { isArmoryRestDay } from './rest-day';

describe('isArmoryRestDay', () => {
  it('is true on Shabbat', () => expect(isArmoryRestDay('2026-12-26')).toBe(true));
  it('is false on an ordinary weekday and on Friday', () => {
    expect(isArmoryRestDay('2026-12-30')).toBe(false);
    expect(isArmoryRestDay('2026-12-25')).toBe(false);
  });
  it('is true on a Yom Tov that falls on a weekday', () => {
    expect(isArmoryRestDay('2027-04-22')).toBe(true); // Pesach I
    expect(isArmoryRestDay('2026-09-12')).toBe(true); // Rosh Hashana
  });
  it('is false on Chol HaMoed and Erev Pesach', () => {
    expect(isArmoryRestDay('2027-04-23')).toBe(false);
    expect(isArmoryRestDay('2027-04-21')).toBe(false);
  });
  it('is true on Yom HaAtzma\'ut', () => expect(isArmoryRestDay('2027-05-12')).toBe(true));
});

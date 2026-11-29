import { describe, expect, it } from 'vitest';
import type { Role } from '@prisma/client';
import { canUseDomain } from './domain-access';

const user = (role: Role, armoryAccess: boolean, quartermasterAccess: boolean) => ({ role, armoryAccess, quartermasterAccess });

describe('canUseDomain', () => {
  it('lets admin into both whatever the flags say', () => {
    expect(canUseDomain(user('admin', false, false), 'armory')).toBe(true);
    expect(canUseDomain(user('admin', false, false), 'quartermaster')).toBe(true);
  });

  it('gives a logistics user exactly the worlds ticked on the account', () => {
    expect(canUseDomain(user('logistics', true, false), 'armory')).toBe(true);
    expect(canUseDomain(user('logistics', true, false), 'quartermaster')).toBe(false);
    expect(canUseDomain(user('logistics', false, true), 'armory')).toBe(false);
    expect(canUseDomain(user('logistics', false, true), 'quartermaster')).toBe(true);
  });

  it('never opens אפסנאות to any other role, flag or not', () => {
    for (const role of ['viewer', 'SHLISHUT', 'SAMGAD', 'COMPANY_CMDR'] as const) {
      expect(canUseDomain(user(role, true, true), 'quartermaster')).toBe(false);
    }
  });

  it('leaves the armory to the roles that already read it, since it only narrows logistics', () => {
    expect(canUseDomain(user('viewer', true, false), 'armory')).toBe(true);
  });
});

import type { Role } from './types';

/** The two logistics worlds. Mirrors `canUseDomain` on the API, which is the real gate. */
export type Domain = 'armory' | 'quartermaster';

export type DomainSubject = { role: Role; armoryAccess: boolean; quartermasterAccess: boolean };

/**
 * Admin works in both and a logistics user in the worlds ticked on the account. Other roles keep reading the
 * armory through their own role lists (this only narrows logistics there) and never reach אפסנאות.
 */
export function canUseDomain(subject: DomainSubject, domain: Domain): boolean {
  if (subject.role === 'admin') return true;
  if (domain === 'armory') return subject.role === 'logistics' ? subject.armoryAccess : true;
  return subject.role === 'logistics' && subject.quartermasterAccess;
}

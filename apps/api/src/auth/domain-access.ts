import type { AuthUser } from './auth.types';

/** The two logistics worlds. They share soldiers and companies and nothing else. */
export type Domain = 'armory' | 'quartermaster';

type DomainSubject = Pick<AuthUser, 'role' | 'armoryAccess' | 'quartermasterAccess'>;

/**
 * Admin works in both. A logistics user works in the worlds ticked on their account.
 *
 * The armory is also read by viewers and the narrow reserve-duty roles through their own `@Roles` lists, so this
 * only ever narrows a logistics user there; it must not take away what those roles already had. אפסנאות has no
 * such readers: nobody but admin and a logistics user with the flag gets in.
 */
export function canUseDomain(user: DomainSubject, domain: Domain): boolean {
  if (user.role === 'admin') return true;
  if (domain === 'armory') return user.role === 'logistics' ? user.armoryAccess : true;
  return user.role === 'logistics' && user.quartermasterAccess;
}

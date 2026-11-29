import { Role } from '@prisma/client';
import type { CompanyCode } from '../companies/company-code';

/** Claims carried in the access token. */
export type JwtPayload = {
  sub: string;
  username: string;
  role: Role;
  companyScope: CompanyCode | null;
  /** The battalion this session serves. Every query is filtered to it by the database. */
  battalionId: string;
  /** Set only on a platform admin's session inside a battalion that is not their own: the real person's id. */
  actorId?: string;
  /** Issued-at (seconds), set by the JWT library. */
  iat?: number;
  /** Issued-at in milliseconds. `iat` rounds down to the second, which cannot tell a token issued just
   *  before a password change from one issued just after it. */
  iatMs?: number;
};

/** The authenticated user as attached to the request by the JWT guard. */
export type AuthUser = {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  companyScope: CompanyCode | null;
  /** The battalion this session serves. For a platform admin acting inside another battalion, that one. */
  battalionId: string;
  /** Where the person really belongs. Differs from `battalionId` only while acting as another battalion. */
  homeBattalionId: string;
  /** The real person's id while acting as another battalion; null for an ordinary session. */
  actorId: string | null;
  isPlatformAdmin: boolean;
  /** Read from the database on every request (never the token), so changing them applies at once. Use `canUseDomain`. */
  armoryAccess: boolean;
  quartermasterAccess: boolean;
};

/** Refresh tokens carry a token id so a single session can be revoked. */
export type RefreshPayload = {
  sub: string;
  jti: string;
};

/**
 * Every kind of notification the app sends. The catalog is deliberately short: a notification means someone
 * must act or something broke, never that a routine action happened (see docs/feat-notifications-foundation.md
 * for the agreed list and who gets what). Adding a kind here is a product decision, not a code convenience.
 */
export const NOTIFICATION_TYPES = [
  'MESAKEM_NOT_FINISHED',
  'EVENING_COUNT_OPEN',
  'MORNING_COUNT_OPEN',
  'MESAKEM_CORRECTED',
  'JOB_FAILED',
  'QM_RETURN_OVERRIDE',
  'QM_COUNT_MISSING',
  'PERIOD_ENDED_HOLDINGS',
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** Who a notification is for, inside one battalion. A person who fits more than one gets it once. */
export type Audience = 'armory' | 'quartermaster' | 'admins';

import { z } from 'zod';
import { useMeQuery } from './api';
import type { AuthUser } from './types';

/**
 * Typed work that has not been sent yet, kept on the device so that leaving the screen never costs it.
 * In the field a back swipe, a stray tap on the rail, or the browser discarding a background tab all
 * remount the page; the app saves drafts rather than asking "are you sure?", because a prompt tapped
 * through unread protects nothing and no prompt can catch a discarded tab.
 *
 * Signatures are never stored here: a signature is drawn once, for exactly what is on screen.
 */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const envelope = z.object({ savedAt: z.number(), value: z.unknown() });

/** One draft per battalion and person: another operator on the same tablet must not resume someone else's work. */
export function scopeOf(user: Pick<AuthUser, 'id' | 'battalionId'>): string {
  return `${user.battalionId}:${user.id}`;
}

export function useDraftScope(): string | null {
  const { data } = useMeQuery();
  return data ? scopeOf(data.user) : null;
}

function storageKey(name: string, scope: string): string {
  return `draft-v1:${name}:${scope}`;
}

export function readLocalDraft<T>(name: string, scope: string | null, schema: z.ZodType<T>, now = Date.now()): T | null {
  if (scope === null) return null;
  try {
    const raw = localStorage.getItem(storageKey(name, scope));
    if (!raw) return null;
    const outer = envelope.safeParse(JSON.parse(raw));
    if (!outer.success || now - outer.data.savedAt >= MAX_AGE_MS) return null;
    const inner = schema.safeParse(outer.data.value);
    return inner.success ? inner.data : null;
  } catch {
    // Unreadable, or storage blocked (private mode): behave as if there were no draft.
    return null;
  }
}

export function writeLocalDraft<T>(name: string, scope: string | null, value: T, now = Date.now()): void {
  if (scope === null) return;
  try {
    localStorage.setItem(storageKey(name, scope), JSON.stringify({ savedAt: now, value }));
  } catch {
    // Full or blocked: a draft is a convenience, never a reason to break the form.
  }
}

export function clearLocalDraft(name: string, scope: string | null): void {
  if (scope === null) return;
  try {
    localStorage.removeItem(storageKey(name, scope));
  } catch {
    // Blocked storage holds nothing to clear.
  }
}

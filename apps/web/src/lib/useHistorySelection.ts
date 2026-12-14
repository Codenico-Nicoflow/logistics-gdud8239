import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { liveState } from './historyState';

/**
 * The picked row of a list/detail screen, kept in the history entry. On a phone the detail takes the whole screen
 * in place of the list, so picking is a step: back (a swipe, Android's key, the on-screen "back to the list")
 * returns to the list with its search and filters, and to where it was scrolled. On a wide screen both are side by
 * side and picking only replaces the entry, so ten clicks do not take ten backs to leave.
 */

/** The width below which these screens show the detail instead of the list (Tailwind's `lg`). */
const NARROW = '(max-width: 1023.98px)';

function isNarrow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function useHistorySelection(
  key: string,
  /** Chosen on arrival (another screen handed a row over); used until the entry says otherwise. */
  initial: string | null = null,
): [string | null, (id: string | null) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const field = `sel:${key}`;
  const pushedField = `${field}:pushed`;
  const state = isRecord(location.state) ? location.state : {};
  const raw = state[field];
  const selected = typeof raw === 'string' ? raw : raw === null ? null : initial;
  const pushed = state[pushedField] === true;
  const listScroll = useRef<number | null>(null);

  // Back on the list: put it where it was, not at the top or wherever the detail had been scrolled to.
  useEffect(() => {
    if (selected !== null || listScroll.current === null) return;
    const y = listScroll.current;
    listScroll.current = null;
    requestAnimationFrame(() => window.scrollTo(0, y));
  }, [selected]);

  function select(id: string | null): void {
    const here = { pathname: location.pathname, search: location.search, hash: location.hash };
    if (id === null) {
      if (pushed) navigate(-1);
      else navigate(here, { replace: true, state: { ...liveState(location.state), [field]: null } });
      return;
    }
    if (selected === null && isNarrow()) {
      listScroll.current = window.scrollY;
      navigate(here, { state: { ...liveState(location.state), [field]: id, [pushedField]: true } });
      return;
    }
    navigate(here, { replace: true, state: { ...liveState(location.state), [field]: id, [pushedField]: pushed } });
  }

  return [selected, select];
}

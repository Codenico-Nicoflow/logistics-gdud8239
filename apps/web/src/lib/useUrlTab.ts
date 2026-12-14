import { useLocation, useSearchParams } from 'react-router-dom';
import { liveState } from './historyState';

/**
 * A tab or view inside a screen, kept in the address so a reload (or a shared link to a report) opens on it. Written
 * with `replace`: no app makes back undo a tab tap, and a back that steps through five tabs before leaving is a
 * chore. The default is left out of the address.
 */
export function useUrlTab<T extends string>(param: string, values: readonly T[], fallback: T): [T, (next: T) => void] {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const raw = params.get(param);
  const value = values.find((v) => v === raw) ?? fallback;

  function set(next: T): void {
    const updated = new URLSearchParams(params);
    if (next === fallback) updated.delete(param);
    else updated.set(param, next);
    // The entry's state (a flow's step, an open layer, a picked row) stays with it.
    setParams(updated, { replace: true, state: liveState(location.state) });
  }

  return [value, set];
}

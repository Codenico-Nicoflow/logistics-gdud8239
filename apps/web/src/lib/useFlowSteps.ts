import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { liveState } from './historyState';

/**
 * The steps of a flow (ניפוק, אפסנאות, a re-issue) as browser history, so every "back" the platform has — an
 * iPhone or Android edge swipe, Android's back key, a Mac trackpad swipe, a mouse's back button, Alt+← — goes
 * back one step instead of leaving the screen with the work on it. One hook for every flow, so none invents
 * its own idea of back.
 *
 * The step rides in the history entry's state, never in the URL: a signature flow must not be deep-linkable,
 * and the page rebuilds its data from its own state or draft, not from an address.
 *
 * Each pass through a flow is a run. Once it is finished (a form signed), its run is closed: landing on any
 * entry of it again — back from "done", forward, a desktop's history menu — starts a fresh run instead of
 * showing the basket of a form that was already submitted.
 */

type FlowEntry = { name: string; run: string; step: string; depth: number; final: boolean };

const CLOSED_KEY = 'flow-closed-runs-v1';
const closedRuns = new Set<string>(readClosed());

function readClosed(): string[] {
  try {
    const raw = sessionStorage.getItem(CLOSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function closeRun(run: string): void {
  closedRuns.add(run);
  try {
    // A reload must not reopen a signed form either; the newest hundred are plenty for one tab.
    sessionStorage.setItem(CLOSED_KEY, JSON.stringify([...closedRuns].slice(-100)));
  } catch {
    // Blocked storage: the in-memory set still covers this page's life.
  }
}

function newRun(): string {
  return Math.random().toString(36).slice(2, 10);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** One key per flow, so a flow inside a dialog rides on the page's entries without overwriting the page's own step. */
function keyOf(name: string): string {
  return `flow:${name}`;
}

function readEntry(state: unknown, name: string): FlowEntry | null {
  if (!isRecord(state)) return null;
  const f = state[keyOf(name)];
  if (!isRecord(f) || f.name !== name) return null;
  const { run, step, depth, final } = f;
  if (typeof run !== 'string' || typeof step !== 'string' || typeof depth !== 'number') return null;
  return { name, run, step, depth, final: final === true };
}

/** Whatever else the entry carries (a soldier handed over by another screen, an open dialog) is kept. */
function withEntry(state: unknown, entry: FlowEntry): Record<string, unknown> {
  return { ...liveState(state), [keyOf(entry.name)]: entry };
}

export type FlowSteps<S extends string> = {
  step: S;
  /** Forward to a step: a new history entry, so back returns here. */
  go: (step: S) => void;
  /**
   * The on-screen back button. The same as the system's back when the entry before belongs to this run; after a
   * reload or a resumed draft there is none, and a blind history.back() would leave the app, so it moves to `to`
   * in place instead.
   */
  back: (to: S) => void;
  /** The run is over (signed): this entry becomes `step`, and back can never return into the run. */
  finish: (step: S) => void;
  /** A fresh run from the first step, in place of the current entry (a "new form" button). */
  restart: () => void;
  /** Another step of the same run in place of this entry, for a jump that is not a step forward (discarding a draft). */
  replace: (step: S) => void;
};

export function useFlowSteps<S extends string>(
  name: string,
  steps: readonly S[],
  initial: S,
  /**
   * A flow that begins anew each time it mounts (one inside a dialog): an entry left by an earlier opening is not
   * resumed. A page's flow is not fresh, so a reload in the middle of it stays on its step.
   */
  options: { fresh?: boolean } = {},
): FlowSteps<S> {
  const location = useLocation();
  const navigate = useNavigate();
  const [firstKey] = useState(location.key);
  const ownRuns = useRef(new Set<string>());
  const start = steps[0] ?? initial;

  const tagged = readEntry(location.state, name);
  const raw = tagged && options.fresh && !ownRuns.current.has(tagged.run) ? null : tagged;
  const known = raw !== null && steps.some((s) => s === raw.step);
  const closed = raw !== null && closedRuns.has(raw.run) && !raw.final;
  const entry = known && !closed ? raw : null;
  // An entry this flow has not tagged yet: where the screen was opened (which may resume a draft mid-flow), or a
  // later visit to the same address (a tap on the rail), which starts over.
  const fallback: S = location.key === firstKey ? initial : start;
  const step: S = entry ? (steps.find((s) => s === entry.step) ?? start) : closed ? start : fallback;

  function ownRun(): string {
    const id = newRun();
    ownRuns.current.add(id);
    return id;
  }

  const here = { pathname: location.pathname, search: location.search, hash: location.hash };
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (entry || handled.current === location.key) return;
    handled.current = location.key;
    if (closed && raw && raw.depth > 0) {
      // Back into a signed run: skip to where the run began, which then starts afresh.
      navigate(-raw.depth);
      return;
    }
    navigate(here, { replace: true, state: withEntry(location.state, { name, run: ownRun(), step, depth: 0, final: false }) });
    // Everything read here is derived from the location, so the location is what it is keyed on.
  }, [location.key, location.state]);

  function go(next: S): void {
    navigate(here, {
      state: withEntry(location.state, {
        name,
        run: entry?.run ?? ownRun(),
        step: next,
        depth: (entry?.depth ?? 0) + 1,
        final: false,
      }),
    });
  }

  function back(to: S): void {
    if (entry && entry.depth > 0) {
      navigate(-1);
      return;
    }
    navigate(here, {
      replace: true,
      state: withEntry(location.state, { name, run: entry?.run ?? ownRun(), step: to, depth: 0, final: false }),
    });
  }

  function finish(done: S): void {
    const run = entry?.run ?? ownRun();
    closeRun(run);
    navigate(here, {
      replace: true,
      state: withEntry(location.state, { name, run, step: done, depth: entry?.depth ?? 0, final: true }),
    });
  }

  function restart(): void {
    navigate(here, {
      replace: true,
      state: withEntry(location.state, { name, run: ownRun(), step: start, depth: 0, final: false }),
    });
  }

  function replace(to: S): void {
    navigate(here, {
      replace: true,
      state: withEntry(location.state, { name, run: entry?.run ?? ownRun(), step: to, depth: entry?.depth ?? 0, final: false }),
    });
  }

  return { step, go, back, finish, restart, replace };
}

/** For tests: forget closed runs between cases. */
export function resetClosedRunsForTests(): void {
  closedRuns.clear();
}

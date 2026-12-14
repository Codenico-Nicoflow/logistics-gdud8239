import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { liveState } from './historyState';

/**
 * Makes "back" close whatever is open over the page (a dialog, the phone menu) instead of leaving the page under
 * it. On Android the back key is how a sheet is dismissed, and an iPhone user swipes for the same thing; without
 * this the swipe took the page away and left the dialog's work behind.
 *
 * Opening pushes a history entry marked with this layer's id (merged into the entry's state, so a flow's step on
 * the page below rides along). Back pops it and the layer closes. Closed any other way (its own button), the layer
 * takes its entries back off history, so the next back is not swallowed by an entry that shows nothing new.
 * Rendered only while the layer is open.
 */

const MARK = 'layers';
let seq = 0;
/** Layers that are mounted. Checked a tick after an unmount, so React's dev-mode remount does not pop history. */
const alive = new Set<string>();

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function layersOf(state: unknown): string[] {
  if (!isRecord(state)) return [];
  const v = state[MARK];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * Where history should go back to once every layer closed in this tick has had its say. Two dialogs closed in one
 * tap (a confirmation and the dialog under it) each want their entries gone; going back once to the lowest point
 * is right, going back twice overshoots into the page before.
 */
let popTo: number | null = null;

function popBackTo(index: number): void {
  const first = popTo === null;
  popTo = popTo === null ? index : Math.min(popTo, index);
  if (!first) return;
  setTimeout(() => {
    const target = popTo;
    popTo = null;
    const now = historyIndex();
    if (target !== null && now !== null && target < now) window.history.go(target - now);
  }, 0);
}

/** React Router's own position in the browser's history; absent outside a browser router. */
function historyIndex(): number | null {
  const s: unknown = window.history.state;
  return isRecord(s) && typeof s.idx === 'number' ? s.idx : null;
}

export function BackCloses({ onClose }: { onClose: () => void }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [id] = useState(() => `l${++seq}`);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushed = useRef(false);
  const openedAt = useRef<number | null>(null);
  const lastSeen = useRef<number | null>(null);
  const openedPath = useRef(location.pathname);
  const closedByBack = useRef(false);
  // Until the pushed entry has been rendered, the location still is the one before it: that is not a back.
  const seenMine = useRef(false);

  useEffect(() => {
    alive.add(id);
    if (!pushed.current) {
      pushed.current = true;
      navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        {
          state: (() => {
            const now = liveState(location.state);
            return { ...now, [MARK]: [...layersOf(now), id] };
          })(),
        },
      );
      openedAt.current = historyIndex();
      lastSeen.current = openedAt.current;
    }
    return () => {
      alive.delete(id);
      setTimeout(() => {
        if (alive.has(id) || closedByBack.current) return;
        takeEntriesBack();
      }, 0);
    };
    // Once per opening.
  }, []);

  function takeEntriesBack(): void {
    const now = historyIndex();
    const here = layersOf(isRecord(window.history.state) ? window.history.state.usr : null);
    // Gone to another screen from inside the layer, or something new was pushed in the same tap that closed it:
    // popping now would undo that, so the entry stays (one extra back is the lesser harm).
    if (window.location.pathname !== openedPath.current || !here.includes(id)) return;
    if (now === null || openedAt.current === null || lastSeen.current === null || now > lastSeen.current) return;
    popBackTo(openedAt.current - 1);
  }

  useEffect(() => {
    if (layersOf(location.state).includes(id)) {
      seenMine.current = true;
      lastSeen.current = historyIndex();
      return;
    }
    // The entry is gone from under us: back (or a jump to another screen from inside). Close.
    if (seenMine.current && !closedByBack.current) {
      closedByBack.current = true;
      onCloseRef.current();
    }
  }, [location.key, location.state, id]);

  return null;
}

import { useEffect, useState } from 'react';
import { he } from '../i18n/he';

/** Any input carrying this attribute joins the previous/next chain of the bar below. */
export const FIELD_NAV_ATTR = 'data-field-nav';

const SELECTOR = `input[${FIELD_NAV_ATTR}]`;

/** Only the fields currently on screen: a screen renders its phone cards and its desktop table, one of them hidden. */
function navFields(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>(SELECTOR)).filter((el) => el.getClientRects().length > 0 && !el.disabled);
}

function moveFrom(current: HTMLInputElement, step: 1 | -1): void {
  const fields = navFields();
  const target = fields[fields.indexOf(current) + step];
  if (!target) return;
  target.focus();
  target.select();
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function isNavField(el: EventTarget | null): el is HTMLInputElement {
  return el instanceof HTMLInputElement && el.hasAttribute(FIELD_NAV_ATTR);
}

/**
 * A phone's number pad has no return key, so filling a long list of counts meant tapping every field. While a
 * marked field has focus this bar rides just above the keyboard with previous / next, and Enter (a hardware or
 * desktop keyboard) goes to the next field too. It is only shown on touch screens: a desk keyboard has Tab.
 */
export function FieldNavBar() {
  const [current, setCurrent] = useState<HTMLInputElement | null>(null);
  const [bottom, setBottom] = useState(0);
  const [touch] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);

  useEffect(() => {
    const onFocusIn = (e: FocusEvent): void => {
      if (isNavField(e.target)) setCurrent(e.target);
    };
    const onFocusOut = (): void => {
      // Focus is momentarily nowhere while it hops between fields; only hide when it really left them.
      setTimeout(() => {
        if (!isNavField(document.activeElement)) setCurrent(null);
      }, 0);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || !isNavField(e.target)) return;
      e.preventDefault();
      moveFrom(e.target, e.shiftKey ? -1 : 1);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const place = (): void => setBottom(Math.max(0, window.innerHeight - (vv.offsetTop + vv.height)));
    place();
    vv.addEventListener('resize', place);
    vv.addEventListener('scroll', place);
    return () => {
      vv.removeEventListener('resize', place);
      vv.removeEventListener('scroll', place);
    };
  }, []);

  if (!touch || !current) return null;
  const fields = navFields();
  const at = fields.indexOf(current);
  const hasPrev = at > 0;
  const hasNext = at >= 0 && at < fields.length - 1;

  // pointerdown is cancelled so the tap never steals focus, which would drop the keyboard between fields.
  const keep = (e: { preventDefault: () => void }): void => e.preventDefault();
  const btn = 'flex h-11 flex-1 items-center justify-center rounded-ctl border border-rule-strong bg-card-raised text-body font-semibold disabled:opacity-40';

  return (
    <div
      role="toolbar"
      aria-label={he.fieldNav.label}
      style={{ bottom }}
      className="fixed inset-x-0 z-50 flex gap-2 border-t border-rule bg-card px-3 py-2 shadow-lg"
    >
      <button type="button" className={btn} disabled={!hasPrev} onPointerDown={keep} onClick={() => moveFrom(current, -1)}>
        {he.fieldNav.prev}
      </button>
      <button type="button" className={btn} disabled={!hasNext} onPointerDown={keep} onClick={() => moveFrom(current, 1)}>
        {he.fieldNav.next}
      </button>
      <button type="button" className={btn} onPointerDown={keep} onClick={() => current.blur()}>
        {he.fieldNav.done}
      </button>
    </div>
  );
}

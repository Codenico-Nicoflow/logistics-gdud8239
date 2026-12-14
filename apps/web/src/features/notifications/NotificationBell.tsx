import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useMarkAllNotificationsReadMutation, useMarkNotificationReadMutation, useNotificationsQuery } from '../../lib/api';
import { Tag } from '../../components/ui';
import { he } from '../../i18n/he';
import { addressOf } from '../../app/navConfig';
import type { NotificationItem } from '../../lib/types';

const t = he.notifications.bell;
/** Polling, not a socket (decided): nothing here is second-sensitive, and the push already carries what is urgent. */
const POLL_MS = 60_000;

export function BellIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <path
        d="M5 8.5a5 5 0 0 1 10 0c0 3.2.9 4.8 1.6 5.6a.5.5 0 0 1-.4.9H3.8a.5.5 0 0 1-.4-.9C4.1 13.3 5 11.7 5 8.5Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M8.2 17.2a2 2 0 0 0 3.6 0" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function ago(iso: string, now: number): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return t.now;
  if (minutes < 60) return t.minutesAgo(minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t.hoursAgo(hours);
  return t.daysAgo(Math.floor(hours / 24));
}

/**
 * The bell: what was sent to this person, newest first. The same notifications the push delivered, so one that
 * never reached a phone (switched off, blocked) still waits here.
 */
export function NotificationBell() {
  const { data, refetch } = useNotificationsQuery(undefined, { pollingInterval: POLL_MS, skipPollingIfUnfocused: true });
  const [markRead] = useMarkNotificationReadMutation();
  const [markAll] = useMarkAllNotificationsReadMutation();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const unread = data?.unread ?? 0;

  // A push that lands while the app is open is news for the bell too, without waiting for the next poll.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (e: MessageEvent<unknown>): void => {
      if (typeof e.data === 'object' && e.data !== null && (e.data as { kind?: unknown }).kind === 'push') void refetch();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [refetch]);

  // The badge pops once when the count goes up, not on every render.
  const previous = useRef(unread);
  const [pop, setPop] = useState(0);
  useEffect(() => {
    if (unread > previous.current) setPop((n) => n + 1);
    previous.current = unread;
  }, [unread]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function openItem(n: NotificationItem): void {
    if (!n.readAt) void markRead(n.id);
    setOpen(false);
    if (n.url) navigate(n.url);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={t.open(unread)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="liquid-glass relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-transform active:scale-90"
      >
        <BellIcon className="h-5 w-5" />
        {unread > 0 && (
          <span
            key={pop}
            className="bell-badge-pop absolute -end-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-brass-bright px-1 text-micro font-bold leading-none text-ink shadow-[0_0_0_2px_rgba(15,26,22,0.9)]"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50" onClick={() => setOpen(false)}>
            <div
              role="dialog"
              aria-label={t.title}
              onClick={(e) => e.stopPropagation()}
              // A phone: a full-width sheet under the bar. A desk: a card beside the rail, level with the bell.
              className="bell-panel fixed inset-x-2 top-[calc(3.75rem+var(--safe-top))] flex max-h-[calc(100dvh-5rem-var(--safe-top))] flex-col overflow-hidden rounded-panel border border-white/60 bg-[rgba(255,255,255,0.97)] shadow-lift sm:inset-x-auto sm:end-4 sm:w-[24rem] lg:end-auto lg:start-[17.75rem] lg:top-4 lg:max-h-[calc(100dvh-2rem)]"
            >
              <div className="flex items-center justify-between gap-2 border-b border-rule px-4 py-3">
                <h2 className="text-lead font-bold">{t.title}</h2>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAll()}
                    className="min-h-11 rounded-ctl px-2 text-meta font-semibold text-field-dark transition-colors hover:bg-field-wash"
                  >
                    {t.readAll}
                  </button>
                )}
              </div>
              {!data || data.items.length === 0 ? (
                <p className="px-4 py-10 text-center text-meta text-graphite">{t.empty}</p>
              ) : (
                <ul className="scroll-slim min-h-0 flex-1 divide-y divide-rule overflow-y-auto overscroll-contain">
                  {data.items.map((n, i) => (
                    <BellRow key={n.id} n={n} index={i} onOpen={openItem} />
                  ))}
                </ul>
              )}
              <Link
                to={addressOf('notifications')}
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center justify-center border-t border-rule text-meta font-semibold text-ink-soft transition-colors hover:bg-card"
              >
                {t.settings}
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function BellRow({ n, index, onOpen }: { n: NotificationItem; index: number; onOpen: (n: NotificationItem) => void }) {
  const unread = n.readAt === null;
  const resolved = n.resolvedAt !== null;
  return (
    <li className="bell-item" style={{ '--i': Math.min(index, 10) } as CSSProperties}>
      <button
        type="button"
        onClick={() => onOpen(n)}
        className={`flex w-full items-start gap-3 px-4 py-3 text-start transition-colors hover:bg-card ${resolved ? 'opacity-60' : ''}`}
      >
        <span
          aria-hidden="true"
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full transition-colors ${unread ? 'bg-brass-bright shadow-[0_0_8px_var(--brass-bright)]' : 'bg-transparent'}`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className={`min-w-0 flex-1 truncate text-body ${unread ? 'font-bold' : 'font-semibold'}`}>{n.title}</span>
            {resolved && <Tag tone="field">{t.resolved}</Tag>}
          </span>
          <span className="mt-0.5 block text-meta text-ink-soft">{n.body}</span>
          <span className="mt-1 block text-micro text-graphite">{ago(n.createdAt, Date.now())}</span>
        </span>
      </button>
    </li>
  );
}

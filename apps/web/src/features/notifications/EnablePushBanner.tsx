import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { addressOf } from '../../app/navConfig';
import { useDevicePush } from './useDevicePush';
import { BellIcon } from './NotificationBell';

const t = he.notifications.banner;
const DISMISSED_KEY = 'pushBannerDismissedAt';
const QUIET_MS = 30 * 86_400_000;

function dismissedRecently(): boolean {
  const at = Number(localStorage.getItem(DISMISSED_KEY) ?? 0);
  return Date.now() - at < QUIET_MS;
}

/**
 * A device that could get notifications and does not: one line at the top, once, until turned on or waved off
 * for 30 days. Without it a soldier's phone simply never hears from the app, and nobody notices.
 */
export function EnablePushBanner() {
  const { device, publicKey, busy, enable } = useDevicePush();
  const [hidden, setHidden] = useState(dismissedRecently);
  const toast = useToast();
  const { pathname } = useLocation();

  // The settings screen already says all of this, with the buttons.
  if (hidden || pathname === addressOf('notifications') || !publicKey) return null;
  if (device !== 'off' && device !== 'needsInstall') return null;
  const install = device === 'needsInstall';

  function dismiss(): void {
    localStorage.setItem(DISMISSED_KEY, String(Date.now()));
    setHidden(true);
  }

  async function turnOn(): Promise<void> {
    const result = await enable();
    if (result.ok) {
      toast.success({ title: he.notifications.enabled });
      setHidden(true);
    } else toast.error({ title: result.message });
  }

  return (
    <div role="status" className="view-in mb-4 flex flex-wrap items-center gap-3 rounded-panel border border-brass/30 bg-brass-wash px-4 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brass-bright/20 text-brass">
        <BellIcon />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold">{install ? t.install : t.enable}</p>
        <p className="text-meta text-ink-soft">{install ? t.installBody : t.enableBody}</p>
      </div>
      <div className="flex gap-2">
        {!install && (
          <Button size="sm" disabled={busy} onClick={() => void turnOn()}>
            {t.action}
          </Button>
        )}
        <Button size="sm" variant="quiet" onClick={dismiss}>
          {t.dismiss}
        </Button>
      </div>
    </div>
  );
}

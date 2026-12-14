import { useCallback, useEffect, useState } from 'react';
import { usePushStatusQuery, useSubscribePushMutation, useUnsubscribePushMutation } from '../../lib/api';
import { apiErrorMessage } from '../../components/ui';
import { he } from '../../i18n/he';
import { devicePushState, subscribeDevice, unsubscribeDevice, type DevicePushState } from '../../lib/push';

export type EnableResult = { ok: true } | { ok: false; message: string };

/**
 * This device's push state and the two things a person can do with it. Shared by the settings screen and the
 * sign-in banner, so both register a device the same way.
 */
export function useDevicePush(): {
  device: DevicePushState | null;
  publicKey: string | null | undefined;
  devices: number | undefined;
  busy: boolean;
  enable: () => Promise<EnableResult>;
  disable: () => Promise<void>;
} {
  const { data: status } = usePushStatusQuery();
  const [subscribe] = useSubscribePushMutation();
  const [unsubscribe] = useUnsubscribePushMutation();
  const [device, setDevice] = useState<DevicePushState | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    void devicePushState().then(setDevice);
  }, []);
  useEffect(refresh, [refresh]);

  // Called straight from a tap: subscribeDevice asks for permission before awaiting anything else, as iOS requires.
  async function enable(): Promise<EnableResult> {
    const key = status?.publicKey;
    if (!key) return { ok: false, message: he.notifications.serverOff };
    setBusy(true);
    try {
      const result = await subscribeDevice(key);
      if (!result.ok) return { ok: false, message: result.reason === 'denied' ? he.notifications.deniedNow : he.notifications.failed };
      const { endpoint, keys } = result.subscription;
      if (!endpoint || !keys?.p256dh || !keys.auth) return { ok: false, message: he.notifications.failed };
      const saved = await subscribe({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
      if (saved.error) return { ok: false, message: apiErrorMessage(saved.error) ?? he.notifications.failed };
      return { ok: true };
    } finally {
      setBusy(false);
      refresh();
    }
  }

  async function disable(): Promise<void> {
    setBusy(true);
    try {
      const endpoint = await unsubscribeDevice();
      if (endpoint) await unsubscribe(endpoint);
    } finally {
      setBusy(false);
      refresh();
    }
  }

  return { device, publicKey: status?.publicKey, devices: status?.devices, busy, enable, disable };
}

import { useCallback, useEffect, useState } from 'react';
import { usePushStatusQuery, useSendTestPushMutation, useSubscribePushMutation, useUnsubscribePushMutation } from '../../lib/api';
import { apiErrorMessage, Button, Panel, Spinner, Tag } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import { devicePushState, subscribeDevice, unsubscribeDevice, type DevicePushState } from '../../lib/push';

const TONE: Record<DevicePushState, 'neutral' | 'field' | 'oxide' | 'brass'> = {
  unsupported: 'neutral',
  needsInstall: 'brass',
  denied: 'oxide',
  off: 'brass',
  on: 'field',
};

/**
 * Turning push on for this device, and proving it arrives with the app closed. What the app will notify about,
 * and to whom, comes later on top of this. See docs/feat-push-spike.md.
 */
export function NotificationsPage() {
  const { data: status, isLoading } = usePushStatusQuery();
  const [subscribe] = useSubscribePushMutation();
  const [unsubscribe] = useUnsubscribePushMutation();
  const [sendTest, { isLoading: sending }] = useSendTestPushMutation();
  const [device, setDevice] = useState<DevicePushState | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  const refresh = useCallback(() => {
    void devicePushState().then(setDevice);
  }, []);
  useEffect(refresh, [refresh]);

  if (isLoading || !status || device === null) return <Spinner />;
  const publicKey = status.publicKey;
  // The browser may hold a subscription the server lost (a reset database, another account): offer to resend it.
  const canEnable = publicKey !== null && (device === 'off' || (device === 'on' && status.devices === 0));

  async function enable(key: string): Promise<void> {
    setBusy(true);
    const result = await subscribeDevice(key);
    if (!result.ok) {
      setBusy(false);
      refresh();
      return toast.error({ title: result.reason === 'denied' ? he.notifications.deniedNow : he.notifications.failed });
    }
    const { endpoint, keys } = result.subscription;
    const saved = endpoint && keys?.p256dh && keys.auth ? await subscribe({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }) : null;
    setBusy(false);
    refresh();
    if (!saved || saved.error) return toast.error({ title: (saved && apiErrorMessage(saved.error)) ?? he.notifications.failed });
    toast.success({ title: he.notifications.enabled });
  }

  async function disable(): Promise<void> {
    setBusy(true);
    const endpoint = await unsubscribeDevice();
    if (endpoint) await unsubscribe(endpoint);
    setBusy(false);
    refresh();
    toast.success({ title: he.notifications.disabled });
  }

  async function test(): Promise<void> {
    const result = await sendTest();
    if (result.error) return toast.error({ title: apiErrorMessage(result.error) ?? he.toast.failed });
    const o = result.data;
    if (!o) return toast.error({ title: he.toast.failed });
    if (o.sent + o.removed + o.failed === 0) return toast.error({ title: he.notifications.testNone });
    toast.success({ title: he.notifications.testSent(o) });
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-display font-bold">{he.notifications.title}</h1>
        <p className="mt-1 text-ink-soft">{he.notifications.subtitle}</p>
      </div>

      {publicKey === null && (
        <p role="alert" className="text-meta text-oxide">
          {he.notifications.serverOff}
        </p>
      )}

      <Panel>
        <div className="space-y-3 px-4 py-4">
          <span className="flex items-center gap-2">
            <span className="text-body font-semibold">{he.notifications.thisDevice}</span>
            <Tag tone={TONE[device]}>{he.notifications.states[device]}</Tag>
          </span>
          <p className="text-meta text-graphite">{he.notifications.about[device]}</p>
          <div className="flex flex-wrap gap-2">
            {canEnable && (
              <Button disabled={busy} onClick={() => void enable(publicKey)}>
                {he.notifications.enable}
              </Button>
            )}
            {device === 'on' && (
              <Button variant="quiet" disabled={busy} onClick={() => void disable()}>
                {he.notifications.disable}
              </Button>
            )}
          </div>
        </div>
      </Panel>

      <Panel>
        <div className="space-y-3 px-4 py-4">
          <p className="text-body font-semibold">{he.notifications.devices(status.devices)}</p>
          <p className="text-meta text-graphite">{he.notifications.testHint}</p>
          <Button disabled={sending || publicKey === null || status.devices === 0} onClick={() => void test()}>
            {he.notifications.test}
          </Button>
        </div>
      </Panel>
    </div>
  );
}

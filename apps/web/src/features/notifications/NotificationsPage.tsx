import { useSendTestPushMutation } from '../../lib/api';
import { apiErrorMessage, Button, Panel, Spinner, Tag } from '../../components/ui';
import { useToast } from '../../components/toast';
import { he } from '../../i18n/he';
import type { DevicePushState } from '../../lib/push';
import { useDevicePush } from './useDevicePush';

const TONE: Record<DevicePushState, 'neutral' | 'field' | 'oxide' | 'brass'> = {
  unsupported: 'neutral',
  needsInstall: 'brass',
  denied: 'oxide',
  off: 'brass',
  on: 'field',
};

/**
 * Each person turns push on for their own devices. The test send stays an admin's: it is for proving delivery,
 * not something a logistics soldier needs. See docs/feat-notifications-foundation.md.
 */
export function NotificationsPage({ isAdmin }: { isAdmin: boolean }) {
  const { device, publicKey, devices, busy, enable, disable } = useDevicePush();
  const [sendTest, { isLoading: sending }] = useSendTestPushMutation();
  const toast = useToast();

  if (device === null || publicKey === undefined || devices === undefined) return <Spinner />;
  // The browser may hold a subscription the server lost (a reset database, another account): offer to resend it.
  const canEnable = publicKey !== null && (device === 'off' || (device === 'on' && devices === 0));

  async function turnOn(): Promise<void> {
    const result = await enable();
    if (result.ok) toast.success({ title: he.notifications.enabled });
    else toast.error({ title: result.message });
  }

  async function turnOff(): Promise<void> {
    await disable();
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
              <Button disabled={busy} onClick={() => void turnOn()}>
                {he.notifications.enable}
              </Button>
            )}
            {device === 'on' && (
              <Button variant="quiet" disabled={busy} onClick={() => void turnOff()}>
                {he.notifications.disable}
              </Button>
            )}
          </div>
        </div>
      </Panel>

      <Panel>
        <div className="space-y-3 px-4 py-4">
          <p className="text-body font-semibold">{he.notifications.devices(devices)}</p>
          {isAdmin && (
            <>
              <p className="text-meta text-graphite">{he.notifications.testHint}</p>
              <Button disabled={sending || publicKey === null || devices === 0} onClick={() => void test()}>
                {he.notifications.test}
              </Button>
            </>
          )}
        </div>
      </Panel>
    </div>
  );
}

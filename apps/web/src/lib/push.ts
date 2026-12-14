/**
 * The browser half of Web Push. On iPhone this only exists inside the app opened from the home screen
 * (iOS 16.4+): a Safari tab has no PushManager at all, which is why "needsInstall" is its own state.
 */

export type DevicePushState =
  | 'unsupported' // this browser cannot receive push
  | 'needsInstall' // iPhone/iPad in a Safari tab: add to the home screen first
  | 'denied' // the user blocked notifications; only the device settings can undo it
  | 'off' // can be turned on with a tap
  | 'on'; // this device is registered

type IosNavigator = Navigator & { standalone?: boolean };

function isIos(): boolean {
  // iPadOS reports itself as a Mac; touch points tell them apart.
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (navigator as IosNavigator).standalone === true || (window.matchMedia?.('(display-mode: standalone)').matches ?? false);
}

function hasPush(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

/** Registered once at startup; push is the worker's only job, so failing here only means no notifications. */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function devicePushState(): Promise<DevicePushState> {
  if (!hasPush()) return isIos() && !isStandalone() ? 'needsInstall' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return (await currentSubscription()) ? 'on' : 'off';
}

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type SubscribeResult = { ok: true; subscription: PushSubscriptionJSON } | { ok: false; reason: 'denied' | 'failed' };

/**
 * Must run straight from a tap: iOS shows the permission prompt only for a user gesture, so the permission is
 * asked before anything else is awaited.
 */
export async function subscribeDevice(publicKey: string): Promise<SubscribeResult> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'denied' };
  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
    return { ok: true, subscription: sub.toJSON() };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** The endpoint that was dropped, for the server to forget; null when the device had none. */
export async function unsubscribeDevice(): Promise<string | null> {
  const sub = await currentSubscription();
  if (!sub) return null;
  await sub.unsubscribe();
  return sub.endpoint;
}

/**
 * The push services browsers actually hand out. The server POSTs to whatever endpoint a client registers, so
 * an endpoint anywhere else (an internal address, someone else's server) would turn the API into a request
 * relay: only https URLs on these hosts are accepted.
 */
const PUSH_HOSTS: readonly RegExp[] = [
  /^web\.push\.apple\.com$/, // Safari, and every home-screen app on iPhone
  /^fcm\.googleapis\.com$/, // Chrome, Android
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^[a-z0-9-]+\.notify\.windows\.com$/, // Edge
];

export function isPushEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.port === '' && url.username === '' && PUSH_HOSTS.some((h) => h.test(url.hostname));
}

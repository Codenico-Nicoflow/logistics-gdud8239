/**
 * The state of the history entry the browser is on right now. Two effects of one render can both write the entry
 * (a dialog opening its layer while a flow inside it tags its first step); each must merge into what the other just
 * wrote, not into the location it rendered with. React Router keeps an entry's state under `usr`; outside a browser
 * router (tests) the rendered location is all there is.
 */
export function liveState(rendered: unknown): Record<string, unknown> {
  const s: unknown = window.history.state;
  if (typeof s === 'object' && s !== null && 'usr' in s) {
    const usr: unknown = s.usr;
    if (typeof usr === 'object' && usr !== null) return { ...usr };
    return {};
  }
  return typeof rendered === 'object' && rendered !== null ? { ...rendered } : {};
}

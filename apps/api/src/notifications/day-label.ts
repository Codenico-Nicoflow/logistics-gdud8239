/** `2026-12-14` → `14.12.26`, the way dates are said in a notification's one line. */
export function dayLabel(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y?.slice(2)}`;
}

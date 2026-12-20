import { he } from '../../i18n/he';

/**
 * The receipt number is what the armory looks for first (it is on the note beside the weapon), so it is the same
 * loud badge on every list and detail header instead of plain small text. A missing one reads as a gap, not as blank.
 */
export function ReceiptBadge({ value, size = 'md' }: { value: string | null; size?: 'md' | 'lg' }) {
  const big = size === 'lg' ? 'px-3 py-1 text-body' : 'px-2 py-0.5 text-meta';
  if (!value) {
    return <span className={`inline-block whitespace-nowrap rounded-ctl border border-dashed border-rule text-graphite ${big}`}>{he.receiptNo.none}</span>;
  }
  return (
    <span
      title={he.receiptNo.badgeTitle}
      className={`serial inline-flex items-baseline gap-1.5 whitespace-nowrap rounded-ctl border border-brass/40 bg-brass-wash font-bold ${big}`}
    >
      <span className="text-micro font-semibold text-graphite">{he.receiptNo.short}</span>
      {value}
    </span>
  );
}

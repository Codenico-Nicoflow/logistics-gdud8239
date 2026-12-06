import { describe, expect, it } from 'vitest';
import { buildMesakemPdf } from './mesakem-pdf';
import type { MesakemRow } from './mesakem.service';

const row = (over: Partial<MesakemRow>): MesakemRow => ({
  itemId: 'i1',
  itemName: 'נגב',
  category: 'WEAPON',
  issued: 3,
  stored: 0,
  authorizedQty: 10,
  onHandQty: 10,
  yamahQty: 0,
  repairQty: 0,
  nashkiyaQty: 7,
  gap: 0,
  ...over,
});

describe('mesakem pdf', () => {
  it('is a PDF that carries its own Hebrew font, so a phone preview has letters, not boxes', async () => {
    const buf = await buildMesakemPdf({
      rows: [row({}), row({ itemId: 'i2', itemName: 'מאג', gap: 2 }), row({ itemId: 'i3', nashkiyaQty: null, gap: null })],
      dateLabel: 'יום ראשון, 06.12.2026',
      unitName: 'גדוד 8239',
      generatedAt: '06/12/2026, 20:00',
      correction: false,
    });
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    // Fonts are embedded as subsets whose names carry the family.
    expect(buf.toString('latin1')).toMatch(/NotoSansHebrew/);
  });

  it('runs onto more pages when the list is long', async () => {
    const rows = Array.from({ length: 80 }, (_, i) => row({ itemId: `i${i}`, itemName: `פריט ${i}` }));
    const buf = await buildMesakemPdf({ rows, dateLabel: 'x', unitName: 'y', generatedAt: 'z', correction: true });
    expect((buf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThan(1);
  });
});

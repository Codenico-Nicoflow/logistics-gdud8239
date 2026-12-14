import { describe, expect, it } from 'vitest';
import { buildHoldingsPdf, type HoldingsPdfInput } from './holdings-pdf';

const input = (soldiers: number): HoldingsPdfInput => ({
  unitName: 'גדוד 8239',
  dateLabel: 'יום ראשון 14.12.2026',
  generatedAt: '14.12.2026 18:00',
  kpis: [{ label: 'יחידות חתומות', value: 7 }, { label: 'חיילים עם ציוד', value: soldiers }],
  companies: [
    {
      name: 'א',
      soldiers: Array.from({ length: soldiers }, (_, i) => ({
        name: `חייל ${i}`,
        personalNumber: `70000${i}`,
        lines: [{ item: 'M-4', serial: `16${i}`, quantity: 1, stored: i % 2 }, { item: 'מחסנית', serial: '', quantity: 5, stored: 0 }],
      })),
    },
  ],
});

const pages = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('holdings PDF', () => {
  it('is a PDF with the Hebrew font embedded, one page for a small company', async () => {
    const pdf = await buildHoldingsPdf(input(3));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pages(pdf)).toBe(1);
    expect(pdf.toString('latin1')).toMatch(/NotoSansHebrew|Noto/i);
  });

  it('continues on further pages for a big company and for none at all', async () => {
    expect(pages(await buildHoldingsPdf(input(60)))).toBeGreaterThan(1);
    expect(pages(await buildHoldingsPdf({ ...input(0), companies: [] }))).toBe(1);
  });
});

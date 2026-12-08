import { describe, expect, it } from 'vitest';
import { buildIssueFormsPdf } from './issue-form-pdf';
import type { FormForPrint } from './issue-form.html';

const unit = { number: '8239', name: 'גדוד 8239' } as Parameters<typeof buildIssueFormsPdf>[1];

function form(lines: number, signatureImage: string | null): FormForPrint {
  return {
    formNo: 1,
    soldierNameSnapshot: 'דניאל כהן',
    personalNumberSnapshot: '1234567',
    companySnapshot: 'A',
    phoneSnapshot: null,
    receiptNo: null,
    signatureImage,
    signedAt: new Date('2026-12-08T10:00:00Z'),
    issuedByNameSnapshot: 'ישראל ישראלי',
    issuerPersonalNumber: null,
    notes: null,
    lines: Array.from({ length: lines }, (_, i) => ({
      itemNameSnapshot: `M16 רובה ${i + 1}`,
      serialSnapshot: `12${i}`,
      unitOfMeasure: 'יח׳',
      quantity: 1,
      lineNotes: null,
    })),
  };
}

const pages = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

describe('issue form PDF', () => {
  it('is a PDF with one page for a short form', async () => {
    const pdf = await buildIssueFormsPdf([form(3, null)], unit, () => 'פלוגה א', 't');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pages(pdf)).toBe(1);
  });

  it('continues a long form on further whole sheets', async () => {
    const pdf = await buildIssueFormsPdf([form(30, null)], unit, () => undefined, 't');
    expect(pages(pdf)).toBe(3);
  });

  it('starts each form of a batch on its own page', async () => {
    const pdf = await buildIssueFormsPdf([form(2, null), form(2, null)], unit, () => undefined, 't');
    expect(pages(pdf)).toBe(2);
  });

  it('survives a stored signature that does not decode', async () => {
    const pdf = await buildIssueFormsPdf([form(2, 'data:image/png;base64,AAAA')], unit, () => undefined, 't');
    expect(pages(pdf)).toBe(1);
  });
});

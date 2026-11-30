import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { AuthUser } from '../../auth/auth.types';
import { PrismaService } from '../../prisma/prisma.service';
import { QmFormsService } from '../qm-forms.service';
import { syncStockQty } from '../sync-stock-qty';
import { normalizeName } from './normalize';
import { parseWorkbook } from './parse-workbook';
import { planImport, type ImportPlan, type ImportState } from './plan-import';

/** An .xlsx is a zip file: it starts with these two bytes. Anything else is refused before a parser sees it. */
const ZIP_MAGIC = [0x50, 0x4b];

export type ImportResult = { itemsCreated: number; itemsReordered: number; forms: number; rasapsSet: number; units: number };

/**
 * The one-time move from the spreadsheet. `preview` reads the file and says what would happen, without saving
 * anything. `commit` does it, all in one transaction or not at all, and refuses while anything blocks it.
 * Both come from the same plan, and the plan only ever adds: it creates items that do not exist, gives each soldier who
 * has no form an unsigned opening form, and names a רס"פ where there is none. It never changes an existing item's
 * stock and never touches a soldier who already has forms, so it is safe to run again after fixing what it reported.
 */
@Injectable()
export class QmImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly forms: QmFormsService,
  ) {}

  async preview(file: Buffer): Promise<{ plan: ImportPlan }> {
    return { plan: await this.planOf(file) };
  }

  async commit(file: Buffer, actor: AuthUser): Promise<{ plan: ImportPlan; result: ImportResult }> {
    const plan = await this.planOf(file);
    if (plan.problems.some((p) => p.level === 'blocking')) {
      throw new ConflictException({ message: 'יש בעיות שחוסמות את הייבוא. תקנו אותן ונסו שוב', plan });
    }

    const result = await this.prisma.$transaction(
      async (tx): Promise<ImportResult> => {
        const itemId = new Map<string, string>();
        let itemsCreated = 0;
        let itemsReordered = 0;
        for (const item of plan.items) {
          if (item.existingId) {
            itemId.set(item.name, item.existingId);
            // Only the place in the list: an existing item's stock and settings are never touched by the import.
            if (item.reorder) {
              await tx.qmItem.update({ where: { id: item.existingId }, data: { sortOrder: item.sortOrder } });
              itemsReordered += 1;
            }
            continue;
          }
          const created = await tx.qmItem.create({ data: { name: item.name, showInGrid: item.showInGrid, sortOrder: item.sortOrder } });
          itemId.set(item.name, created.id);
          itemsCreated += 1;
          if (item.stock > 0) {
            await tx.qmMovement.create({
              data: {
                itemId: created.id,
                itemNameSnapshot: created.name,
                kind: 'OPENING',
                quantity: item.stock,
                reason: 'יתרת פתיחה: מיובא מקובץ אקסל',
                actorUserId: actor.id,
                actorNameSnapshot: actor.displayName,
              },
            });
            await syncStockQty(tx, created.id);
          }
        }

        let formsWritten = 0;
        let units = 0;
        for (const s of plan.soldiers) {
          if (s.status !== 'import' || !s.soldierId || s.lines.length === 0) continue;
          const lines = s.lines.flatMap((l) => {
            const id = itemId.get(l.item);
            return id ? [{ itemId: id, quantity: l.quantity, ...(l.note ? { lineNotes: l.note } : {}) }] : [];
          });
          await this.forms.openingBalance(tx, { soldierId: s.soldierId, lines, actor });
          formsWritten += 1;
          units += lines.reduce((sum, l) => sum + l.quantity, 0);
        }

        let rasapsSet = 0;
        for (const r of plan.rasaps) {
          if (!r.willSet || !r.soldierId) continue;
          await tx.qmCompanyRasap.create({ data: { company: r.company, soldierId: r.soldierId } });
          rasapsSet += 1;
        }
        return { itemsCreated, itemsReordered, forms: formsWritten, rasapsSet, units };
      },
      // Hundreds of soldiers in one transaction: far past the default five seconds, and still all or nothing.
      { timeout: 180_000, maxWait: 15_000 },
    );
    return { plan, result };
  }

  private async planOf(file: Buffer): Promise<ImportPlan> {
    if (file.length < 4 || file[0] !== ZIP_MAGIC[0] || file[1] !== ZIP_MAGIC[1]) {
      throw new BadRequestException('הקובץ אינו קובץ אקסל (xlsx)');
    }
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(Uint8Array.from(file).buffer);
    } catch {
      throw new BadRequestException('לא הצלחנו לקרוא את הקובץ. ודאו שזה קובץ xlsx תקין');
    }
    const parsed = parseWorkbook(wb);
    if (parsed.companyTabs.length === 0 && parsed.summary.length === 0 && parsed.rasapBlocks.length === 0) {
      throw new BadRequestException('לא נמצאו בקובץ טאבים מוכרים: מסכם, טאב לפלוגה (עם "שם החייל" ו"מ.א") או רספים');
    }
    return planImport(parsed, await this.stateOf());
  }

  private async stateOf(): Promise<ImportState> {
    const [companies, items, held, soldiers, withForms, rasaps] = await Promise.all([
      this.prisma.company.findMany({ select: { code: true, name: true } }),
      this.prisma.qmItem.findMany({ select: { id: true, name: true, stockQty: true, sortOrder: true } }),
      this.prisma.qmHolding.groupBy({ by: ['itemId'], _sum: { quantity: true } }),
      this.prisma.soldier.findMany({ select: { id: true, firstName: true, lastName: true, personalNumber: true, company: true } }),
      this.prisma.qmForm.groupBy({ by: ['soldierId'] }),
      this.prisma.qmCompanyRasap.findMany({ select: { company: true, soldierId: true } }),
    ]);
    const heldBy = new Map(held.map((h) => [h.itemId, h._sum.quantity ?? 0]));
    const formed = new Set(withForms.map((f) => f.soldierId));
    return {
      companies: companies.map((c) => ({ name: c.name, code: c.code })),
      items: new Map(items.map((i) => [normalizeName(i.name), { id: i.id, stockQty: i.stockQty, heldQty: heldBy.get(i.id) ?? 0, sortOrder: i.sortOrder }])),
      soldiers: soldiers.map((s) => ({ ...s, personalNumber: s.personalNumber?.replace(/\D/g, '') || null, hasForm: formed.has(s.id) })),
      rasaps: rasaps.reduce((acc, r) => acc.set(r.company, new Set([...(acc.get(r.company) ?? []), r.soldierId])), new Map<string, Set<string>>()),
    };
  }
}

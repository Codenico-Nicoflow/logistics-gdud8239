import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateSoldierDto } from './dto/create-soldier.dto';
import type { UpdateSoldierDto } from './dto/update-soldier.dto';
import type { QuerySoldiersDto } from './dto/query-soldiers.dto';
import type { Paginated } from '../common/pagination.dto';
import { findOperationalServicePeriod } from '../common/active-service-period';
import type { CompanyCode } from '../companies/company-code';
import { CompaniesService } from '../companies/companies.service';
import { assertReceiptFree, normalizeReceiptNo, receiptHint } from './receipt-no';

/**
 * Search matches name, מ.א. or phone. A full name is split into words so "נריה אדלר" matches, since first and
 * last names live in separate columns, and so does a long compound name of several words, in any order.
 */
function soldierSearchClauses(raw: string): Prisma.SoldierWhereInput[] {
  const q = raw.trim();
  const clauses: Prisma.SoldierWhereInput[] = [
    { firstName: { contains: q, mode: 'insensitive' } },
    { lastName: { contains: q, mode: 'insensitive' } },
    { personalNumber: { contains: q } },
    { phone: { contains: q } },
    { receiptNo: { contains: q } },
  ];

  // A full name is any number of words, in any order, split between the two columns however the person is
  // recorded ("עז אלדין" / "נסר לדין"): every word has to be found in the first or the last name.
  const parts = q.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    clauses.push({
      AND: parts.map((word) => ({
        OR: [{ firstName: { contains: word, mode: 'insensitive' } }, { lastName: { contains: word, mode: 'insensitive' } }],
      })),
    });
  }
  return clauses;
}

export type SoldierSummary = {
  id: string;
  firstName: string;
  lastName: string;
  personalNumber: string | null;
  phone: string | null;
  receiptNo: string | null;
  company: CompanyCode;
  isActive: boolean;
  isAttached: boolean;
  openSignatureCount: number;
  /** Kinds of אפסנאות equipment he holds. Filled by the controller for users in that world; 0 otherwise. */
  qmKindsHeld: number;
  /** מחויל לתקופת השרות הפעילה. `null` when there is no active service period at all. */
  isEnlisted: boolean | null;
};

/**
 * A user with a `companyScope` (the סגן מפקד פלוגה) sees and edits only his own
 * company's soldiers. Another company's soldier reads as "does not exist", not
 * "forbidden", so the roster cannot be probed by id.
 */
function assertInScope(soldier: { company: CompanyCode }, scope: CompanyCode | null): void {
  if (scope && soldier.company !== scope) throw new NotFoundException('החייל אינו קיים');
}

function assertCompanyAllowed(company: CompanyCode | undefined, scope: CompanyCode | null): void {
  if (scope && company !== undefined && company !== scope) {
    throw new ForbiddenException('אין לך הרשאה לנהל חיילים מפלוגה אחרת');
  }
}

@Injectable()
export class SoldiersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly companies: CompaniesService,
  ) {}

  async findAll(query: QuerySoldiersDto, scope: CompanyCode | null = null): Promise<Paginated<SoldierSummary>> {
    const where: Prisma.SoldierWhereInput = {
      ...(query.includeInactive ? {} : { isActive: true }),
      // The scope wins over whatever company the client asked for.
      ...(scope ? { company: scope } : query.company ? { company: query.company } : {}),
      ...(query.withOpenSignatures ? { signatures: { some: { returnedAt: null } } } : {}),
      ...(query.holding === 'with' ? { signatures: { some: { returnedAt: null } } } : {}),
      // `none` rather than counting: a soldier who returned everything holds
      // nothing, and the closed signatures they still have must not hide them.
      ...(query.holding === 'without' ? { signatures: { none: { returnedAt: null } } } : {}),
      // Filtered here rather than in the page, so the count reflects the whole
      // roster: a cleanup list that only searches the rows already loaded
      // hides most of the work it exists to surface.
      ...(query.attachedOnly ? { isAttached: true } : {}),
      ...(query.incompleteOnly
        ? { OR: [{ personalNumber: null }, { phone: null }] }
        : {}),
      ...(query.q ? { AND: [{ OR: soldierSearchClauses(query.q) }] } : {}),
    };

    // Weapon issue is gated on whether a תעסוקה is both ACTIVE and actually
    // running today, not just ACTIVE — so `isEnlisted` here reflects that
    // same operational check, or the roster would show a soldier as מחויל
    // for a weapon the system would then refuse to let him sign for.
    const activePeriod = await findOperationalServicePeriod(this.prisma);

    const orderBy: Prisma.SoldierOrderByWithRelationInput[] =
      query.sort === 'company'
        ? [{ companyRef: { sortOrder: 'asc' } }, { firstName: 'asc' }, { lastName: 'asc' }]
        : [{ firstName: 'asc' }, { lastName: 'asc' }];

    const [rows, total] = await Promise.all([
      this.prisma.soldier.findMany({
        where,
        orderBy,
        skip: query.skip ?? 0,
        take: query.take ?? 50,
        include: {
          _count: { select: { signatures: { where: { returnedAt: null } } } },
          enlistments: { where: { servicePeriodId: activePeriod?.id ?? '' } },
        },
      }),
      this.prisma.soldier.count({ where }),
    ]);

    return {
      rows: rows.map((s) => ({
        id: s.id,
        firstName: s.firstName,
        lastName: s.lastName,
        personalNumber: s.personalNumber,
        phone: s.phone,
        receiptNo: s.receiptNo,
        company: s.company,
        isActive: s.isActive,
        isAttached: s.isAttached,
        openSignatureCount: s._count.signatures,
        qmKindsHeld: 0,
        isEnlisted: activePeriod ? s.enlistments.length > 0 : null,
      })),
      total,
    };
  }

  /** The last receipt number a company has used and the next one, so the operator need not count the shelf. */
  receiptHint(company: CompanyCode, scope: CompanyCode | null = null): Promise<{ last: string | null; next: string }> {
    assertCompanyAllowed(company, scope);
    return receiptHint(this.prisma, company);
  }

  /** שלישות toggles whether a soldier is מחויל for the currently active תקופת שרות. */
  async setEnlisted(
    soldierId: string,
    enlisted: boolean,
    scope: CompanyCode | null = null,
  ): Promise<{ isEnlisted: boolean }> {
    const soldier = await this.prisma.soldier.findUnique({ where: { id: soldierId } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    assertInScope(soldier, scope);

    // Same period the issue gate reads: a different one made a soldier show מחויל yet be refused a weapon.
    const activePeriod = await findOperationalServicePeriod(this.prisma);
    if (!activePeriod) throw new BadRequestException('אין תעסוקה מבצעית פעילה כעת');

    if (enlisted) {
      await this.prisma.soldierEnlistment.upsert({
        where: { soldierId_servicePeriodId: { soldierId, servicePeriodId: activePeriod.id } },
        update: {},
        create: { soldierId, servicePeriodId: activePeriod.id },
      });
    } else {
      await this.prisma.soldierEnlistment.deleteMany({
        where: { soldierId, servicePeriodId: activePeriod.id },
      });
    }
    return { isEnlisted: enlisted };
  }

  /** What חייל את כולם would do: the active soldiers not yet מחויל for the active תקופת שרות. */
  async enlistAllPreview(): Promise<{ period: string | null; toEnlist: number; alreadyEnlisted: number }> {
    const period = await findOperationalServicePeriod(this.prisma);
    if (!period) return { period: null, toEnlist: 0, alreadyEnlisted: 0 };
    const [active, enlisted] = await Promise.all([
      this.prisma.soldier.count({ where: { isActive: true } }),
      this.prisma.soldierEnlistment.count({ where: { servicePeriodId: period.id, soldier: { isActive: true } } }),
    ]);
    return { period: period.name, toEnlist: active - enlisted, alreadyEnlisted: enlisted };
  }

  /**
   * Marks every active soldier מחויל for the active תקופת שרות in one go, for the start of a תעסוקה when nearly
   * everyone is called up and ticking them one by one is the wrong tool. Idempotent: those already enlisted are
   * left as they are, and a soldier can still be un-enlisted one at a time afterwards.
   */
  async enlistAll(): Promise<{ enlisted: number }> {
    const period = await findOperationalServicePeriod(this.prisma);
    if (!period) throw new BadRequestException('אין תעסוקה מבצעית פעילה כעת');
    const soldiers = await this.prisma.soldier.findMany({
      where: { isActive: true, enlistments: { none: { servicePeriodId: period.id } } },
      select: { id: true },
    });
    const { count } = await this.prisma.soldierEnlistment.createMany({
      data: soldiers.map((s) => ({ soldierId: s.id, servicePeriodId: period.id })),
      skipDuplicates: true,
    });
    return { enlisted: count };
  }

  /**
   * A soldier with every item currently signed to them — the per-soldier
   * view. Carries `isEnlisted` too, same as `findAll`, so ניפוק's confirm
   * step can warn before a weapon basket is even built, not just rely on
   * the 1008 submit rejecting it server-side.
   */
  async findOne(id: string, scope: CompanyCode | null = null) {
    const activePeriod = await findOperationalServicePeriod(this.prisma);
    const soldier = await this.prisma.soldier.findUnique({
      where: { id },
      include: {
        signatures: {
          where: { returnedAt: null },
          include: { item: true, itemInstance: true },
          orderBy: { signedAt: 'desc' },
        },
        enlistments: { where: { servicePeriodId: activePeriod?.id ?? '' } },
      },
    });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    assertInScope(soldier, scope);
    const { enlistments, ...rest } = soldier;
    return { ...rest, isEnlisted: activePeriod ? enlistments.length > 0 : null };
  }

  /**
   * Flags likely duplicates rather than blocking: the same first and last name
   * in the same company is common enough to be real, but worth warning about.
   */
  async findPossibleDuplicates(dto: CreateSoldierDto, scope: CompanyCode | null = null): Promise<SoldierSummary[]> {
    assertCompanyAllowed(dto.company, scope);
    const matches = await this.prisma.soldier.findMany({
      where: {
        isActive: true,
        firstName: dto.firstName,
        lastName: dto.lastName,
        company: dto.company,
      },
      include: { _count: { select: { signatures: { where: { returnedAt: null } } } } },
      take: 5,
    });
    return matches.map((s) => ({
      id: s.id,
      firstName: s.firstName,
      lastName: s.lastName,
      personalNumber: s.personalNumber,
      phone: s.phone,
      receiptNo: s.receiptNo,
      company: s.company,
      isActive: s.isActive,
      isAttached: s.isAttached,
      openSignatureCount: s._count.signatures,
      qmKindsHeld: 0,
      isEnlisted: null,
    }));
  }

  async create(dto: CreateSoldierDto, scope: CompanyCode | null = null) {
    // The roster itself is the battalion's, not a company's: a company-scoped user
    // maintains his own soldiers' details but neither adds nor deletes soldiers.
    if (scope) throw new ForbiddenException('אין לך הרשאה להוסיף חיילים');
    if (dto.personalNumber) {
      const existing = await this.prisma.soldier.findFirst({
        where: { personalNumber: dto.personalNumber },
      });
      if (existing) {
        throw new ConflictException(
          `מספר אישי ${dto.personalNumber} משויך כבר ל${existing.firstName} ${existing.lastName}`,
        );
      }
    }
    await this.companies.assertActive(dto.company);
    const receiptNo = normalizeReceiptNo(dto.receiptNo);
    if (receiptNo) await assertReceiptFree(this.prisma, dto.company, receiptNo);

    return this.prisma.soldier.create({
      data: {
        firstName: dto.firstName,
        lastName: dto.lastName,
        personalNumber: dto.personalNumber ?? null,
        phone: dto.phone ?? null,
        company: dto.company,
        receiptNo,
        notes: dto.notes ?? null,
        isAttached: dto.isAttached ?? false,
      },
    });
  }

  async update(id: string, dto: UpdateSoldierDto, scope: CompanyCode | null = null) {
    const soldier = await this.prisma.soldier.findUnique({
      where: { id },
      include: { _count: { select: { signatures: { where: { returnedAt: null } } } } },
    });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    assertInScope(soldier, scope);
    assertCompanyAllowed(dto.company, scope);
    // Only a real change is checked: a soldier already in a since-deactivated company can still be edited.
    if (dto.company !== undefined && dto.company !== soldier.company) await this.companies.assertActive(dto.company);

    // Deactivating someone who still holds equipment would hide that equipment
    // from every report, so the items must be returned first.
    if (dto.isActive === false && soldier._count.signatures > 0) {
      throw new BadRequestException(
        `לא ניתן להשבית חייל שחתום על ${soldier._count.signatures} פריטים. יש לזכות אותם קודם.`,
      );
    }

    if (dto.personalNumber && dto.personalNumber !== soldier.personalNumber) {
      const clash = await this.prisma.soldier.findFirst({
        where: { personalNumber: dto.personalNumber },
      });
      if (clash) throw new ConflictException(`מספר אישי ${dto.personalNumber} משויך כבר לחייל אחר`);
    }

    // Checked when the number changes and also when the soldier moves company: his number may be taken there.
    const receiptNo = dto.receiptNo !== undefined ? normalizeReceiptNo(dto.receiptNo) : soldier.receiptNo;
    const company = dto.company ?? soldier.company;
    if (receiptNo && (receiptNo !== soldier.receiptNo || company !== soldier.company)) {
      await assertReceiptFree(this.prisma, company, receiptNo, soldier.id);
    }

    return this.prisma.soldier.update({
      where: { id },
      data: {
        ...(dto.firstName !== undefined ? { firstName: dto.firstName } : {}),
        ...(dto.lastName !== undefined ? { lastName: dto.lastName } : {}),
        ...(dto.personalNumber !== undefined ? { personalNumber: dto.personalNumber } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.company !== undefined ? { company: dto.company } : {}),
        ...(dto.receiptNo !== undefined ? { receiptNo } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.isAttached !== undefined ? { isAttached: dto.isAttached } : {}),
      },
    });
  }

  /**
   * A real delete, not another isActive flag — for a soldier record that was
   * never real to begin with (test data, a duplicate created by mistake).
   * Anyone with actual history (a signature, movement or issue form) is
   * protected at the DB level by `onDelete: Restrict` on those tables, so this
   * fails with a clear message instead of silently erasing audit trail —
   * deactivating is the right tool for someone who really served and left.
   */
  async remove(id: string, scope: CompanyCode | null = null): Promise<void> {
    if (scope) throw new ForbiddenException('אין לך הרשאה למחוק חיילים');
    const soldier = await this.prisma.soldier.findUnique({ where: { id } });
    if (!soldier) throw new NotFoundException('החייל אינו קיים');
    assertInScope(soldier, scope);

    try {
      await this.prisma.soldier.delete({ where: { id } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') {
        throw new ConflictException(
          `לא ניתן למחוק את ${soldier.firstName} ${soldier.lastName} — קיימת היסטוריה (חתימות/תנועות). ניתן להשבית אותו במקום.`,
        );
      }
      throw err;
    }
  }
}

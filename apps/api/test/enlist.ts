import type { PrismaService } from '../src/prisma/prisma.service';
import { runAsBattalion } from '../src/tenancy/tenant-context';

/**
 * Hands equipment only goes to a soldier marked מחויל for the running תעסוקה, so a test that issues needs one: this
 * opens a period covering today in the battalion and enlists every soldier it has at the moment of the call.
 * Cleanup deletes `soldier_enlistments` and `service_periods` of the battalion before its soldiers.
 */
export async function enlistEveryone(prisma: PrismaService, battalion: string): Promise<void> {
  await runAsBattalion(battalion, async () => {
    const period = await prisma.servicePeriod.create({
      data: { name: 'E2E תעסוקה', startsAt: new Date(Date.now() - 86_400_000), endsAt: new Date(Date.now() + 2 * 86_400_000), status: 'ACTIVE' },
    });
    const soldiers = await prisma.soldier.findMany({ select: { id: true } });
    await prisma.soldierEnlistment.createMany({ data: soldiers.map((s) => ({ soldierId: s.id, servicePeriodId: period.id })) });
  });
}

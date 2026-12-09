import { Body, Controller, Get, Put } from '@nestjs/common';
import { AiBudgetInput } from '@sc/schemas';
import { NotInPersonalSpace, Roles } from '../auth/decorators.js';
import { AuditService } from '../common/audit.service.js';
import { DbService } from '../common/db.service.js';
import { ctx } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';

@Controller('university')
export class UniversityController {
  constructor(private readonly db: DbService, private readonly audit: AuditService) {}

  @Get()
  current() {
    return this.db.tx((tx) =>
      tx.university.findUniqueOrThrow({
        where: { id: ctx().universityId },
        select: { id: true, name: true, slug: true, region: true, status: true },
      }),
    );
  }

  /** This month's AI Tutor allowance and use, for the university's admins. */
  @Get('ai-budget')
  @Roles('UNIVERSITY_ADMIN')
  @NotInPersonalSpace()
  aiBudget() {
    return this.db.tx(async (tx) => budgetDto((await tx.$queryRaw<{ budget: bigint | null; used: bigint }[]>`SELECT * FROM app_ai_budget()`)[0]!));
  }

  @Put('ai-budget')
  @Roles('UNIVERSITY_ADMIN')
  @NotInPersonalSpace()
  setAiBudget(@Body(new ZodPipe(AiBudgetInput)) body: AiBudgetInput) {
    return this.db.tx(async (tx) => {
      const before = budgetDto((await tx.$queryRaw<{ budget: bigint | null; used: bigint }[]>`SELECT * FROM app_ai_budget()`)[0]!);
      await tx.$executeRaw`SELECT app_ai_budget_set(${body.monthlyTokens === null ? null : BigInt(body.monthlyTokens)}::bigint)`;
      const after = budgetDto((await tx.$queryRaw<{ budget: bigint | null; used: bigint }[]>`SELECT * FROM app_ai_budget()`)[0]!);
      await this.audit.record(tx, {
        action: 'university.ai_budget', targetType: 'university', targetId: ctx().universityId!,
        before: { monthlyTokens: before.monthlyTokens }, after: { monthlyTokens: after.monthlyTokens },
      });
      return after;
    });
  }
}

function budgetDto(r: { budget: bigint | null; used: bigint }) {
  const now = new Date();
  return {
    monthlyTokens: r.budget === null ? null : Number(r.budget),
    usedThisMonth: Number(r.used),
    resetsOn: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10),
  };
}

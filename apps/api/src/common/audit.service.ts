import { Injectable } from '@nestjs/common';
import type { Tx } from '@sc/db';
import { ctx } from './request-context.js';

export interface AuditEntry {
  action: string;
  targetType: string;
  targetId?: string;
  before?: unknown;
  after?: unknown;
}

/** Writes to the append-only audit log inside the caller's transaction, so the change and its record commit together. */
@Injectable()
export class AuditService {
  async record(tx: Tx, entry: AuditEntry) {
    const c = ctx();
    if (!c.universityId) throw new Error('Audit events need a university');
    await tx.auditEvent.create({
      data: {
        universityId: c.universityId,
        actorId: c.userId ?? null,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        before: entry.before === undefined ? undefined : (entry.before as object),
        after: entry.after === undefined ? undefined : (entry.after as object),
        ip: c.ip ?? null,
        userAgent: c.userAgent ?? null,
      },
    });
  }
}

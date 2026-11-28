import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PaginationQueryDto } from '../utils/pagination';
import type { AuditAction } from './audit.actions';

export interface AuditInput {
  actorUserId?: string | null;
  action: AuditAction | string;
  entityType: string;
  entityId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditQuery extends PaginationQueryDto {
  action?: string;
  entityType?: string;
  entityId?: string;
  actorUserId?: string;
  from?: string;
  to?: string;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, nested]) => [key, sortValue(nested)]),
    );
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Appends a hash-chained audit event. Pass the surrounding transaction when
   * the audited change must be atomic with the audit record.
   */
  async record(input: AuditInput, tx?: Prisma.TransactionClient): Promise<void> {
    if (tx) {
      await this.append(tx, input);
      return;
    }
    await this.prisma.$transaction(async (transaction) => {
      await this.append(transaction, input);
    });
  }

  private async append(tx: Prisma.TransactionClient, input: AuditInput): Promise<void> {
    await tx.$executeRawUnsafe(
      "INSERT IGNORE INTO audit_chain (id, lastHash, count, updatedAt) VALUES (1, 'GENESIS', 0, NOW(3))",
    );
    await tx.$queryRawUnsafe('SELECT lastHash FROM audit_chain WHERE id = 1 FOR UPDATE');
    const chain = await tx.auditChain.findUnique({ where: { id: 1 } });
    if (!chain) throw new Error('Audit chain could not be initialized');

    const id = randomUUID();
    const createdAt = new Date();
    const prevHash = chain.lastHash;
    const canonical = stableStringify({
      id,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      reason: input.reason ?? null,
      metadata: input.metadata ?? null,
      createdAt: createdAt.toISOString(),
      prevHash,
    });
    const hash = createHash('sha256').update(prevHash).update(canonical).digest('hex');

    await tx.auditLog.create({
      data: {
        id,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        reason: input.reason ?? null,
        metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
        createdAt,
        prevHash,
        hash,
      },
    });
    await tx.auditChain.update({
      where: { id: 1 },
      data: { lastHash: hash, lastAuditId: id, count: { increment: 1 } },
    });
  }

  async list(query: AuditQuery): Promise<{
    items: unknown[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const createdAt: Prisma.DateTimeFilter = {};
    if (query.from) {
      const from = new Date(query.from);
      if (Number.isNaN(from.getTime())) throw new NotFoundException('Invalid from date');
      createdAt.gte = from;
    }
    if (query.to) {
      const to = new Date(query.to);
      if (Number.isNaN(to.getTime())) throw new NotFoundException('Invalid to date');
      createdAt.lte = to;
    }

    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: query.action } : {}),
      ...(query.entityType ? { entityType: query.entityType } : {}),
      ...(query.entityId ? { entityId: query.entityId } : {}),
      ...(query.actorUserId ? { actorUserId: query.actorUserId } : {}),
      ...(query.from || query.to ? { createdAt } : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: query.skip,
        take: query.pageSize,
        include: {
          actor: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  }
}

import { Router, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { requirePermission } from '../lib/permissions';

const router = Router();

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  actorId: z.string().max(30).optional(),
  action: z.string().max(100).optional(),
  entityType: z.string().max(50).optional(),
  entityId: z.string().max(100).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  q: z.string().max(200).optional(),
});

// GET / — paginated audit trail. Requires 'auditLog' page access
// (ADMIN-only by default; grantable via Roles & Permissions).
router.get('/', requireAuth, requirePermission('auditLog', 'view'), async (req: AuthenticatedRequest, res: Response) => {
  const parsed = querySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid query parameters' } });
    return;
  }
  const { page, pageSize, actorId, action, entityType, entityId, from, to, q } = parsed.data;

  try {
    const where: Record<string, unknown> = {};
    if (actorId) where.actorId = actorId;
    if (action) where.action = { contains: action };
    if (entityType) where.entityType = entityType;
    if (entityId) where.entityId = entityId;
    if (from || to) {
      where.createdAt = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to) } : {}),
      };
    }
    if (q) {
      where.OR = [
        { actorEmail: { contains: q } },
        { actorName: { contains: q } },
        { entityLabel: { contains: q } },
        { action: { contains: q } },
      ];
    }

    const [total, rows] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          actorId: true,
          actorEmail: true,
          actorName: true,
          actorRole: true,
          action: true,
          entityType: true,
          entityId: true,
          entityLabel: true,
          ipAddress: true,
          userAgent: true,
          device: true,
          metadata: true,
          createdAt: true,
        },
      }),
    ]);

    res.json({ data: rows, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) {
    console.error('[audit-logs] GET / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch audit logs' } });
  }
});

export default router;

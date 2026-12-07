import type { Request } from 'express';
import { prisma } from './prisma';
import type { AuthenticatedRequest } from './auth';

// ─── CMS Audit Trail ─────────────────────────────────────────────────────────
// Fire-and-forget audit writer. Never throws and never blocks the response —
// auditing must not become a denial-of-service vector or break business logic.

export interface AuditEntity {
  type: string; // 'article' | 'obituary' | 'category' | ...
  id?: string;
  label?: string;
}

export interface AuditActor {
  id?: string | null;
  email?: string | null;
  name?: string | null;
  role?: string | null;
}

export interface AuditOptions {
  entity?: AuditEntity;
  metadata?: Record<string, unknown>;
  // Override for unauthenticated events (login success/failure)
  actor?: AuditActor;
}

interface DeviceInfo {
  browser: string;
  os: string;
  deviceType: 'mobile' | 'tablet' | 'desktop';
}

function parseDevice(ua: string): DeviceInfo {
  const s = ua.toLowerCase();
  let browser = 'Unknown';
  if (s.includes('edg/')) browser = 'Edge';
  else if (s.includes('opr/') || s.includes('opera')) browser = 'Opera';
  else if (s.includes('chrome/') && !s.includes('chromium')) browser = 'Chrome';
  else if (s.includes('firefox/')) browser = 'Firefox';
  else if (s.includes('safari/') && !s.includes('chrome')) browser = 'Safari';

  let os = 'Unknown';
  if (s.includes('windows')) os = 'Windows';
  else if (s.includes('android')) os = 'Android';
  else if (s.includes('iphone') || s.includes('ipad') || s.includes('ios')) os = 'iOS';
  else if (s.includes('mac os') || s.includes('macintosh')) os = 'macOS';
  else if (s.includes('linux')) os = 'Linux';

  const deviceType = /mobile|android|iphone/.test(s) && !s.includes('ipad')
    ? 'mobile'
    : /ipad|tablet/.test(s)
      ? 'tablet'
      : 'desktop';

  return { browser, os, deviceType };
}

function clientIp(req: Request): string | null {
  // trust proxy is enabled in index.ts — req.ip already reflects the real
  // client behind Passenger/Apache. Keep the raw XFF first hop as fallback.
  const xff = req.headers['x-forwarded-for'];
  const first = Array.isArray(xff) ? xff[0] : xff?.split(',')[0]?.trim();
  return first || req.ip || req.socket?.remoteAddress || null;
}

function truncate(value: string | undefined | null, max: number): string | null {
  if (!value) return null;
  return value.length > max ? value.slice(0, max) : value;
}

/**
 * Record a CMS action. Call after the mutation succeeds (or for auth events,
 * after the outcome is known). Safe to call without awaiting.
 */
export function audit(req: Request, action: string, options: AuditOptions = {}): void {
  const authed = (req as AuthenticatedRequest).user;
  const actor = options.actor ?? authed;
  const ua = truncate(req.headers['user-agent'], 500) ?? '';

  try {
    void prisma.auditLog.create({
      data: {
        actorId: (actor as { userId?: string; id?: string } | undefined)?.userId
          ?? (actor as { id?: string } | undefined)?.id ?? null,
        actorEmail: truncate(actor?.email, 255),
        actorName: truncate(actor?.name, 255),
        actorRole: truncate(actor?.role, 50),
        action,
        entityType: options.entity?.type ?? null,
        entityId: truncate(options.entity?.id, 100),
        entityLabel: truncate(options.entity?.label, 500),
        ipAddress: truncate(clientIp(req), 45),
        userAgent: truncate(ua, 500),
        device: (ua ? parseDevice(ua) : undefined) as Record<string, string> | undefined,
        metadata: options.metadata as object | undefined,
      },
    }).catch((err) => {
      console.error('[audit] failed to record', action, err);
    });
  } catch (err) {
    console.error('[audit] failed to record', action, err);
  }
}

import { Router, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { getCached, setCached, SETTINGS_TTL } from '../lib/cache';

const router = Router();

// Live threshold: sessions active in the last 5 minutes
const LIVE_THRESHOLD_MS = 5 * 60 * 1000;

// Visitor monitoring is opt-in via the 'visitorMonitoring' site setting
// ('on' enables collection; anything else — including unset — disables it).
// The flag is cached briefly; settings PUT invalidates 'settings:*'.
const MONITORING_CACHE_KEY = 'settings:visitorMonitoring';

async function isVisitorMonitoringEnabled(): Promise<boolean> {
  const cached = await getCached<string>(MONITORING_CACHE_KEY);
  if (cached !== null) return cached === 'on';
  const row = await prisma.siteSetting.findUnique({ where: { key: 'visitorMonitoring' } });
  const value = row?.value ?? 'off';
  await setCached(MONITORING_CACHE_KEY, value, SETTINGS_TTL);
  return value === 'on';
}

// Ping is anonymous and each new sessionId increments counters, so it needs a
// tighter limit than the global public limiter. Legit clients ping once per
// page load when monitoring is enabled; 30/min leaves headroom for retries and
// multiple tabs while bounding counter inflation per IP.
const pingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many pings. Please try again later.' },
    });
  },
});

function todayDate(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

// ─── POST /ping — Record a visitor heartbeat ────────────────────────────────

router.post('/ping', pingLimiter, async (req: Request, res: Response) => {
  try {
    if (!(await isVisitorMonitoringEnabled())) {
      res.json({ sessionId: null });
      return;
    }

    // Get or create session ID from body — only accept UUID-shaped ids so
    // arbitrary strings can't be used to bloat the sessions table.
    let sessionId = req.body?.sessionId as string | undefined;
    if (sessionId && !/^[0-9a-fA-F-]{36}$/.test(sessionId)) {
      sessionId = undefined;
    }
    const isNew = !sessionId;
    if (!sessionId) {
      sessionId = crypto.randomUUID();
    }

    const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
    const userAgent = (req.headers['user-agent'] || '').slice(0, 500);
    const now = new Date();

    // Upsert session
    await prisma.visitorSession.upsert({
      where: { sessionId },
      update: { lastSeen: now, ip, userAgent },
      create: { sessionId, ip, userAgent, lastSeen: now },
    });

    // If new session, increment today's count and total
    if (isNew) {
      const today = todayDate();
      await prisma.visitorCount.upsert({
        where: { date: today },
        update: { count: { increment: 1 } },
        create: { date: today, count: 1 },
      });

      await prisma.visitorTotal.upsert({
        where: { id: 'total' },
        update: { total: { increment: 1 } },
        create: { id: 'total', total: 1 },
      });
    }

    res.json({ sessionId });
  } catch (err) {
    console.error('[visitors] POST /ping error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to record visit' } });
  }
});

// ─── GET /stats — Get visitor statistics ─────────────────────────────────────

router.get('/stats', async (_req: Request, res: Response) => {
  try {
    const now = new Date();
    const liveThreshold = new Date(now.getTime() - LIVE_THRESHOLD_MS);
    const today = todayDate();

    const [liveCount, todayRow, totalRow] = await Promise.all([
      prisma.visitorSession.count({ where: { lastSeen: { gte: liveThreshold } } }),
      prisma.visitorCount.findUnique({ where: { date: today } }),
      prisma.visitorTotal.findUnique({ where: { id: 'total' } }),
    ]);

    res.json({
      live: liveCount,
      today: todayRow?.count ?? 0,
      total: totalRow?.total ?? 0,
    });
  } catch (err) {
    console.error('[visitors] GET /stats error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch stats' } });
  }
});

export default router;

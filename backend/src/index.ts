import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import authRouter from './routes/auth';
import articlesRouter from './routes/articles';
import categoriesRouter from './routes/categories';
import tagsRouter from './routes/tags';
import searchRouter from './routes/search';
import authorsRouter from './routes/authors';
import sitemapRouter from './routes/sitemap';
import feedRouter from './routes/feed';
import usersRouter from './routes/users';
import commentsRouter from './routes/comments';
import mediaRouter from './routes/media';
import ingestRouter from './routes/ingest';
import settingsRouter from './routes/settings';
import obituariesRouter from './routes/obituaries';
import tributesRouter from './routes/tributes';
import visitorsRouter from './routes/visitors';
import adsRouter from './routes/advertisements';
import videosRouter from './routes/videos';
import frontendAuthRouter from './routes/frontendAuth';
import notificationsRouter from './routes/notifications';
import dashboardRouter from './routes/dashboard';
import auditLogsRouter from './routes/auditLogs';
import { publicRateLimiter } from './middleware/rateLimiter';
import { decodeWafPayload } from './middleware/decodeWafPayload';
import { setupSwagger } from './swagger';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 4000;
app.set('trust proxy', 1);

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:", "http:"],
      frameSrc: ["'self'", "https://www.youtube.com", "https://player.vimeo.com", "https://www.dailymotion.com"],
      connectSrc: ["'self'", "http:", "https:"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// CORS configuration
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:3000';
const corsOriginList = corsOrigin.split(',').map(s => s.trim());
// First-party hosts: apex + any subdomain (www, cms, api, deploy, …) may call
// the API. env list covers non-standard origins (localhost dev, previews).
const firstPartyOriginRe = /^https:\/\/([a-z0-9-]+\.)*oorumuravum\.com$/;
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || corsOriginList.includes(origin) || firstPartyOriginRe.test(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  credentials: true,
}));

// CSRF defense-in-depth: session cookies are SameSite=Lax, which already blocks
// cross-site cookie sends. As a second layer, reject state-changing API calls
// whose Origin header is present but not an approved first-party origin. A
// missing Origin means a non-browser client (server-to-server, curl, mobile)
// and is allowed through.
const isAllowedOrigin = (origin: string) =>
  corsOriginList.includes(origin) || firstPartyOriginRe.test(origin);
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Origin not allowed' } });
    return;
  }
  next();
});

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// The publisher dashboard base64-wraps HTML fields to get past the WAF; unwrap
// them here so HTML is stored as real markup instead of a base64 string.
app.use(decodeWafPayload);

// Rate limiting — public limiter on all /api/* routes
app.use('/api', publicRateLimiter);

// The host's front nginx caches GET responses by URL, which serves stale API
// data after CMS mutations. API responses are dynamic — forbid shared caching.
app.use('/api', (_req, res, next) => {
  res.set({
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    'Pragma': 'no-cache',
    'Expires': '0',
    'X-Accel-Expires': '0',
  });
  next();
});

// Serve uploaded media files — allow cross-origin access for images
const uploadPath = process.env.MEDIA_UPLOAD_PATH;
if (!uploadPath) {
  console.error('FATAL: MEDIA_UPLOAD_PATH environment variable is not set');
  process.exit(1);
}
const resolvedUploadPath = path.resolve(uploadPath);
// Ensure upload directory exists
if (!fs.existsSync(resolvedUploadPath)) {
  fs.mkdirSync(resolvedUploadPath, { recursive: true });
}
app.use('/uploads', (_req, res, next) => {
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}, express.static(resolvedUploadPath));

// Routes
app.use('/api/auth', authRouter);
app.use('/api/articles', articlesRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/tags', tagsRouter);
app.use('/api/search', searchRouter);
app.use('/api/authors', authorsRouter);
app.use('/api/sitemap', sitemapRouter);
app.use('/api/feed', feedRouter);
app.use('/api/users', usersRouter);
app.use('/api/comments', commentsRouter);
app.use('/api/media', mediaRouter);
app.use('/api/ingest', ingestRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/obituaries', obituariesRouter);
app.use('/api/tributes', tributesRouter);
app.use('/api/visitors', visitorsRouter);
app.use('/api/ads', adsRouter);
app.use('/api/videos', videosRouter);
app.use('/api/public-auth', frontendAuthRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/audit-logs', auditLogsRouter);

// Swagger API docs
setupSwagger(app);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
  console.log(`Tamil News Backend running on port ${PORT}`);
});

export default app;

import { Router, Request, Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { requireAuth, requireRole, verifyToken, AuthenticatedRequest } from '../lib/auth';
import { requirePermission, hasAction, hasAccess } from '../lib/permissions';
import { audit } from '../lib/audit';
import { requireFrontendUser, resolveFrontendUser, FrontendAuthenticatedRequest } from '../lib/frontendUserAuth';
import { invalidateByTags } from '../lib/cache';
import { generateUniqueSlug } from '../lib/slug';
import { revalidateFrontend } from '../lib/revalidate';
import { createAdminNotification } from '../lib/notify';
import { encryptImage, safeDecryptImage } from '../lib/imageEncryption';
import { validateUploadedImages } from '../lib/imageUpload';

const router = Router();

// â”€â”€â”€ Zod Schemas â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// Public submitters can reach these fields — cap length so a single request
// cannot stuff megabytes into every column (body limit alone is too generous).
const optionalTextField = z.preprocess(
  (value) => value === '' ? null : value,
  z.string().max(10000).nullable(),
).optional();

const optionalDateField = z.preprocess(
  (value) => value === '' ? null : value,
  z.string().refine((value) => !isNaN(Date.parse(value)), 'Invalid date').nullable(),
).optional();

const validateObituaryDates = (
  data: { dateOfBirth?: string | null; dateOfDeath?: string | null },
  context: z.RefinementCtx,
) => {
  if (data.dateOfBirth && data.dateOfDeath && new Date(data.dateOfDeath) < new Date(data.dateOfBirth)) {
    context.addIssue({ code: 'custom', message: 'Date of death must be after date of birth', path: ['dateOfDeath'] });
  }
  if (data.dateOfDeath && data.dateOfDeath.slice(0, 10) > new Date().toISOString().slice(0, 10)) {
    context.addIssue({ code: 'custom', message: 'Date of death cannot be in the future', path: ['dateOfDeath'] });
  }
};

const obituaryDetailFields = {
  firstName: optionalTextField,
  middleName: optionalTextField,
  surname: optionalTextField,
  otherNames: optionalTextField,
  dateOfBirth: optionalDateField,
  dateOfDeath: optionalDateField,
  placeOfBirth: optionalTextField,
  lastResidentialAddress: optionalTextField,
  fatherName: optionalTextField,
  motherName: optionalTextField,
  maritalStatus: optionalTextField,
  spouseName: optionalTextField,
  brothersNames: optionalTextField,
  sistersNames: optionalTextField,
  fatherInLawName: optionalTextField,
  motherInLawName: optionalTextField,
  sonsNames: optionalTextField,
  daughtersNames: optionalTextField,
  sonsInLawNames: optionalTextField,
  daughtersInLawNames: optionalTextField,
  grandchildrenNames: optionalTextField,
  occupations: optionalTextField,
  hobbiesInterests: optionalTextField,
  communityActivities: optionalTextField,
  otherDetails: optionalTextField,
  lifeStory: optionalTextField,
};

const sourceUrlField = z.preprocess(
  (value) => value === '' ? null : value,
  z.string().url().nullable(),
).optional();

const createObituarySchema = z.object({
  name: z.string().min(1, 'Name is required'),
  content: z.string().min(1, 'Content is required'),
  imageUrl: z.preprocess((value) => value === '' ? null : value, z.string().url().nullable()).optional(),
  sourceUrl: sourceUrlField,
  submitterName: optionalTextField,
  submitterEmail: optionalTextField,
  publishedAt: z.string().datetime().optional(),
  posterData: z.string().max(50000).optional(),
  ...obituaryDetailFields,
}).superRefine(validateObituaryDates);

// Public-facing text fields — same 10k cap as optionalTextField.
const publicTextField = z.string().max(10000).optional();

const publicSubmitSchema = z.object({
  // Required fields
  firstName: z.string().min(1, 'First name is required').max(500),
  dateOfDeath: z.string().refine(val => !isNaN(Date.parse(val)), 'Valid date of death is required'),

  // Optional fields
  photo: z.any().optional(),
  middleName: publicTextField,
  surname: publicTextField,
  otherNames: publicTextField,
  dateOfBirth: z.string().max(50).optional(),
  placeOfBirth: publicTextField,
  lastResidentialAddress: publicTextField,
  fatherName: publicTextField,
  motherName: publicTextField,
  maritalStatus: publicTextField,
  spouseName: publicTextField,
  brothersNames: publicTextField,
  sistersNames: publicTextField,
  fatherInLawName: publicTextField,
  motherInLawName: publicTextField,
  sonsNames: publicTextField,
  daughtersNames: publicTextField,
  sonsInLawNames: publicTextField,
  daughtersInLawNames: publicTextField,
  grandchildrenNames: publicTextField,
  occupations: publicTextField,
  hobbiesInterests: publicTextField,
  communityActivities: publicTextField,
  otherDetails: publicTextField,
  lifeStory: publicTextField,

  // Legacy support (will be migrated to firstName + surname)
  name: z.string().max(1000).optional(),
  content: z.string().max(50000).optional(),
}).refine((data) => {
  // Validate date order: dateOfDeath >= dateOfBirth
  if (data.dateOfBirth && data.dateOfDeath) {
    const dob = new Date(data.dateOfBirth);
    const dod = new Date(data.dateOfDeath);
    if (dod < dob) {
      return false;
    }
  }
  // Validate dateOfDeath is not in the future
  if (data.dateOfDeath) {
    const dod = new Date(data.dateOfDeath);
    if (dod > new Date()) {
      return false;
    }
  }
  return true;
}, {
  message: 'Date of death must be after date of birth and not in the future',
  path: ['dateOfDeath'],
});

// Draft schema — same fields as publicSubmitSchema but nothing is required;
// used for "Save as Draft" so users can store partial obituary data.
const draftObituarySchema = z.object({
  photo: z.any().optional(),
  name: z.string().max(1000).optional(),
  content: z.string().max(50000).optional(),
  ...obituaryDetailFields,
}).superRefine(validateObituaryDates);

const updateObituarySchema = z.object({
  name: z.string().min(1).optional(),
  content: z.string().min(1).optional(),
  imageUrl: z.preprocess((value) => value === '' ? null : value, z.string().url().nullable()).optional(),
  sourceUrl: sourceUrlField,
  submitterName: optionalTextField,
  submitterEmail: optionalTextField,
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  publishedAt: z.string().datetime().optional(),
  posterData: z.string().max(50000).optional(),
  ...obituaryDetailFields,
}).superRefine(validateObituaryDates);

const authenticateIfProvided = (req: Request, res: Response, next: NextFunction) => {
  if (!req.headers.authorization) {
    next();
    return;
  }
  requireAuth(req as AuthenticatedRequest, res, next);
};

// â”€â”€â”€ Multer setup â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: (_req, file, cb) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPG, JPEG, or WEBP images are allowed'));
    }
  },
});

const getImageMimeType = (file: Express.Multer.File | undefined) =>
  file?.mimetype === 'image/jpg' ? 'image/jpeg' : file?.mimetype;

// CMS create/update accept three uploads: 'image' (the obituary photo),
// 'poster' (the rendered tribute poster) and 'posterPhoto' (the photo chosen
// inside the poster designer, kept so the poster can be re-edited later).
// Public routes keep 'photo' single.
const uploadObituaryMedia = (req: Request, res: Response, next: NextFunction) => {
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'poster', maxCount: 1 },
    { name: 'posterPhoto', maxCount: 1 },
  ])(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: { code: 'FILE_TOO_LARGE', message: 'File exceeds 5MB' } });
        return;
      }
      res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: err.message } });
      return;
    }
    validateUploadedImages(req, res, next);
  });
};

const uploadedFile = (req: Request, field: string): Express.Multer.File | undefined =>
  (req.files as Record<string, Express.Multer.File[]> | undefined)?.[field]?.[0];

// posterData arrives as a JSON string in multipart form data. Three states:
// undefined = leave unchanged, '' = clear the poster, otherwise parsed JSON.
function parsePosterData(raw: string | undefined): Prisma.InputJsonValue | null | 'invalid' | undefined {
  if (raw === undefined) return undefined;
  if (raw.trim() === '') return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Prisma.InputJsonValue
      : 'invalid';
  } catch {
    return 'invalid';
  }
}

// Public submissions default to three per hour; local test stacks may override this limit.
const configuredSubmitLimit = Number(process.env.OBITUARY_SUBMISSION_RATE_LIMIT ?? 3);
if (!Number.isSafeInteger(configuredSubmitLimit) || configuredSubmitLimit < 1) {
  throw new Error('OBITUARY_SUBMISSION_RATE_LIMIT must be a positive integer.');
}

const submitRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: configuredSubmitLimit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many submissions. Please try again later.' },
    });
  },
});

// â”€â”€â”€ GET / â€” List obituaries (public: approved only; admin: all with status filter) â”€â”€

// Field visibility: public responses expose only publication content +
// personal details. Family, life-story, submitter, and reviewer fields stay
// in the DB and are returned only to CMS users with obituaries page access
// (or the owner via the /mine endpoints).
const publicObituarySelect = {
  id: true, name: true, slug: true, content: true,
  imageUrl: true, imageMimeType: true, posterImageMimeType: true,
  publishedAt: true, createdAt: true,
  otherNames: true, dateOfBirth: true, dateOfDeath: true,
  placeOfBirth: true, lastResidentialAddress: true,
} as const;

const staffObituarySelect = {
  id: true, name: true, slug: true, content: true, sourceUrl: true,
  status: true, submitterName: true, submitterEmail: true,
  imageUrl: true, imageMimeType: true, posterImageMimeType: true, posterData: true,
  publishedAt: true, createdAt: true,
  firstName: true, middleName: true, surname: true, otherNames: true,
  dateOfBirth: true, dateOfDeath: true, placeOfBirth: true,
  lastResidentialAddress: true, fatherName: true, motherName: true,
  maritalStatus: true, spouseName: true, brothersNames: true,
  sistersNames: true, fatherInLawName: true, motherInLawName: true,
  sonsNames: true, daughtersNames: true, sonsInLawNames: true,
  daughtersInLawNames: true, grandchildrenNames: true, occupations: true,
  hobbiesInterests: true, communityActivities: true, otherDetails: true,
  lifeStory: true,
  createdBy: { select: { id: true, name: true, email: true } },
  reviewedBy: { select: { id: true, name: true, email: true } },
} as const;

router.get('/', authenticateIfProvided, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize as string) || 10));
    const offset = (page - 1) * pageSize;
    // Seeing non-approved obituaries requires the publish (review) action —
    // role-agnostic so custom roles with the permission work too.
    const canReview = await hasAction(req.user?.role ?? '', 'obituaries', 'publish');
    const isStaff = req.user ? await hasAccess(req.user.role, 'obituaries') : false;
    const statusFilter = req.query.status as string | undefined;
    const sourceFilter = req.query.source as string | undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';

    const where: Record<string, unknown> = canReview
      ? (statusFilter ? { status: statusFilter } : {})
      : { status: 'APPROVED' };
    const queryFilters: Record<string, unknown>[] = [];
    if (canReview && sourceFilter === 'frontend') {
      queryFilters.push({
        OR: [
          { frontendUserId: { not: null } },
          { createdById: null, submitterEmail: { not: null } },
        ],
      });
    }

    // Staff-only column filter: death-date range (indexed column).
    if (canReview && (dateFrom || dateTo)) {
      const dod: Record<string, Date> = {};
      const from = dateFrom ? new Date(dateFrom) : null;
      const to = dateTo ? new Date(dateTo) : null;
      if (from && !isNaN(from.getTime())) dod.gte = from;
      if (to && !isNaN(to.getTime())) {
        // Inclusive end-of-day for date-only inputs.
        to.setHours(23, 59, 59, 999);
        dod.lte = to;
      }
      if (Object.keys(dod).length) where.dateOfDeath = dod;
    }

    // Search is staff-only and limited to non-private fields so it cannot be
    // used as an existence oracle for family/life-story data.
    if (canReview && search) {
      queryFilters.push({
        OR: [
          { name: { contains: search } },
          { otherNames: { contains: search } },
          { submitterName: { contains: search } },
          { submitterEmail: { contains: search } },
        ],
      });
    }
    if (queryFilters.length) where.AND = queryFilters;

    const [data, total] = await Promise.all([
      prisma.obituary.findMany({
        where,
        orderBy: [
          { dateOfDeath: { sort: 'desc', nulls: 'last' } },
          { publishedAt: 'desc' },
        ],
        skip: offset,
        take: pageSize,
        select: isStaff ? staffObituarySelect : publicObituarySelect,
      }),
      prisma.obituary.count({ where }),
    ]);

    res.json({ data, total, page, pageSize, totalPages: Math.ceil(total / pageSize) });
  } catch (err) {
    console.error('[obituaries] GET / error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch obituaries' } });
  }
});

// â”€â”€â”€ GET /slug/:slug â€” Get obituary by slug â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// ─── Owner endpoints: /mine — frontend users manage their own submissions ────

const ownerObituarySelect = {
  id: true, name: true, slug: true, content: true, sourceUrl: true,
  status: true, submitterName: true, submitterEmail: true,
  imageUrl: true, imageMimeType: true, posterImageMimeType: true, posterData: true,
  publishedAt: true, createdAt: true, updatedAt: true,
  firstName: true, middleName: true, surname: true, otherNames: true,
  dateOfBirth: true, dateOfDeath: true, placeOfBirth: true,
  lastResidentialAddress: true, fatherName: true, motherName: true,
  maritalStatus: true, spouseName: true, brothersNames: true,
  sistersNames: true, fatherInLawName: true, motherInLawName: true,
  sonsNames: true, daughtersNames: true, sonsInLawNames: true,
  daughtersInLawNames: true, grandchildrenNames: true, occupations: true,
  hobbiesInterests: true, communityActivities: true, otherDetails: true,
  lifeStory: true,
} as const;

// Ownership: claimed rows match on frontendUserId; legacy rows (pre-migration)
// match on submitterEmail until the owner next edits them.
function isObituaryOwner(
  obit: { frontendUserId: string | null; submitterEmail: string | null },
  user: { id: string; email: string },
): boolean {
  if (obit.frontendUserId) return obit.frontendUserId === user.id;
  return obit.submitterEmail === user.email;
}

const ownerEditLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many edits. Please try again later.' },
    });
  },
});

// GET /mine — list obituaries submitted by the logged-in frontend user
router.get('/mine', requireFrontendUser, async (req: FrontendAuthenticatedRequest, res: Response) => {
  try {
    const user = req.frontendUser!;
    const data = await prisma.obituary.findMany({
      where: {
        OR: [
          { frontendUserId: user.id },
          { frontendUserId: null, submitterEmail: user.email },
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: ownerObituarySelect,
    });
    res.json({ data });
  } catch (err) {
    console.error('[obituaries] GET /mine error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load your obituaries' } });
  }
});

// GET /mine/:id — full record for editing (owner only; 404 for others)
router.get('/mine/:id', requireFrontendUser, async (req: FrontendAuthenticatedRequest, res: Response) => {
  try {
    const user = req.frontendUser!;
    const obit = await prisma.obituary.findUnique({
      where: { id: req.params.id as string },
      select: { ...ownerObituarySelect, frontendUserId: true, submitterEmail: true },
    });
    if (!obit || !isObituaryOwner(obit, user)) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
      return;
    }
    res.json(obit);
  } catch (err) {
    console.error('[obituaries] GET /mine/:id error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to load obituary' } });
  }
});

// PUT /mine/:id — owner edit; any edit returns the obituary to PENDING for re-review
router.put(
  '/mine/:id',
  requireFrontendUser,
  ownerEditLimiter,
  (req: FrontendAuthenticatedRequest, res: Response, next) => {
    upload.single('photo')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: { code: 'FILE_TOO_LARGE', message: 'File exceeds 5MB' } });
          return;
        }
        res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: err.message } });
        return;
      }
      validateUploadedImages(req, res, next);
    });
  },
  async (req: FrontendAuthenticatedRequest, res: Response) => {
    // ?draft=1 saves without review and keeps/sets status DRAFT; otherwise the
    // edit is validated as a full submission and returns to PENDING.
    const saveAsDraft = req.query.draft === '1';
    const parsed = (saveAsDraft ? draftObituarySchema : publicSubmitSchema).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors as Record<string, string[]> },
      });
      return;
    }

    try {
      const user = req.frontendUser!;
      const existing = await prisma.obituary.findUnique({
        where: { id: req.params.id as string },
        select: { id: true, frontendUserId: true, submitterEmail: true, status: true, slug: true },
      });
      if (!existing || !isObituaryOwner(existing, user)) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
        return;
      }

      const data = parsed.data;
      const displayName = [data.firstName, data.middleName, data.surname]
        .filter(Boolean)
        .join(' ')
        .trim() || data.name || data.firstName || 'Obituary Draft';

      const obituary = await prisma.obituary.update({
        where: { id: existing.id },
        data: {
          name: displayName,
          content: data.lifeStory || data.content || '',
          // Draft saves stay private; full edits go back through admin review
          status: saveAsDraft ? 'DRAFT' : 'PENDING',
          frontendUserId: user.id,
          imageMimeType: req.file ? getImageMimeType(req.file) : undefined,
          firstName: data.firstName || null,
          // Optional fields: absent/empty in the request clears the stored value
          middleName: data.middleName || null,
          surname: data.surname || null,
          otherNames: data.otherNames || null,
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          dateOfDeath: data.dateOfDeath ? new Date(data.dateOfDeath) : null,
          placeOfBirth: data.placeOfBirth || null,
          lastResidentialAddress: data.lastResidentialAddress || null,
          fatherName: data.fatherName || null,
          motherName: data.motherName || null,
          maritalStatus: data.maritalStatus || null,
          spouseName: data.spouseName || null,
          brothersNames: data.brothersNames || null,
          sistersNames: data.sistersNames || null,
          fatherInLawName: data.fatherInLawName || null,
          motherInLawName: data.motherInLawName || null,
          sonsNames: data.sonsNames || null,
          daughtersNames: data.daughtersNames || null,
          sonsInLawNames: data.sonsInLawNames || null,
          daughtersInLawNames: data.daughtersInLawNames || null,
          grandchildrenNames: data.grandchildrenNames || null,
          occupations: data.occupations || null,
          hobbiesInterests: data.hobbiesInterests || null,
          communityActivities: data.communityActivities || null,
          otherDetails: data.otherDetails || null,
          lifeStory: data.lifeStory || null,
          ...(req.file && { imageData: encryptImage(req.file.buffer) as unknown as Uint8Array<ArrayBuffer> }),
        },
        select: ownerObituarySelect,
      });

      await invalidateByTags(['obituaries', 'search', `obituary:${existing.id}`]);
      revalidateFrontend();
      res.json(obituary);
    } catch (err) {
      console.error('[obituaries] PUT /mine/:id error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update obituary' } });
    }
  },
);

router.get('/slug/:slug', async (req: Request, res: Response) => {
  try {
    const obit = await prisma.obituary.findFirst({
      where: { slug: req.params.slug as string, status: 'APPROVED' },
      select: publicObituarySelect,
    });
    if (!obit) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
      return;
    }
    res.json(obit);
  } catch (err) {
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch obituary' } });
  }
});

// â”€â”€â”€ GET /:id/image â€” Serve obituary image â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.get('/:id/image', async (req: Request, res: Response) => {
  try {
    const obit = await prisma.obituary.findUnique({
      where: { id: req.params.id as string },
      select: {
        imageData: true, imageMimeType: true, status: true,
        frontendUserId: true, submitterEmail: true,
      },
    });
    if (!obit?.imageData) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Image not found' } });
      return;
    }

    // Only APPROVED obituaries are public. Drafts/pending/rejected images are
    // visible to the submitting frontend user (for previews) and CMS staff.
    if (obit.status !== 'APPROVED') {
      const frontendUser = await resolveFrontendUser(req);
      const isOwner = !!frontendUser && (
        obit.frontendUserId
          ? obit.frontendUserId === frontendUser.id
          : obit.submitterEmail === frontendUser.email
      );
      let isCmsStaff = false;
      if (!isOwner) {
        const header = req.headers.authorization;
        if (header?.startsWith('Bearer ')) {
          const cmsUser = verifyToken(header.slice(7));
          isCmsStaff = !!cmsUser && await hasAccess(cmsUser.role, 'obituaries');
        }
      }
      if (!isOwner && !isCmsStaff) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Image not found' } });
        return;
      }
    }
    const decryptedBytes = safeDecryptImage(obit.imageData);
    res.setHeader('Content-Type', obit.imageMimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(decryptedBytes);
  } catch (err) {
    console.error('[obituaries] GET /:id/image error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch image' } });
  }
});

// ─── GET /:id/poster — Serve the rendered tribute poster ─────────────────────
// Same visibility rules as /:id/image: public for APPROVED obituaries, owner
// or CMS staff otherwise.

router.get('/:id/poster', async (req: Request, res: Response) => {
  try {
    const obit = await prisma.obituary.findUnique({
      where: { id: req.params.id as string },
      select: {
        posterImageData: true, posterImageMimeType: true, status: true,
        frontendUserId: true, submitterEmail: true,
      },
    });
    if (!obit?.posterImageData) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Poster not found' } });
      return;
    }

    if (obit.status !== 'APPROVED') {
      const frontendUser = await resolveFrontendUser(req);
      const isOwner = !!frontendUser && (
        obit.frontendUserId
          ? obit.frontendUserId === frontendUser.id
          : obit.submitterEmail === frontendUser.email
      );
      let isCmsStaff = false;
      if (!isOwner) {
        const header = req.headers.authorization;
        if (header?.startsWith('Bearer ')) {
          const cmsUser = verifyToken(header.slice(7));
          isCmsStaff = !!cmsUser && await hasAccess(cmsUser.role, 'obituaries');
        }
      }
      if (!isOwner && !isCmsStaff) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Poster not found' } });
        return;
      }
    }
    const decryptedBytes = safeDecryptImage(obit.posterImageData);
    res.setHeader('Content-Type', obit.posterImageMimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(decryptedBytes);
  } catch (err) {
    console.error('[obituaries] GET /:id/poster error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch poster' } });
  }
});

// ─── GET /:id/poster-photo — Serve the photo used inside the poster designer ──
// Editing asset only: CMS staff or the owning frontend user — never public.

router.get('/:id/poster-photo', async (req: Request, res: Response) => {
  try {
    const obit = await prisma.obituary.findUnique({
      where: { id: req.params.id as string },
      select: {
        posterPhotoData: true, posterPhotoMimeType: true, status: true,
        frontendUserId: true, submitterEmail: true,
      },
    });
    if (!obit?.posterPhotoData) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Poster photo not found' } });
      return;
    }

    const frontendUser = await resolveFrontendUser(req);
    const isOwner = !!frontendUser && (
      obit.frontendUserId
        ? obit.frontendUserId === frontendUser.id
        : obit.submitterEmail === frontendUser.email
    );
    let isCmsStaff = false;
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      const cmsUser = verifyToken(header.slice(7));
      isCmsStaff = !!cmsUser && await hasAccess(cmsUser.role, 'obituaries');
    }
    if (!isOwner && !isCmsStaff) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Poster photo not found' } });
      return;
    }
    const decryptedBytes = safeDecryptImage(obit.posterPhotoData);
    res.setHeader('Content-Type', obit.posterPhotoMimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(decryptedBytes);
  } catch (err) {
    console.error('[obituaries] GET /:id/poster-photo error:', err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch poster photo' } });
  }
});

// â”€â”€â”€ POST /submit â€” Public obituary submission (no auth required) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// ─── POST /drafts — Save an obituary as a private draft (owner only) ─────────

const draftRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many draft saves. Please try again later.' },
    });
  },
});

router.post(
  '/drafts',
  draftRateLimiter,
  requireFrontendUser,
  (req: Request, res: Response, next) => {
    upload.single('photo')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: { code: 'FILE_TOO_LARGE', message: 'File exceeds 5MB' } });
          return;
        }
        res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: err.message } });
        return;
      }
      validateUploadedImages(req, res, next);
    });
  },
  async (req: FrontendAuthenticatedRequest, res: Response) => {
    const parsed = draftObituarySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors as Record<string, string[]> },
      });
      return;
    }

    try {
      const data = parsed.data;
      const user = req.frontendUser!;
      const displayName = [data.firstName, data.middleName, data.surname]
        .filter(Boolean)
        .join(' ')
        .trim() || data.name || 'Obituary Draft';
      const slug = await generateUniqueSlug(displayName, 'obituary');

      const obituary = await prisma.obituary.create({
        data: {
          name: displayName,
          slug,
          content: data.lifeStory || data.content || '',
          status: 'DRAFT',
          submitterName: user.name,
          submitterEmail: user.email,
          frontendUserId: user.id,
          publishedAt: new Date(),
          imageMimeType: getImageMimeType(req.file),
          firstName: data.firstName || null,
          middleName: data.middleName || null,
          surname: data.surname || null,
          otherNames: data.otherNames || null,
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          dateOfDeath: data.dateOfDeath ? new Date(data.dateOfDeath) : null,
          placeOfBirth: data.placeOfBirth || null,
          lastResidentialAddress: data.lastResidentialAddress || null,
          fatherName: data.fatherName || null,
          motherName: data.motherName || null,
          maritalStatus: data.maritalStatus || null,
          spouseName: data.spouseName || null,
          brothersNames: data.brothersNames || null,
          sistersNames: data.sistersNames || null,
          fatherInLawName: data.fatherInLawName || null,
          motherInLawName: data.motherInLawName || null,
          sonsNames: data.sonsNames || null,
          daughtersNames: data.daughtersNames || null,
          sonsInLawNames: data.sonsInLawNames || null,
          daughtersInLawNames: data.daughtersInLawNames || null,
          grandchildrenNames: data.grandchildrenNames || null,
          occupations: data.occupations || null,
          hobbiesInterests: data.hobbiesInterests || null,
          communityActivities: data.communityActivities || null,
          otherDetails: data.otherDetails || null,
          lifeStory: data.lifeStory || null,
          ...(req.file && { imageData: encryptImage(req.file.buffer) as unknown as Uint8Array<ArrayBuffer> }),
        },
        select: ownerObituarySelect,
      });

      res.status(201).json(obituary);
    } catch (err) {
      console.error('[obituaries] POST /drafts error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to save draft' } });
    }
  },
);

router.post(
  '/submit',
  submitRateLimiter,
  requireFrontendUser,
  (req: Request, res: Response, next) => {
    upload.single('photo')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: { code: 'FILE_TOO_LARGE', message: 'File exceeds 5MB' } });
          return;
        }
        res.status(400).json({ error: { code: 'UPLOAD_ERROR', message: err.message } });
        return;
      }
      validateUploadedImages(req, res, next);
    });
  },
  async (req: FrontendAuthenticatedRequest, res: Response) => {
    const parsed = publicSubmitSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors as Record<string, string[]> },
      });
      return;
    }

    try {
      const data = parsed.data;
      const submitterName = req.frontendUser!.name;
      const submitterEmail = req.frontendUser!.email;

      // Build display name from firstName + surname (or legacy name field)
      const displayName = [data.firstName, data.middleName, data.surname]
        .filter(Boolean)
        .join(' ')
        .trim() || data.name || data.firstName;

      const slug = await generateUniqueSlug(displayName, 'obituary');

      // Build life story content from new fields or use legacy content
      const lifeStoryContent = data.lifeStory || data.content || '';

      const obituary = await prisma.obituary.create({
        data: {
          name: displayName,
          slug,
          content: lifeStoryContent,
          status: 'PENDING',
          submitterName,
          submitterEmail,
          frontendUserId: req.frontendUser!.id,
          publishedAt: new Date(),
          imageMimeType: getImageMimeType(req.file),
          // New detailed fields
          firstName: data.firstName,
          middleName: data.middleName,
          surname: data.surname,
          otherNames: data.otherNames,
          dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
          dateOfDeath: data.dateOfDeath ? new Date(data.dateOfDeath) : null,
          placeOfBirth: data.placeOfBirth,
          lastResidentialAddress: data.lastResidentialAddress,
          fatherName: data.fatherName,
          motherName: data.motherName,
          maritalStatus: data.maritalStatus,
          spouseName: data.spouseName,
          brothersNames: data.brothersNames,
          sistersNames: data.sistersNames,
          fatherInLawName: data.fatherInLawName,
          motherInLawName: data.motherInLawName,
          sonsNames: data.sonsNames,
          daughtersNames: data.daughtersNames,
          sonsInLawNames: data.sonsInLawNames,
          daughtersInLawNames: data.daughtersInLawNames,
          grandchildrenNames: data.grandchildrenNames,
          occupations: data.occupations,
          hobbiesInterests: data.hobbiesInterests,
          communityActivities: data.communityActivities,
          otherDetails: data.otherDetails,
          lifeStory: data.lifeStory,
          // Cast Buffer to Uint8Array<ArrayBuffer> for Prisma v6 Bytes field compatibility
          ...(req.file && { imageData: encryptImage(req.file.buffer) as unknown as Uint8Array<ArrayBuffer> }),
        },
        select: { id: true, name: true, slug: true, status: true, createdAt: true },
      });

      // Create admin notification
      createAdminNotification({
        type: 'obituary_submission',
        title: 'புதிய இரங்கல் சமர்ப்பிக்க',
        message: `${submitterName} submitted an obituary for "${displayName}"`,
        link: '/obituaries',
      });

      res.status(201).json({ message: 'Obituary submitted for review. It will appear after admin approval.', obituary });
    } catch (err) {
      console.error('[obituaries] POST /submit error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to submit obituary' } });
    }
  },
);

// â”€â”€â”€ POST / â€” Create obituary (Admin/Editor â€” auto-approved) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.post(
  '/',
  requireAuth,
    requirePermission('obituaries', 'create'),
uploadObituaryMedia,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createObituarySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors as Record<string, string[]> },
      });
      return;
    }

    const posterData = parsePosterData(parsed.data.posterData);
    if (posterData === 'invalid') {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'posterData must be a JSON object' } });
      return;
    }
    const imageFile = uploadedFile(req, 'image');
    const posterFile = uploadedFile(req, 'poster');
    const posterPhotoFile = uploadedFile(req, 'posterPhoto');

    try {
      const {
        name, content, imageUrl, sourceUrl, submitterName, submitterEmail, publishedAt,
        firstName, middleName, surname, otherNames, dateOfBirth, dateOfDeath,
        placeOfBirth, lastResidentialAddress, fatherName, motherName, maritalStatus,
        spouseName, brothersNames, sistersNames, fatherInLawName, motherInLawName,
        sonsNames, daughtersNames, sonsInLawNames, daughtersInLawNames,
        grandchildrenNames, occupations, hobbiesInterests, communityActivities,
        otherDetails, lifeStory,
      } = parsed.data;
      const slug = await generateUniqueSlug(name, 'obituary');

      const obituary = await prisma.obituary.create({
        data: {
          name, slug, content, imageUrl, sourceUrl, submitterName, submitterEmail,
          // Users with the publish action publish directly; everyone else
          // submits as PENDING for review.
          status: (await hasAction(req.user!.role, 'obituaries', 'publish')) ? 'APPROVED' : 'PENDING',
          createdById: req.user!.userId,
          publishedAt: publishedAt ? new Date(publishedAt) : new Date(),
          firstName, middleName, surname, otherNames,
          dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
          dateOfDeath: dateOfDeath ? new Date(dateOfDeath) : null,
          placeOfBirth, lastResidentialAddress, fatherName, motherName,
          maritalStatus, spouseName, brothersNames, sistersNames,
          fatherInLawName, motherInLawName, sonsNames, daughtersNames,
          sonsInLawNames, daughtersInLawNames, grandchildrenNames,
          occupations, hobbiesInterests, communityActivities, otherDetails, lifeStory,
          ...(imageFile && { imageMimeType: getImageMimeType(imageFile) }),
          // Cast Buffer to Uint8Array<ArrayBuffer> for Prisma v6 Bytes field compatibility
          ...(imageFile && { imageData: encryptImage(imageFile.buffer) as unknown as Uint8Array<ArrayBuffer> }),
          ...(posterFile && { posterImageMimeType: getImageMimeType(posterFile) }),
          ...(posterFile && { posterImageData: encryptImage(posterFile.buffer) as unknown as Uint8Array<ArrayBuffer> }),
          ...(posterPhotoFile && { posterPhotoMimeType: getImageMimeType(posterPhotoFile) }),
          ...(posterPhotoFile && { posterPhotoData: encryptImage(posterPhotoFile.buffer) as unknown as Uint8Array<ArrayBuffer> }),
          // '' clears the poster (SQL NULL); a parsed object is stored as JSON.
          ...(posterData !== undefined && { posterData: posterData ?? Prisma.DbNull }),
        },
        select: { id: true, name: true, slug: true, content: true, status: true, publishedAt: true, createdAt: true },
      });

      await invalidateByTags(['obituaries', 'search']);
      revalidateFrontend();

      audit(req, 'obituary.create', { entity: { type: 'obituary', id: obituary.id, label: obituary.name } });

      res.status(201).json(obituary);
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        res.status(409).json({ error: { code: 'CONFLICT', message: 'An obituary with this source URL or slug already exists' } });
        return;
      }
      console.error('[obituaries] POST / error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create obituary' } });
    }
  },
);

// â”€â”€â”€ PUT /:id â€” Update obituary (Admin/Editor â€” includes approve/reject) â”€â”€â”€â”€

router.put(
  '/:id',
  requireAuth,
    requirePermission('obituaries', 'edit'),
uploadObituaryMedia,
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateObituarySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Invalid data', details: parsed.error.flatten().fieldErrors as Record<string, string[]> },
      });
      return;
    }

    const posterData = parsePosterData(parsed.data.posterData);
    if (posterData === 'invalid') {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'posterData must be a JSON object' } });
      return;
    }
    const imageFile = uploadedFile(req, 'image');
    const posterFile = uploadedFile(req, 'poster');
    const posterPhotoFile = uploadedFile(req, 'posterPhoto');

    try {
      const id = req.params.id as string;
      const existing = await prisma.obituary.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
        return;
      }

      const {
        name, content, imageUrl, sourceUrl, submitterName, submitterEmail, status, publishedAt,
        firstName, middleName, surname, otherNames, dateOfBirth, dateOfDeath,
        placeOfBirth, lastResidentialAddress, fatherName, motherName, maritalStatus,
        spouseName, brothersNames, sistersNames, fatherInLawName, motherInLawName,
        sonsNames, daughtersNames, sonsInLawNames, daughtersInLawNames,
        grandchildrenNames, occupations, hobbiesInterests, communityActivities,
        otherDetails, lifeStory,
      } = parsed.data;

      if (status !== undefined && !(await hasAction(req.user!.role, 'obituaries', 'publish'))) {
        res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'You do not have permission to review obituary submissions' },
        });
        return;
      }

      const obituary = await prisma.obituary.update({
        where: { id },
        data: {
          ...(name !== undefined && { name }),
          ...(content !== undefined && { content }),
          ...(imageUrl !== undefined && { imageUrl }),
          ...(sourceUrl !== undefined && { sourceUrl }),
          ...(submitterName !== undefined && { submitterName }),
          ...(submitterEmail !== undefined && { submitterEmail }),
          ...(firstName !== undefined && { firstName }),
          ...(middleName !== undefined && { middleName }),
          ...(surname !== undefined && { surname }),
          ...(otherNames !== undefined && { otherNames }),
          ...(dateOfBirth !== undefined && { dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null }),
          ...(dateOfDeath !== undefined && { dateOfDeath: dateOfDeath ? new Date(dateOfDeath) : null }),
          ...(placeOfBirth !== undefined && { placeOfBirth }),
          ...(lastResidentialAddress !== undefined && { lastResidentialAddress }),
          ...(fatherName !== undefined && { fatherName }),
          ...(motherName !== undefined && { motherName }),
          ...(maritalStatus !== undefined && { maritalStatus }),
          ...(spouseName !== undefined && { spouseName }),
          ...(brothersNames !== undefined && { brothersNames }),
          ...(sistersNames !== undefined && { sistersNames }),
          ...(fatherInLawName !== undefined && { fatherInLawName }),
          ...(motherInLawName !== undefined && { motherInLawName }),
          ...(sonsNames !== undefined && { sonsNames }),
          ...(daughtersNames !== undefined && { daughtersNames }),
          ...(sonsInLawNames !== undefined && { sonsInLawNames }),
          ...(daughtersInLawNames !== undefined && { daughtersInLawNames }),
          ...(grandchildrenNames !== undefined && { grandchildrenNames }),
          ...(occupations !== undefined && { occupations }),
          ...(hobbiesInterests !== undefined && { hobbiesInterests }),
          ...(communityActivities !== undefined && { communityActivities }),
          ...(otherDetails !== undefined && { otherDetails }),
          ...(lifeStory !== undefined && { lifeStory }),
          ...(status !== undefined && { status }),
          // Record who reviewed when the status actually changes
          ...(status !== undefined && status !== existing.status && ['APPROVED', 'REJECTED'].includes(status)
            ? { reviewedById: req.user!.userId }
            : {}),
          ...(publishedAt !== undefined
            ? { publishedAt: new Date(publishedAt) }
            : status === 'APPROVED' && existing.status !== 'APPROVED'
              ? { publishedAt: new Date() }
              : {}),
          ...(imageFile && { imageMimeType: getImageMimeType(imageFile) }),
          // Cast Buffer to Uint8Array<ArrayBuffer> for Prisma v6 Bytes field compatibility
          ...(imageFile && { imageData: encryptImage(imageFile.buffer) as unknown as Uint8Array<ArrayBuffer> }),
          ...(posterFile && { posterImageMimeType: getImageMimeType(posterFile) }),
          ...(posterFile && { posterImageData: encryptImage(posterFile.buffer) as unknown as Uint8Array<ArrayBuffer> }),
          ...(posterPhotoFile && { posterPhotoMimeType: getImageMimeType(posterPhotoFile) }),
          ...(posterPhotoFile && { posterPhotoData: encryptImage(posterPhotoFile.buffer) as unknown as Uint8Array<ArrayBuffer> }),
          // '' clears the whole poster (values + image + designer photo);
          // an object updates values only.
          ...(posterData === null
            ? { posterData: Prisma.DbNull, posterImageData: null, posterImageMimeType: null, posterPhotoData: null, posterPhotoMimeType: null }
            : posterData !== undefined ? { posterData } : {}),
        },
        select: { id: true, name: true, slug: true, content: true, status: true, publishedAt: true, createdAt: true },
      });

      await invalidateByTags(['obituaries', 'search', `obituary:${id}`]);
      revalidateFrontend();

      const statusChanged = status !== undefined && status !== existing.status;
      audit(req, statusChanged && status === 'APPROVED' ? 'obituary.approve'
        : statusChanged && status === 'REJECTED' ? 'obituary.reject'
        : 'obituary.update', {
        entity: { type: 'obituary', id, label: obituary.name },
        metadata: statusChanged ? { from: existing.status, to: status } : undefined,
      });

      res.json(obituary);
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        res.status(409).json({ error: { code: 'CONFLICT', message: 'Another obituary already uses this source URL' } });
        return;
      }
      console.error('[obituaries] PUT /:id error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update obituary' } });
    }
  },
);

// â”€â”€â”€ DELETE /:id â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

router.delete(
  '/:id',
  requireAuth,
    requirePermission('obituaries', 'delete'),
async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;
      const existing = await prisma.obituary.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Obituary not found' } });
        return;
      }
      await prisma.obituary.delete({ where: { id } });
      await invalidateByTags(['obituaries', 'search', `obituary:${id}`]);
      revalidateFrontend();

      audit(req, 'obituary.delete', {
        entity: { type: 'obituary', id, label: existing.name },
        metadata: { status: existing.status },
      });

      res.json({ message: 'Obituary deleted' });
    } catch (err) {
      console.error('[obituaries] DELETE /:id error:', err);
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to delete obituary' } });
    }
  },
);

export default router;

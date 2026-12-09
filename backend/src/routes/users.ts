import { Router, Response } from 'express';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { requireAuth, AuthenticatedRequest } from '../lib/auth';
import { requirePermission, isValidRole } from '../lib/permissions';
import { audit } from '../lib/audit';
import { generateUniqueSlug } from '../lib/slug';

const router = Router();

// ─── Zod Schemas ─────────────────────────────────────────────────────────────

const createUserSchema = z.object({
  email: z.string().email('Valid email is required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(1, 'Name is required'),
  role: z.string().min(1).max(50).optional(),
  bio: z.string().optional(),
  profileImage: z.string().optional(),
  socialLinks: z.record(z.string(), z.string()).optional(),
});

const updateUserSchema = z.object({
  email: z.string().email().optional(),
  password: z.string().min(8).optional(),
  name: z.string().min(1).optional(),
  role: z.string().min(1).max(50).optional(),
  bio: z.string().nullable().optional(),
  profileImage: z.string().nullable().optional(),
  socialLinks: z.record(z.string(), z.string()).nullable().optional(),
});

const BCRYPT_COST = 10;

// Roles a non-ADMIN actor may assign. 'ADMIN' and custom roles are
// privilege constructs defined in the permission matrix — assigning them
// is an admin-only decision, otherwise users.edit/users.create holders
// could mint themselves full access.
const DELEGATABLE_ROLES = new Set(['EDITOR', 'AUTHOR']);

function canAssignRole(actorRole: string, targetRole: string): boolean {
  return actorRole === 'ADMIN' || DELEGATABLE_ROLES.has(targetRole);
}

function forbiddenRole(req: AuthenticatedRequest, res: Response): boolean {
  res.status(403).json({
    error: { code: 'FORBIDDEN', message: 'Only administrators can assign this role' },
  });
  return true;
}

// ─── POST / — Create user (Admin only) ──────────────────────────────────────

router.post(
  '/',
  requireAuth,
    requirePermission('users', 'create'),
async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: parsed.error.flatten().fieldErrors as Record<string, string[]>,
        },
      });
      return;
    }

    try {
      const { email, password, name, role, bio, profileImage, socialLinks } = parsed.data;

      if (role && !(await isValidRole(role))) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Unknown role' } });
        return;
      }

      const effectiveRole = role ?? 'AUTHOR';
      if (!canAssignRole(req.user!.role, effectiveRole)) {
        forbiddenRole(req, res);
        return;
      }

      // Check for duplicate email
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) {
        res.status(409).json({
          error: { code: 'DUPLICATE_EMAIL', message: 'A user with this email already exists' },
        });
        return;
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
      const slug = await generateUniqueSlug(name, 'user');

      const user = await prisma.user.create({
        data: {
          email,
          passwordHash,
          name,
          slug,
          role: effectiveRole,
          bio: bio ?? null,
          profileImage: profileImage ?? null,
          socialLinks: socialLinks === undefined ? undefined : socialLinks,
        },
        select: {
          id: true, email: true, name: true, slug: true, role: true,
          bio: true, profileImage: true, socialLinks: true, createdAt: true, updatedAt: true,
        },
      });

      audit(req, 'user.create', { entity: { type: 'user', id: user.id, label: user.email }, metadata: { role: user.role, name: user.name } });
      res.status(201).json(user);
    } catch (err) {
      console.error('[users] POST / error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to create user' },
      });
    }
  },
);

// ─── GET / — List users (Admin only), paginated ─────────────────────────────

router.get(
  '/',
  requireAuth,
    requirePermission('users', 'view'),
async (req: AuthenticatedRequest, res: Response) => {
    try {
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const pageSize = Math.min(100, Math.max(1, parseInt(req.query.pageSize as string) || 10));
      const skip = (page - 1) * pageSize;
      const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
      const role = typeof req.query.role === 'string' ? req.query.role.trim().slice(0, 50) : '';

      const where: Record<string, unknown> = {};
      if (search) {
        where.OR = [
          { name: { contains: search } },
          { email: { contains: search } },
        ];
      }
      if (role) where.role = role;

      const [data, total] = await Promise.all([
        prisma.user.findMany({
          where,
          select: {
            id: true, email: true, name: true, slug: true, role: true,
            bio: true, profileImage: true, socialLinks: true, createdAt: true, updatedAt: true,
          },
          orderBy: { createdAt: 'desc' },
          skip,
          take: pageSize,
        }),
        prisma.user.count({ where }),
      ]);

      const totalPages = Math.ceil(total / pageSize);
      res.json({ data, total, page, pageSize, totalPages });
    } catch (err) {
      console.error('[users] GET / error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch users' },
      });
    }
  },
);

// ─── PUT /:id — Update user (Admin only) ────────────────────────────────────

router.put(
  '/:id',
  requireAuth,
    requirePermission('users', 'edit'),
async (req: AuthenticatedRequest, res: Response) => {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid request body',
          details: parsed.error.flatten().fieldErrors as Record<string, string[]>,
        },
      });
      return;
    }

    try {
      const id = req.params.id as string;

      const existing = await prisma.user.findUnique({ where: { id } });
      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'User not found' },
        });
        return;
      }

      // Non-admin actors cannot modify admin accounts at all — otherwise
      // users.edit could reset an admin's password and take over the account.
      if (existing.role === 'ADMIN' && req.user!.role !== 'ADMIN') {
        forbiddenRole(req, res);
        return;
      }

      const { email, password, name, role, bio, profileImage, socialLinks } = parsed.data;

      if (role && !(await isValidRole(role))) {
        res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Unknown role' } });
        return;
      }

      if (role && !canAssignRole(req.user!.role, role)) {
        forbiddenRole(req, res);
        return;
      }

      // Check email uniqueness if changing
      if (email && email !== existing.email) {
        const dup = await prisma.user.findUnique({ where: { email } });
        if (dup) {
          res.status(409).json({
            error: { code: 'DUPLICATE_EMAIL', message: 'A user with this email already exists' },
          });
          return;
        }
      }

      let newSlug: string | undefined;
      if (name && name !== existing.name) {
        newSlug = await generateUniqueSlug(name, 'user');
      }

      let passwordHash: string | undefined;
      if (password) {
        passwordHash = await bcrypt.hash(password, BCRYPT_COST);
      }

      const user = await prisma.user.update({
        where: { id },
        data: {
          ...(email !== undefined && { email }),
          ...(passwordHash && { passwordHash }),
          ...(name !== undefined && { name }),
          ...(newSlug && { slug: newSlug }),
          ...(role !== undefined && { role }),
          ...(bio !== undefined && { bio }),
          ...(profileImage !== undefined && { profileImage }),
          ...(socialLinks !== undefined && {
            socialLinks: socialLinks === null ? Prisma.DbNull : socialLinks,
          }),
        },
        select: {
          id: true, email: true, name: true, slug: true, role: true,
          bio: true, profileImage: true, socialLinks: true, createdAt: true, updatedAt: true,
        },
      });

      audit(req, 'user.update', {
        entity: { type: 'user', id: user.id, label: user.email },
        metadata: {
          roleFrom: existing.role, roleTo: user.role,
          passwordChanged: Boolean(passwordHash),
          emailChanged: user.email !== existing.email,
        },
      });
      res.json(user);
    } catch (err) {
      console.error('[users] PUT /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to update user' },
      });
    }
  },
);

// ─── DELETE /:id — Delete user (Admin only) ──────────────────────────────────

router.delete(
  '/:id',
  requireAuth,
    requirePermission('users', 'delete'),
async (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = req.params.id as string;

      const existing = await prisma.user.findUnique({
        where: { id },
        include: { _count: { select: { articles: true } } },
      });

      if (!existing) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'User not found' },
        });
        return;
      }

      if (existing.role === 'ADMIN' && req.user!.role !== 'ADMIN') {
        forbiddenRole(req, res);
        return;
      }

      // Prevent deleting users with articles (referential integrity)
      if (existing._count.articles > 0) {
        res.status(409).json({
          error: {
            code: 'HAS_ARTICLES',
            message: `Cannot delete user with ${existing._count.articles} associated article(s). Reassign or delete them first.`,
          },
        });
        return;
      }

      await prisma.user.delete({ where: { id } });

      audit(req, 'user.delete', { entity: { type: 'user', id, label: existing.email }, metadata: { role: existing.role, name: existing.name } });
      res.json({ message: 'User deleted successfully' });
    } catch (err) {
      console.error('[users] DELETE /:id error:', err);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Failed to delete user' },
      });
    }
  },
);

export default router;

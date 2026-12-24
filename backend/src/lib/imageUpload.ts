import sharp from 'sharp';
import type { Request, Response, NextFunction } from 'express';

/**
 * Upload content validation.
 *
 * Multer's fileFilter only sees the client-supplied Content-Type, which is
 * trivially spoofed. These helpers verify the actual bytes with sharp before
 * an upload is stored or encrypted, so a renamed executable/script can never
 * reach the image pipeline.
 */

/** Reject absurdly large images (decompression-bomb guard). */
const MAX_INPUT_PIXELS = 64_000_000; // ~8000x8000
const MAX_DIMENSION = 12000;

const MIME_TO_FORMAT: Record<string, string> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
};

/**
 * Returns true when `buffer` really is the image format claimed by
 * `mimetype`, within sane dimension limits.
 */
export async function isValidImageUpload(buffer: Buffer, mimetype: string): Promise<boolean> {
  const expected = MIME_TO_FORMAT[mimetype];
  if (!expected || buffer.length === 0) return false;
  try {
    const meta = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
    if (meta.format !== expected) return false;
    if (!meta.width || !meta.height) return false;
    if (meta.width > MAX_DIMENSION || meta.height > MAX_DIMENSION) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Express middleware: validates every file multer already parsed on the
 * request (req.file or req.files, any field name). Rejects with 400 before
 * the route handler stores anything.
 */
export async function validateUploadedImages(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const files: Express.Multer.File[] = [];
  if (req.file) files.push(req.file);
  if (req.files) {
    const grouped = req.files as Record<string, Express.Multer.File[]>;
    for (const list of Object.values(grouped)) files.push(...list);
  }
  for (const file of files) {
    if (!(await isValidImageUpload(file.buffer, file.mimetype))) {
      res.status(400).json({
        error: { code: 'INVALID_IMAGE', message: 'Uploaded file is not a valid image' },
      });
      return;
    }
  }
  next();
}

import { Request } from 'express';

export interface PaginationParams {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

/**
 * Returns pagination params when the client opted in via `page` or
 * `pageSize` query params, or null when the legacy unpaginated
 * response shape should be used.
 */
export function parsePagination(req: Request, defaultPageSize = 20, maxPageSize = 100): PaginationParams | null {
  const hasPage = req.query.page !== undefined;
  const hasPageSize = req.query.pageSize !== undefined;
  if (!hasPage && !hasPageSize) return null;

  const page = Math.max(1, parseInt(req.query.page as string) || 1);
  const pageSize = Math.min(maxPageSize, Math.max(1, parseInt(req.query.pageSize as string) || defaultPageSize));
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function paginatedResponse<T>(data: T[], total: number, p: PaginationParams) {
  return {
    data,
    total,
    page: p.page,
    pageSize: p.pageSize,
    totalPages: Math.ceil(total / p.pageSize),
  };
}

export function parseSearch(req: Request, maxLen = 100): string | undefined {
  const q = req.query.search ?? req.query.q;
  if (typeof q !== 'string') return undefined;
  const trimmed = q.trim().slice(0, maxLen);
  return trimmed || undefined;
}

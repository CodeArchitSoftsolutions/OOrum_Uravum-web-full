'use client';

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  disabled?: boolean;
}

function pageWindow(page: number, totalPages: number): (number | '…')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) out.push('…');
    out.push(p);
    prev = p;
  }
  return out;
}

export default function Pagination({
  page, pageSize, total, totalPages, onPageChange, onPageSizeChange, pageSizeOptions, disabled,
}: PaginationProps) {
  if (total === 0) return null;

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-1 pt-3">
      <p className="text-xs text-gray-500">
        Showing {from}–{to} of {total}
      </p>
      <div className="flex items-center gap-2">
        {onPageSizeChange && pageSizeOptions && (
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            disabled={disabled}
            className="border rounded px-2 py-2 min-h-[44px] text-xs text-gray-600"
            aria-label="Rows per page"
          >
            {pageSizeOptions.map((s) => (
              <option key={s} value={s}>{s} / page</option>
            ))}
          </select>
        )}
        <button
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="px-4 py-2 min-h-[44px] rounded border text-sm disabled:opacity-50 hover:bg-gray-50"
        >
          Prev
        </button>
        <div className="flex items-center gap-1">
          {pageWindow(page, totalPages).map((p, i) =>
            p === '…' ? (
              <span key={`e${i}`} className="px-2 text-gray-400 text-sm">…</span>
            ) : (
              <button
                key={p}
                disabled={disabled}
                onClick={() => onPageChange(p)}
                className={`inline-flex items-center justify-center min-w-[44px] h-11 px-2 rounded text-sm ${
                  p === page ? 'bg-blue-600 text-white' : 'border hover:bg-gray-50'
                }`}
                aria-current={p === page ? 'page' : undefined}
              >
                {p}
              </button>
            ),
          )}
        </div>
        <button
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="px-4 py-2 min-h-[44px] rounded border text-sm disabled:opacity-50 hover:bg-gray-50"
        >
          Next
        </button>
      </div>
    </div>
  );
}

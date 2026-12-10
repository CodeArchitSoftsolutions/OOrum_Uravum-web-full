import type { ReactNode } from 'react';

/**
 * Bilingual label: renders "English (Tamil)".
 * Use for every user-facing UI string so readers see both languages.
 * For long prose pass `block` — renders English paragraph with the Tamil
 * original underneath in muted text instead of inline parentheses.
 */
export function Bi({
  en,
  ta,
  block = false,
  className = '',
}: {
  en: ReactNode;
  ta: ReactNode;
  block?: boolean;
  className?: string;
}) {
  if (block) {
    return (
      <span className={className}>
        <span className="block">{en}</span>
        <span className="block mt-1 text-[0.85em] text-foreground/50">{ta}</span>
      </span>
    );
  }
  return (
    <span className={className}>
      {en} <span className="text-foreground/50">({ta})</span>
    </span>
  );
}

export default Bi;

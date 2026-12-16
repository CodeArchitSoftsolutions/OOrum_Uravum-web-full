'use client';

import { useEffect, useRef, useState } from 'react';

interface Option {
  value: string;
  label: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** 'text' (debounced), 'select', or 'date'. Default 'text'. */
  kind?: 'text' | 'select' | 'date';
  placeholder?: string;
  options?: Option[];
  className?: string;
}

/**
 * Compact filter control rendered inside a table column header, beneath the
 * column label. Text input is debounced; select/date fire immediately.
 * `value=""` means "no filter" — callers should omit the param when empty.
 */
export default function ColumnFilter({ value, onChange, kind = 'text', placeholder = 'Filter…', options = [], className = '' }: Props) {
  const [draft, setDraft] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the draft in sync when the filter is cleared/reset externally.
  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const handleText = (v: string) => {
    setDraft(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(v), 400);
  };

  const base = 'w-full text-xs border rounded px-2 py-2 min-h-[40px] bg-white focus:outline-none focus:ring-2 focus:ring-blue-400';

  if (kind === 'select') {
    return (
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${base} ${className}`} aria-label={placeholder}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    );
  }

  if (kind === 'date') {
    return (
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${base} ${className}`}
        aria-label={placeholder}
      />
    );
  }

  return (
    <input
      type="text"
      value={draft}
      onChange={(e) => handleText(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className={`${base} ${className}`}
    />
  );
}

'use client';

import { useMemo } from 'react';

export interface CategoryNode {
  id: string;
  name: string;
  slug?: string;
  parentId: string | null;
  children?: CategoryNode[];
}

interface Props {
  /** Flat deduped category list with parentId populated. */
  categories: CategoryNode[];
  /** Currently selected category id ('' = none). */
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  className?: string;
}

const byName = (a: CategoryNode, b: CategoryNode) => a.name.localeCompare(b.name);

/**
 * Flattens the hierarchical /categories tree response into a deduped flat
 * list. The endpoint returns every category at top level AND nested under
 * its parent, so duplicates must be removed by id.
 */
export function flattenCategoryTree(tree: CategoryNode[]): CategoryNode[] {
  const seen = new Set<string>();
  const flat: CategoryNode[] = [];
  const walk = (nodes: CategoryNode[]) => {
    for (const n of nodes) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      flat.push(n);
      if (n.children?.length) walk(n.children);
    }
  };
  walk(tree);
  return flat;
}

/**
 * Cascading parent → sub-category selector. Level 0 lists root categories;
 * each deeper level lists the children of the previous selection and only
 * renders when that node has children. Any level may be the final choice —
 * picking a parent without a child files the item under the parent itself.
 */
export default function CategoryCascadeSelect({ categories, value, onChange, disabled, className }: Props) {
  const { roots, childrenMap, byId, path } = useMemo(() => {
    const byId = new Map(categories.map((c) => [c.id, c]));
    const childrenMap = new Map<string, CategoryNode[]>();
    const roots: CategoryNode[] = [];
    for (const c of categories) {
      const parent = c.parentId ? byId.get(c.parentId) : undefined;
      if (parent) {
        const arr = childrenMap.get(parent.id) ?? [];
        arr.push(c);
        childrenMap.set(parent.id, arr);
      } else {
        roots.push(c);
      }
    }
    for (const arr of childrenMap.values()) arr.sort(byName);
    roots.sort(byName);

    // Derive the selection path (root → … → selected node) from `value`.
    const path: string[] = [];
    let cur = value ? byId.get(value) : undefined;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      path.unshift(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return { roots, childrenMap, byId, path };
  }, [categories, value]);

  // Rendered levels: one per path entry, plus one extra when the deepest
  // selected node has children (so the user can optionally go deeper).
  const levelCount = path.length + (path.length > 0 && childrenMap.has(path[path.length - 1]) ? 1 : 0);
  const levels = Math.max(1, levelCount);

  const handleLevel = (lvl: number, raw: string) => {
    if (raw === '') {
      // "Keep parent" at a deeper level, or clear everything at level 0.
      const parent = lvl > 0 ? path[lvl - 1] : '';
      onChange(parent ?? '');
    } else {
      onChange(raw);
    }
  };

  return (
    <div className={className}>
      {Array.from({ length: levels }, (_, lvl) => {
        const selectedId = path[lvl];
        const parentNode = lvl > 0 ? byId.get(path[lvl - 1]) : undefined;
        const options = lvl === 0 ? roots : (childrenMap.get(path[lvl - 1]) ?? []);
        return (
          <select
            key={lvl}
            value={selectedId ?? ''}
            onChange={(e) => handleLevel(lvl, e.target.value)}
            disabled={disabled}
            className="w-full border rounded px-3 py-2 text-sm bg-white"
            aria-label={lvl === 0 ? 'Parent category' : `Sub-category level ${lvl + 1}`}
          >
            <option value="">
              {lvl === 0
                ? 'Select category'
                : parentNode
                  ? `— ${parentNode.name} (no sub-category)`
                  : 'Select sub-category'}
            </option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        );
      })}
    </div>
  );
}

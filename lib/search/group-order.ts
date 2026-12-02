/**
 * Grouped-dropdown display order for the search overlay (client-safe, pure).
 *
 * Extracted from SearchBox so the Q-180 improvement-3 rule - the blog index
 * shows the Blogs group first, the video index the Videos group first - lives
 * in one testable place. Presentation only: which items match, their ranking,
 * and the per-group caps never change here; only the order the GROUPS render in.
 */

import type { SearchItemType } from './types';

export interface SearchGroupDef {
  type: SearchItemType;
  cap: number;
  heading: string;
}

/** Default display order + per-group caps for the grouped dropdown. */
export const SEARCH_GROUP_ORDER: SearchGroupDef[] = [
  { type: 'category', cap: 4, heading: 'Categories' },
  { type: 'product', cap: 6, heading: 'Products' },
  { type: 'brand', cap: 3, heading: 'Brands' },
  { type: 'blog', cap: 3, heading: 'Blogs' },
  { type: 'video', cap: 3, heading: 'Videos' },
  { type: 'faq', cap: 3, heading: 'FAQs' },
];

/**
 * The group order with `priorityType` lifted to the front (Q-180). No priority
 * (the header box) returns the default order unchanged; every other group keeps
 * its existing relative order.
 */
export function orderedSearchGroups(priorityType?: SearchItemType): SearchGroupDef[] {
  if (!priorityType) return SEARCH_GROUP_ORDER;
  return [
    ...SEARCH_GROUP_ORDER.filter((g) => g.type === priorityType),
    ...SEARCH_GROUP_ORDER.filter((g) => g.type !== priorityType),
  ];
}

export interface GroupedSearchResults<T> {
  sections: { heading: string; type: SearchItemType; startIndex: number; items: T[] }[];
  /** The flat list in display order: what the keyboard walks and what is on screen. */
  ordered: T[];
}

/**
 * Results grouped into the dropdown's sections, in display order (moved here
 * from SearchBox's own memo, unchanged, by SEARCH-401 so the search log can
 * name the results the visitor actually saw first without a second copy of
 * the rule).
 */
export function groupSearchResults<T extends { type: SearchItemType }>(
  results: T[],
  priorityType?: SearchItemType,
): GroupedSearchResults<T> {
  const groups = orderedSearchGroups(priorityType);
  const sections: GroupedSearchResults<T>['sections'] = [];
  const ordered: T[] = [];
  for (const g of groups) {
    const items = results.filter((r) => r.type === g.type).slice(0, g.cap);
    if (items.length === 0) continue;
    sections.push({ heading: g.heading, type: g.type, startIndex: ordered.length, items });
    ordered.push(...items);
  }
  return { sections, ordered };
}

/**
 * The rules behind the product-strip picker (UX-300), with no React in them.
 *
 * The picker (ProductStripPicker.tsx) is the search box Patrick asked for on
 * the product blocks: type once, click several products, the list stays open.
 * Everything it decides lives here so it can be tested without a Studio:
 *
 *   - which products it offers (the build-time Geiger list plus Patrick's own
 *     published Product Pages and Custom Products, read live);
 *   - how a search is ranked (the Category Override picker's own `rankMatches`,
 *     unchanged, run once per kind so a broad word cannot push one kind out);
 *   - which options are already in the block;
 *   - and the ONE thing that must never be done by hand: turning a pick into
 *     the entry that is stored.
 *
 * THE TRAP (FIX-870). One of Patrick's own products must be stored as a
 * REFERENCE, never as a `custom-<id>` SKU: stored as a SKU it is looked up in
 * the catalog, found nowhere, and the strip renders nothing at all. So this
 * module never builds an entry. It hands the shared write helper
 * (lib/products/strip-entry-write.ts) the same kind of suggestion the AI
 * writers hand it, a catalog SKU or the synthetic `custom-<_id>`, and stores
 * whatever the helper returns. lib/products/strip-entry-write-guard.test.ts
 * fails if a strip entry is constructed here or in the component.
 *
 * Pure: no fs, no fetch, no `sanity` import. Bundled into the Studio.
 */
import { normalizeSku } from '../../lib/products/hidden-skus';
import {
  SYNTHETIC_SKU_PREFIX,
  stripEntryForSuggestion,
  type StripWriteEntry,
} from '../../lib/products/strip-entry-write';
import { rankMatches } from './rank-matches';

/** Rows the dropdown renders in all, the Category Override picker's own figure. */
export const STRIP_RESULT_LIMIT = 30;
/** At most this many of those rows are Patrick's own products, so Geiger rows are never crowded out. */
export const STRIP_OWN_RESULT_LIMIT = 10;

export type StripOptionKind = 'geiger' | 'productPage' | 'customProduct';

/** One row the picker can offer. */
export interface StripOption {
  kind: StripOptionKind;
  /**
   * What the write helper is given: the catalog SKU for a Geiger product, the
   * synthetic `custom-<_id>` for one of Patrick's own. Never stored as is.
   */
  suggestionSku: string;
  /** The product name or the document title. */
  title: string;
  brand: string | null;
  /** The Geiger SKU, or the real item number on a Product Page. Display and search only. */
  itemNumber: string | null;
  /** A Product Page's slug (its address is /products/<slug>). */
  slug: string | null;
  /** True for a document that exists only as a draft: shown, never addable. */
  unpublished: boolean;
}

/** One entry of the build-time product-list.json. */
export interface GeigerListEntry {
  sku: string;
  name: string;
  brand: string | null;
}

/** One row of the live read of Patrick's own products (raw perspective, drafts included). */
export interface OwnProductDoc {
  _id: string;
  _type: string;
  title?: string | null;
  slug?: string | null;
  sku?: string | null;
  brand?: string | null;
}

/**
 * The live read. Raw perspective on purpose: a draft-only Product Page is
 * listed as "not published yet" instead of being silently absent, which would
 * read as "the picker cannot find my page".
 */
export const OWN_PRODUCTS_QUERY = `*[_type in ["productPage", "customProduct"] && !(_id in path("versions.**"))]{
  _id,
  _type,
  title,
  "slug": slug.current,
  sku,
  brand
}`;

const DRAFT_PREFIX = 'drafts.';

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function geigerOptions(products: readonly GeigerListEntry[]): StripOption[] {
  const out: StripOption[] = [];
  for (const p of products) {
    const sku = text(p?.sku);
    if (!sku) continue;
    out.push({
      kind: 'geiger',
      suggestionSku: sku,
      title: text(p.name) || sku,
      brand: text(p.brand) || null,
      itemNumber: sku,
      slug: null,
      unpublished: false,
    });
  }
  return out;
}

/**
 * Patrick's own products as options. A published document wins over its own
 * draft copy (the published title is what the card will show); a document
 * that exists only as a draft is kept, flagged `unpublished`.
 */
export function ownOptionsFromDocs(docs: readonly OwnProductDoc[]): StripOption[] {
  const published = new Map<string, OwnProductDoc>();
  const draftOnly = new Map<string, OwnProductDoc>();
  for (const doc of docs) {
    const id = text(doc?._id);
    if (!id || id.startsWith(DRAFT_PREFIX)) continue;
    if (doc._type !== 'productPage' && doc._type !== 'customProduct') continue;
    published.set(id, doc);
  }
  for (const doc of docs) {
    const id = text(doc?._id);
    if (!id.startsWith(DRAFT_PREFIX)) continue;
    if (doc._type !== 'productPage' && doc._type !== 'customProduct') continue;
    const publishedId = id.slice(DRAFT_PREFIX.length);
    if (!publishedId || published.has(publishedId)) continue;
    draftOnly.set(publishedId, doc);
  }

  const toOption = (id: string, doc: OwnProductDoc, unpublished: boolean): StripOption => ({
    kind: doc._type === 'productPage' ? 'productPage' : 'customProduct',
    suggestionSku: `${SYNTHETIC_SKU_PREFIX}${id}`,
    title: text(doc.title) || 'Untitled',
    brand: text(doc.brand) || null,
    itemNumber: text(doc.sku) || null,
    slug: text(doc.slug) || null,
    unpublished,
  });

  const out = [
    ...[...published].map(([id, doc]) => toOption(id, doc, false)),
    ...[...draftOnly].map(([id, doc]) => toOption(id, doc, true)),
  ];
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * The identity an option and a stored entry share, so "already in this block"
 * is one comparison: `sku:<normalized SKU>` for a Geiger product (the site's
 * own SKU comparison: trimmed, case-insensitive, inner spaces kept), and
 * `ref:<document id>` for one of Patrick's own.
 */
export function optionIdentity(option: StripOption): string {
  if (option.kind === 'geiger') return `sku:${normalizeSku(option.suggestionSku)}`;
  return `ref:${option.suggestionSku.slice(SYNTHETIC_SKU_PREFIX.length)}`;
}

/**
 * The identities already stored in a strip's array. Reads only: a reference
 * entry by its `_ref`, a SKU entry by its `sku`. A manual card (no SKU) and a
 * legacy `custom-<id>` SKU (the FIX-870 shape, which renders nothing) count as
 * nothing, so neither can block a proper add.
 */
export function addedIdentities(value: unknown): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(value)) return out;
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as { _ref?: unknown; sku?: unknown };
    const ref = text(entry._ref);
    if (ref) {
      out.add(`ref:${ref.startsWith(DRAFT_PREFIX) ? ref.slice(DRAFT_PREFIX.length) : ref}`);
      continue;
    }
    const sku = normalizeSku(typeof entry.sku === 'string' ? entry.sku : '');
    if (sku && !sku.startsWith(SYNTHETIC_SKU_PREFIX.toUpperCase())) out.add(`sku:${sku}`);
  }
  return out;
}

export interface RankedStripOptions {
  /** Patrick's own products that match, best first (at most STRIP_OWN_RESULT_LIMIT). */
  own: StripOption[];
  ownTotal: number;
  /** Geiger products that match, best first (the rest of the STRIP_RESULT_LIMIT rows). */
  geiger: StripOption[];
  geigerTotal: number;
}

/**
 * Rank a search over both kinds. `query` is already trimmed and lower-cased
 * (the component does it inside its debounce, as both existing pickers do).
 *
 * Each kind goes through the SAME `rankMatches` the Category Override picker
 * uses, unchanged. They are ranked separately and shown as two labelled groups
 * in one dropdown, Patrick's own first: ranked together, a broad word such as
 * "pens" matches hundreds of Geiger names in the same tier and his own pages
 * would never reach the thirty rows; ranked own-first without a ceiling, his
 * pages would do the same to Geiger. A Product Page is searched by its title,
 * brand, slug and its real item number, so typing a Geiger SKU also shows the
 * page he built for that item.
 */
export function rankStripOptions(
  own: readonly StripOption[],
  geiger: readonly StripOption[],
  query: string,
): RankedStripOptions {
  const ownRanked = rankMatches(
    own,
    query,
    (o) => ({ primary: o.itemNumber || o.slug || o.title, labels: [o.title, o.brand ?? '', o.slug ?? ''] }),
    STRIP_OWN_RESULT_LIMIT,
  );
  const geigerRanked = rankMatches(
    geiger,
    query,
    (o) => ({ primary: o.suggestionSku, labels: [o.title, o.brand ?? ''] }),
    STRIP_RESULT_LIMIT - ownRanked.items.length,
  );
  return {
    own: ownRanked.items,
    ownTotal: ownRanked.total,
    geiger: geigerRanked.items,
    geigerTotal: geigerRanked.total,
  };
}

/**
 * A new array-item key in the shape the Studio itself writes (twelve hex
 * characters), so an entry added here is indistinguishable from one added
 * with "Add item".
 */
export function newEntryKey(): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The entry to store for a picked option, or null when it must not be stored
 * (a draft-only document, or an id the write helper refuses). Built by the
 * shared write helper and by nothing else.
 */
export function entryForOption(option: StripOption, key: string = newEntryKey()): StripWriteEntry | null {
  if (option.unpublished) return null;
  return stripEntryForSuggestion({ sku: option.suggestionSku }, key);
}

/** The small label that tells the two kinds apart on every row. */
export function kindLabel(kind: StripOptionKind): string {
  if (kind === 'productPage') return 'Your Product Page';
  if (kind === 'customProduct') return 'Your Custom Product';
  return 'Geiger';
}

/** The second line of a row: what identifies the product beyond its name. */
export function optionDetail(option: StripOption): string {
  const parts: string[] = [];
  if (option.kind === 'geiger') {
    parts.push(`SKU ${option.suggestionSku}`);
  } else {
    if (option.itemNumber) parts.push(`Item ${option.itemNumber}`);
    if (option.kind === 'productPage' && option.slug) parts.push(`/products/${option.slug}`);
  }
  if (option.brand) parts.push(option.brand);
  return parts.join(' · ');
}

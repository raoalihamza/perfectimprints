/**
 * What a product-strip row says in the Studio list (UX-301), with no React in it.
 *
 * Before this a Geiger entry showed its SKU twice ("501003" over "SKU: 501003")
 * because the row is drawn from the STORED fields and a Geiger entry stores
 * only its SKU. After four quick adds with the UX-300 picker that was four
 * bare numbers. The row now shows the product's name, looked up in the same
 * build-time list the picker searches.
 *
 * DISPLAY ONLY. Nothing here, and nothing in the preview component, can write
 * to a document. In particular the name is never put in the entry's `title`
 * field: that field is the manual fallback card's title, and filling it would
 * change what is stored (and what the site renders when a SKU stops resolving).
 *
 * Pure: no fetch, no `sanity` import.
 */

/** The prefix of the subtitle the schema's `prepare` writes for an entry with a SKU. */
export const SKU_SUBTITLE_PREFIX = 'SKU: ';

/** The subtitle `prepare` gives an entry that carries a SKU (unchanged from before UX-301). */
export function skuSubtitle(sku: string): string {
  return `${SKU_SUBTITLE_PREFIX}${sku}`;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * The SKU of the entry a preview is drawn for. `prepare` hands it over as an
 * extra `sku` value; should a Studio version ever stop passing extra values
 * through, it is read back out of the subtitle `prepare` wrote, so the row
 * degrades to exactly what it showed before rather than breaking.
 */
export function skuFromPreview(preview: { sku?: unknown; subtitle?: unknown }): string {
  const direct = text(preview.sku);
  if (direct) return direct;
  const subtitle = typeof preview.subtitle === 'string' ? preview.subtitle : '';
  return subtitle.startsWith(SKU_SUBTITLE_PREFIX) ? subtitle.slice(SKU_SUBTITLE_PREFIX.length).trim() : '';
}

export interface StripRowLabel {
  title: string;
  subtitle: string;
}

/**
 * The label for a row whose SKU was found in the catalog list: the product's
 * name over its SKU and brand, the same second line the picker shows. Null
 * when there is nothing better than what the row already says (no SKU, the
 * list not loaded, or a SKU the list does not hold), and the caller then
 * renders the row exactly as before.
 */
export function stripRowLabel(
  sku: string,
  product: { name?: string | null; brand?: string | null } | null,
): StripRowLabel | null {
  const cleanSku = text(sku);
  const name = text(product?.name);
  if (!cleanSku || !name) return null;
  const brand = text(product?.brand);
  return {
    title: name,
    subtitle: brand ? `SKU ${cleanSku} · ${brand}` : `SKU ${cleanSku}`,
  };
}

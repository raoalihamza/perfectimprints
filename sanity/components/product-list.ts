/**
 * One load of the build-time Geiger product list for the product-strip inputs
 * (UX-300 picker, UX-301 list rows).
 *
 * `product-list.json` (SKU + name + brand for the whole catalog, about 580 KB)
 * is the file the Category Override picker searches. Two things in a product
 * strip need it: the search box above the list, and every row of the list
 * below it, which shows the product's NAME instead of its bare SKU. A block
 * with twenty rows must not fetch the file twenty times, so the load is
 * remembered here for the life of the Studio tab and shared by all of them.
 *
 * A FAILED load is not remembered: the next row or the next search tries
 * again, so one bad request cannot leave the rows as numbers until a reload.
 *
 * Studio-only and dependency-free apart from the shared JSON loader.
 */
import { normalizeSku } from '../../lib/products/hidden-skus';
import { loadStudioJson } from './load-json';

export interface ProductListEntry {
  sku: string;
  name: string;
  brand: string | null;
}

interface ProductListFile {
  products: ProductListEntry[];
}

export interface ProductList {
  products: ProductListEntry[];
  /** Keyed by the site's own SKU comparison: trimmed, case-insensitive, inner spaces kept. */
  bySku: ReadonlyMap<string, ProductListEntry>;
}

let pending: Promise<ProductList | null> | null = null;
let loaded: ProductList | null = null;

/** The list if it has already been loaded in this tab, else null. Never fetches. */
export function peekProductList(): ProductList | null {
  return loaded;
}

/** The list, fetched at most once however many callers ask. Null when it could not be loaded. */
export function loadProductList(): Promise<ProductList | null> {
  if (loaded) return Promise.resolve(loaded);
  if (pending) return pending;
  pending = (async () => {
    const file = await loadStudioJson<ProductListFile>('product-list.json');
    if (!file || !Array.isArray(file.products)) {
      pending = null;
      return null;
    }
    const bySku = new Map<string, ProductListEntry>();
    for (const product of file.products) {
      const key = normalizeSku(product?.sku);
      if (key && !bySku.has(key)) bySku.set(key, product);
    }
    loaded = { products: file.products, bySku };
    return loaded;
  })();
  return pending;
}

/** The catalog entry for a SKU, or null. */
export function findInProductList(list: ProductList | null, sku: string | null | undefined): ProductListEntry | null {
  if (!list) return null;
  const key = normalizeSku(sku);
  return key ? (list.bySku.get(key) ?? null) : null;
}

/** Tests only: forget the remembered list. */
export function resetProductListCache(): void {
  pending = null;
  loaded = null;
}

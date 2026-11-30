/**
 * The LARGER image a product card may ask for when a strip lays it out wider
 * than the card's default image was sized for (UX-310, 2026-11-29).
 *
 * THE DEFAULT IS NOT THIS MODULE'S BUSINESS AND MUST NOT BECOME IT. Every
 * card on the site (22,180 category pages, the home rails, the aggregators,
 * brand pages, search, the product-page carousel) renders `product.imageUrl`
 * verbatim: 275px for a Geiger product, 400px for one of Patrick's own. This
 * module only answers "what is the bigger copy of that same picture?", and
 * only the strip grid asks. A card that is not told about a larger image
 * renders exactly what it rendered before UX-310
 * (components/category/ProductCard.test.tsx pins that markup).
 *
 * GEIGER, measured 2026-11-29 on seven products (read only): the image host
 * returns the size asked for up to the size of its MASTER file and never
 * upscales, and the masters differ per product: 555x555 on four of the seven,
 * 1000x1000 on two, 1200x1200 on one. A 600 request for a 555 master returns
 * the 555 bytes. So 550 is the largest size that is a real, distinct picture
 * for every product measured, and it is what a larger card asks for: 7.9 KB
 * at 275 against 21.3 KB at 550 on the first product, 3.7 to 28 KB against
 * 9 to 34 KB across the seven. The widest image box any strip lays out is
 * about 510 CSS px (a lone card in the blog column on a 1536px screen), so
 * 550 covers it.
 *
 * SANITY (Patrick's own product pages and custom products): the uploads are
 * 1,500px or so and the CDN resizes to any width, so a larger card asks for
 * 800, which also keeps a lone card sharp on a 2x screen. The two IMG-110
 * guards are repeated here because they were measured, not assumed: the URL
 * must carry `fit=max` (without it the CDN fabricates an upscale), and the
 * width asked for is clamped to the asset's own width, which Sanity writes
 * into the file name. `auto=format` is left exactly as the card URL has it.
 *
 * Any other host, any URL this module cannot read, and any URL that is
 * already as large as the larger size, returns null: the card then keeps its
 * default image at every width, which is always safe.
 *
 * Pure: `geigerImageVariant` is the one Geiger size rewrite on the site
 * (lib/blog/header-image.ts, itself import-free) and is reused, not copied.
 */

import { GEIGER_IMAGE_HOST, geigerImageVariant } from '../blog/header-image';

/** The square size a larger card asks Geiger for. See the module comment. */
export const LARGE_CARD_GEIGER_PX = 550;

/** The width a larger card asks the Sanity CDN for (clamped to the asset). */
export const LARGE_CARD_SANITY_PX = 800;

const SANITY_IMAGE_HOST = 'cdn.sanity.io';

function parse(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function largerGeigerImage(url: string): string | null {
  const current = Number(url.match(/[?&]w=(\d+)/i)?.[1]);
  // No width to raise means the URL already resolves to the master file.
  if (!Number.isFinite(current) || current >= LARGE_CARD_GEIGER_PX) return null;
  const larger = geigerImageVariant(url, LARGE_CARD_GEIGER_PX);
  return larger === url ? null : larger;
}

function largerSanityImage(url: string, pathname: string): string | null {
  // Guard 1 (IMG-110): without fit=max the CDN will fabricate an upscale.
  if (!/[?&]fit=max(?:&|$)/i.test(url)) return null;
  const current = Number(url.match(/[?&]w=(\d+)/)?.[1]);
  if (!Number.isFinite(current)) return null;
  // Guard 2 (IMG-110): never name more pixels than the stored asset has.
  const stored = Number(pathname.match(/-(\d+)x\d+\.\w+$/)?.[1]);
  const intrinsic = Number.isFinite(stored) && stored > 0 ? stored : LARGE_CARD_SANITY_PX;
  const target = Math.min(LARGE_CARD_SANITY_PX, intrinsic);
  if (target <= current) return null;
  return url.replace(/([?&]w=)\d+/, `$1${target}`);
}

/**
 * The larger copy of a card image, or null when there is none worth asking
 * for. Never returns the URL it was given.
 */
export function largerCardImage(url: string | null | undefined): string | null {
  if (!url) return null;
  const parsed = parse(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (host === GEIGER_IMAGE_HOST) return largerGeigerImage(url);
  if (host === SANITY_IMAGE_HOST) return largerSanityImage(url, parsed.pathname);
  return null;
}

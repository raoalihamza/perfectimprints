import Link from 'next/link';
import { affiliateUrl } from '@/lib/affiliate-url';
import { cn } from '@/lib/utils';
import type { GeigerProduct } from '@/lib/product-types';
import type { StripCardAccent } from '@/lib/products/strip-layout';
import { ProductImage } from './ProductImage';

interface ProductCardProps {
  product: GeigerProduct;
  priority?: boolean;
  /**
   * UX-310 strip options. A product strip (StripCardGrid) lays its cards out
   * by how many there are, and a card that is laid out larger must look
   * larger. These three are how it says so, and NOTHING ELSE PASSES THEM: the
   * category grids, the home rails, the aggregators, brand pages, search and
   * the product-page carousel give the card a product and nothing more, and
   * for them the markup below is byte for byte what it was before UX-310
   * (ProductCard.test.tsx holds that markup; do not change a default here).
   */
  /** Placement classes for the card's own root element. */
  className?: string;
  /** Extra text classes so a larger card's title and price scale with it. */
  accent?: StripCardAccent;
  /** A larger copy of the image and the media query at which to use it. */
  largeImage?: { src: string; media: string } | null;
}

const CARD_CLASS =
  'group flex flex-col overflow-hidden rounded border border-border bg-brand-white transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2';
const BODY_CLASS = 'flex flex-1 flex-col gap-2 p-4';
const TITLE_CLASS =
  'line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug text-text-primary group-hover:text-brand-red';
const META_CLASS = 'text-xs text-text-muted';
const PRICE_CLASS = 'text-base font-semibold text-brand-ink';

/** The default class, or the default plus a strip's extra classes. Never reorders the default. */
function withExtra(base: string, extra: string | undefined): string {
  return extra ? `${base} ${extra}` : base;
}

const IMAGE_W = 275;
const IMAGE_H = 275;

function formatPrice(value: number): string {
  return `$${value.toFixed(2)}`;
}

function priceLabel(low: number | null, high: number | null): string | null {
  if (low == null && high == null) return null;
  if (low != null && high != null && low !== high) {
    return `${formatPrice(low)} - ${formatPrice(high)}`;
  }
  const single = (low ?? high) as number;
  return formatPrice(single);
}

function pickRibbon(product: GeigerProduct): { label: string; className: string } | null {
  const tags = new Set((product.badges ?? []).map((b) => b.tag?.toLowerCase()));
  if (tags.has('closeout')) {
    return { label: 'CLOSEOUT', className: 'bg-brand-ink text-white' };
  }
  if (product.is_on_sale || tags.has('sale')) {
    return { label: 'SALE', className: 'bg-brand-red text-white' };
  }
  if (product.is_new_item || tags.has('new')) {
    return { label: 'NEW', className: 'bg-brand-green text-white' };
  }
  return null;
}

export function ProductCard({
  product,
  priority = false,
  className,
  accent,
  largeImage,
}: ProductCardProps) {
  // Products with an internal detail page (Sanity productPage docs, P2-CP-001)
  // link to /products/<slug> in the SAME tab with no sponsored rel. Everything
  // else (scraped Geiger + customProduct) keeps the affiliate behavior exactly
  // as before: new tab, noopener noreferrer sponsored.
  const detailHref = product.detailUrl || null;
  const href = detailHref ?? affiliateUrl(product.geiger_url);
  // IMG-100: no entity decoding happens here any more. `imageUrl` arrives
  // already decoded from the data loader, which is where HTML entity decoding
  // belongs (CLAUDE.md section 17). The local patch this card used to carry
  // masked four loaders that never decoded the field, so the bug stayed
  // invisible until a NON-card consumer (the SNIP-120 ItemList image) read the
  // same field and got the raw entity. Do not reintroduce it: fix the loader.
  const imageSrc = product.imageUrl;
  const price = priceLabel(product.low_price, product.high_price);
  const ribbon = pickRibbon(product);
  // Show the Geiger SKU ("Item #") like geiger.com. Hide synthesized SKUs for
  // custom (non-Geiger) products — those are internal ids, not catalog numbers.
  const itemNumber =
    product.sku && !product.sku.startsWith('custom-') ? product.sku : null;

  const cardClassName = withExtra(CARD_CLASS, className);
  // ProductImage is a client component, so every prop it is given is written
  // into the page's flight payload, an undefined one included. The two UX-310
  // props are therefore ADDED only when a strip asked for a larger image, never
  // passed as undefined: that is what keeps a category page's payload the same.
  const largeImageProps = largeImage
    ? { largeSrc: largeImage.src, largeMedia: largeImage.media }
    : null;

  const cardInner = (
    <>
      <div className="relative aspect-square overflow-hidden bg-bg-soft">
        {imageSrc ? (
          <ProductImage
            src={imageSrc}
            alt={product.name}
            width={IMAGE_W}
            height={IMAGE_H}
            priority={priority}
            className="h-full w-full object-contain p-3 transition-transform duration-200 group-hover:scale-105"
            {...largeImageProps}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-text-muted">
            No image
          </div>
        )}

        {product.brand && (
          <span className="absolute left-2 top-2 max-w-[60%] truncate rounded bg-white/90 px-2 py-0.5 text-xs font-medium text-brand-ink shadow-sm">
            {product.brand}
          </span>
        )}

        {ribbon && (
          <span
            className={cn(
              'absolute right-2 top-2 rounded px-2 py-0.5 text-[10px] font-semibold tracking-wide shadow-sm',
              ribbon.className,
            )}
          >
            {ribbon.label}
          </span>
        )}
      </div>

      <div className={withExtra(BODY_CLASS, accent?.body)}>
        <h3 className={withExtra(TITLE_CLASS, accent?.title)}>
          {product.name}
        </h3>

        {itemNumber && (
          <p className={withExtra(META_CLASS, accent?.meta)}>Item # {itemNumber}</p>
        )}

        <div className="mt-auto flex items-end justify-between gap-2">
          <div className="flex flex-col">
            {price && (
              <span className={withExtra(PRICE_CLASS, accent?.price)}>{price}</span>
            )}
            {product.min_qty != null && (
              <span className={withExtra(META_CLASS, accent?.meta)}>Min Qty: {product.min_qty}</span>
            )}
          </div>
        </div>
      </div>
    </>
  );

  if (detailHref) {
    return (
      <Link href={detailHref} className={cardClassName}>
        {cardInner}
      </Link>
    );
  }

  return (
    <a href={href} target="_blank" rel="noopener noreferrer sponsored" className={cardClassName}>
      {cardInner}
    </a>
  );
}

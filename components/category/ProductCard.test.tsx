import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { GeigerProduct } from '@/lib/product-types';
import { ProductCard } from './ProductCard';

/**
 * UX-310: the card is shared with all 22,180 category pages, the home rails,
 * the aggregators, brand pages, search and the product page carousel. The
 * strip grid may ask a card for a larger image and larger text, but only as
 * options a strip passes. A card given nothing but a product must render
 * exactly what it rendered before UX-310.
 *
 * The expected markup below was written by running THIS test against the
 * pre-UX-310 component (commit 32ac62f0), so it is that component's output,
 * not a description of it. If one of these fails, the card's default changed
 * for every category page: do not update the snapshot, find out why.
 */

const geiger: GeigerProduct = {
  sku: '501148',
  name: 'Bic® Round Stic® Pen',
  brand: 'BIC',
  low_price: 0.34,
  high_price: 0.62,
  msrp: 0.62,
  min_qty: 300,
  imageUrl: 'https://imgsirv.geiger.com/master/101148/web/101148_1.jpg?format=webp&thumbnail=275&w=275&h=275',
  description: '',
  category_paths: [],
  badges: [{ tag: 'sale', value: 'Sale' }],
  is_new_item: false,
  is_on_sale: true,
  product_type_unigram: 'pen',
  geiger_url: 'https://www.geiger.com/p/bic-round-stic-pen-501148?pid=1',
} as unknown as GeigerProduct;

const ownPage: GeigerProduct = {
  ...geiger,
  sku: 'custom-productPage-abc',
  name: 'Custom Printed Santa Hats',
  brand: '',
  badges: [],
  is_on_sale: false,
  low_price: 2.1,
  high_price: 2.1,
  min_qty: 50,
  imageUrl:
    'https://cdn.sanity.io/images/ii96lcy9/production/70d92123a574f68d93e1d96bc24c7ca9ae6f3fa5-1500x1500.jpg?w=400&fit=max&auto=format',
  geiger_url: '',
  detailUrl: '/products/custom-printed-santa-hats',
} as unknown as GeigerProduct;

const bare: GeigerProduct = {
  ...geiger,
  sku: '502203 90A',
  name: 'Rectangular Soft Key Tag',
  brand: '',
  badges: [],
  is_on_sale: false,
  is_new_item: true,
  low_price: null,
  high_price: null,
  min_qty: null,
  imageUrl: '',
} as unknown as GeigerProduct;

describe('ProductCard with the strip options (only StripCardGrid passes them)', () => {
  const accent = { body: 'md:p-5', title: 'md:text-lg md:leading-snug', price: 'md:text-xl', meta: 'md:text-sm' };
  const large = { src: geiger.imageUrl.replace(/275/g, '550'), media: '(min-width: 768px)' };

  it('appends to the default classes, never replaces or reorders them', () => {
    const plain = renderToStaticMarkup(<ProductCard product={geiger} />);
    const styled = renderToStaticMarkup(<ProductCard product={geiger} className="col-span-2" accent={accent} />);
    const classes = (html: string) => [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
    const before = classes(plain);
    const after = classes(styled);
    expect(after).toHaveLength(before.length);
    for (let i = 0; i < before.length; i++) expect(after[i].startsWith(before[i])).toBe(true);
    expect(after.filter((c, i) => c !== before[i])).toHaveLength(6);
    expect(styled).toContain('focus-visible:ring-offset-2 col-span-2"');
    expect(styled).toContain('group-hover:text-brand-red md:text-lg md:leading-snug"');
    expect(styled).toContain('text-base font-semibold text-brand-ink md:text-xl"');
  });

  it('the larger image is a source beside the default img, which is itself unchanged', () => {
    const plain = renderToStaticMarkup(<ProductCard product={geiger} />);
    const withLarge = renderToStaticMarkup(<ProductCard product={geiger} largeImage={large} />);
    const img = /<img [^>]*\/>/.exec(plain)?.[0];
    expect(img).toBeTruthy();
    expect(withLarge).toContain(
      `<picture class="contents"><source media="(min-width: 768px)" srcSet="${large.src.replace(/&/g, '&amp;')}"/>${img}</picture>`,
    );
    // Taking the picture wrapper away gives back the default card exactly.
    expect(withLarge.replace(/<picture class="contents"><source [^>]*\/>/, '').replace('</picture>', '')).toBe(plain);
  });

  it('a null larger image is the default card', () => {
    expect(renderToStaticMarkup(<ProductCard product={geiger} largeImage={null} />)).toBe(
      renderToStaticMarkup(<ProductCard product={geiger} />),
    );
  });

  it('gives the client image component no extra prop unless a larger image was asked for', () => {
    // ProductImage is a client component: a prop passed as undefined would
    // still be written into every category page's flight payload.
    const src = readFileSync(join(__dirname, 'ProductCard.tsx'), 'utf8');
    expect(src).toContain('{...largeImageProps}');
    expect(src).not.toMatch(/largeSrc=\{/);
    expect(src).not.toMatch(/largeMedia=\{/);
  });
});

describe('ProductCard default output (the category-page card)', () => {
  it('a catalogue product renders exactly the pre-UX-310 markup', () => {
    expect(renderToStaticMarkup(<ProductCard product={geiger} />)).toMatchInlineSnapshot(`"<a href="https://patrickblack.geiger.com/p/bic-round-stic-pen-501148?pid=1" target="_blank" rel="noopener noreferrer sponsored" class="group flex flex-col overflow-hidden rounded border border-border bg-brand-white transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2"><div class="relative aspect-square overflow-hidden bg-bg-soft"><img src="https://imgsirv.geiger.com/master/101148/web/101148_1.jpg?format=webp&amp;thumbnail=275&amp;w=275&amp;h=275" alt="Bic® Round Stic® Pen" width="275" height="275" sizes="(max-width: 640px) 92vw, (max-width: 768px) 46vw, (max-width: 1024px) 30vw, 275px" loading="lazy" fetchPriority="auto" decoding="async" class="h-full w-full object-contain p-3 transition-transform duration-200 group-hover:scale-105"/><span class="absolute left-2 top-2 max-w-[60%] truncate rounded bg-white/90 px-2 py-0.5 text-xs font-medium text-brand-ink shadow-sm">BIC</span><span class="absolute right-2 top-2 rounded px-2 py-0.5 text-[10px] font-semibold tracking-wide shadow-sm bg-brand-red text-white">SALE</span></div><div class="flex flex-1 flex-col gap-2 p-4"><h3 class="line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug text-text-primary group-hover:text-brand-red">Bic® Round Stic® Pen</h3><p class="text-xs text-text-muted">Item # 501148</p><div class="mt-auto flex items-end justify-between gap-2"><div class="flex flex-col"><span class="text-base font-semibold text-brand-ink">$0.34 - $0.62</span><span class="text-xs text-text-muted">Min Qty: 300</span></div></div></div></a>"`);
  });

  it('a priority card renders exactly the pre-UX-310 markup', () => {
    expect(renderToStaticMarkup(<ProductCard product={geiger} priority />)).toMatchInlineSnapshot(`"<link rel="preload" as="image" href="https://imgsirv.geiger.com/master/101148/web/101148_1.jpg?format=webp&amp;thumbnail=275&amp;w=275&amp;h=275" imageSizes="(max-width: 640px) 92vw, (max-width: 768px) 46vw, (max-width: 1024px) 30vw, 275px" fetchPriority="high"/><a href="https://patrickblack.geiger.com/p/bic-round-stic-pen-501148?pid=1" target="_blank" rel="noopener noreferrer sponsored" class="group flex flex-col overflow-hidden rounded border border-border bg-brand-white transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2"><div class="relative aspect-square overflow-hidden bg-bg-soft"><img src="https://imgsirv.geiger.com/master/101148/web/101148_1.jpg?format=webp&amp;thumbnail=275&amp;w=275&amp;h=275" alt="Bic® Round Stic® Pen" width="275" height="275" sizes="(max-width: 640px) 92vw, (max-width: 768px) 46vw, (max-width: 1024px) 30vw, 275px" loading="eager" fetchPriority="high" decoding="async" class="h-full w-full object-contain p-3 transition-transform duration-200 group-hover:scale-105"/><span class="absolute left-2 top-2 max-w-[60%] truncate rounded bg-white/90 px-2 py-0.5 text-xs font-medium text-brand-ink shadow-sm">BIC</span><span class="absolute right-2 top-2 rounded px-2 py-0.5 text-[10px] font-semibold tracking-wide shadow-sm bg-brand-red text-white">SALE</span></div><div class="flex flex-1 flex-col gap-2 p-4"><h3 class="line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug text-text-primary group-hover:text-brand-red">Bic® Round Stic® Pen</h3><p class="text-xs text-text-muted">Item # 501148</p><div class="mt-auto flex items-end justify-between gap-2"><div class="flex flex-col"><span class="text-base font-semibold text-brand-ink">$0.34 - $0.62</span><span class="text-xs text-text-muted">Min Qty: 300</span></div></div></div></a>"`);
  });

  it('one of Patrick\'s own product pages renders exactly the pre-UX-310 markup', () => {
    expect(renderToStaticMarkup(<ProductCard product={ownPage} />)).toMatchInlineSnapshot(`"<a class="group flex flex-col overflow-hidden rounded border border-border bg-brand-white transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2" href="/products/custom-printed-santa-hats"><div class="relative aspect-square overflow-hidden bg-bg-soft"><img src="https://cdn.sanity.io/images/ii96lcy9/production/70d92123a574f68d93e1d96bc24c7ca9ae6f3fa5-1500x1500.jpg?w=400&amp;fit=max&amp;auto=format" alt="Custom Printed Santa Hats" width="275" height="275" sizes="(max-width: 640px) 92vw, (max-width: 768px) 46vw, (max-width: 1024px) 30vw, 275px" loading="lazy" fetchPriority="auto" decoding="async" class="h-full w-full object-contain p-3 transition-transform duration-200 group-hover:scale-105"/></div><div class="flex flex-1 flex-col gap-2 p-4"><h3 class="line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug text-text-primary group-hover:text-brand-red">Custom Printed Santa Hats</h3><div class="mt-auto flex items-end justify-between gap-2"><div class="flex flex-col"><span class="text-base font-semibold text-brand-ink">$2.10</span><span class="text-xs text-text-muted">Min Qty: 50</span></div></div></div></a>"`);
  });

  it('a product with no image, price or minimum renders exactly the pre-UX-310 markup', () => {
    expect(renderToStaticMarkup(<ProductCard product={bare} />)).toMatchInlineSnapshot(`"<a href="https://patrickblack.geiger.com/p/bic-round-stic-pen-501148?pid=1" target="_blank" rel="noopener noreferrer sponsored" class="group flex flex-col overflow-hidden rounded border border-border bg-brand-white transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2"><div class="relative aspect-square overflow-hidden bg-bg-soft"><div class="flex h-full w-full items-center justify-center text-xs text-text-muted">No image</div><span class="absolute right-2 top-2 rounded px-2 py-0.5 text-[10px] font-semibold tracking-wide shadow-sm bg-brand-green text-white">NEW</span></div><div class="flex flex-1 flex-col gap-2 p-4"><h3 class="line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug text-text-primary group-hover:text-brand-red">Rectangular Soft Key Tag</h3><p class="text-xs text-text-muted">Item # 502203 90A</p><div class="mt-auto flex items-end justify-between gap-2"><div class="flex flex-col"></div></div></div></a>"`);
  });
});

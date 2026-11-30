/**
 * UX-310: the strip grid sized to what is in it. The layout rules themselves
 * are tested in lib/products/strip-layout.test.ts; this file renders the real
 * component and checks what reaches the page: the count is the cards
 * rendered, a larger card carries its larger image as an OPTION beside the
 * default request, and a strip of four on a desktop still requests exactly
 * what it requested before.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { GeigerProduct } from '@/lib/product-types';
import type { StripCard } from '@/lib/products/strip-cards';

// ManualStripCard builds its image URL with the Sanity URL builder, which
// needs the project configuration; a stand-in with the same call shape.
vi.mock('@/lib/sanity/client', () => {
  const builder = { width: () => builder, height: () => builder, fit: () => builder, url: () => 'https://cdn.sanity.io/images/p/production/manual-600x600.jpg?w=550&h=550&fit=crop&auto=format' };
  return { urlForRenderImage: () => builder };
});

// eslint-disable-next-line import/first
import { StripCardGrid } from './StripCardGrid';

const GEIGER_275 = (n: number) =>
  `https://imgsirv.geiger.com/master/10${n}/web/10${n}_1.jpg?format=webp&thumbnail=275&w=275&h=275`;
const OWN_400 =
  'https://cdn.sanity.io/images/ii96lcy9/production/70d92123a574f68d93e1d96bc24c7ca9ae6f3fa5-1500x1500.jpg?w=400&fit=max&auto=format';

function product(n: number, extra: Partial<GeigerProduct> = {}): GeigerProduct {
  return {
    sku: `50${n}`,
    name: `Product ${n}`,
    brand: '',
    low_price: 1,
    high_price: 2,
    msrp: 2,
    min_qty: 100,
    imageUrl: GEIGER_275(n),
    description: '',
    category_paths: [],
    badges: [],
    is_new_item: false,
    is_on_sale: false,
    product_type_unigram: '',
    geiger_url: `https://www.geiger.com/p/product-${n}`,
    ...extra,
  } as unknown as GeigerProduct;
}

const cards = (count: number): StripCard[] =>
  Array.from({ length: count }, (_, i) => ({ kind: 'product', key: `k${i}`, product: product(i + 1) }));

const render = (list: StripCard[]) => renderToStaticMarkup(<StripCardGrid cards={list} />);
const renderInBlog = (list: StripCard[]) => renderToStaticMarkup(<StripCardGrid cards={list} column="blog" />);
const count = (html: string, needle: string) => html.split(needle).length - 1;
const amp = (url: string) => url.replace(/&/g, '&amp;');

describe('StripCardGrid', () => {
  it('renders nothing for no cards', () => {
    expect(render([])).toBe('');
  });

  it('lays out by the cards it is given: three cards are the three-card layout, whatever was stored', () => {
    // The resolver has already dropped a hidden or deleted entry by the time
    // the grid sees the list, so a strip stored with four entries of which one
    // is gone arrives here as three and is laid out as three.
    const html = render(cards(3));
    expect(html).toContain('<div class="mt-5 grid grid-cols-4 gap-4 sm:gap-5 md:grid-cols-6">');
    expect(count(html, 'class="group flex flex-col')).toBe(3);
  });

  it('one card is a centred featured card with larger text', () => {
    const html = render(cards(1));
    expect(html).toContain('<div class="mt-5 flex justify-center">');
    expect(html).toContain('w-[70%] max-w-[19rem] md:w-[max(50%,22rem)] md:max-w-full');
    expect(html).toContain('md:text-lg md:leading-snug');
    expect(html).toContain('md:text-xl');
  });

  it('a larger card keeps the default request as its img src and adds the larger copy as a source', () => {
    const html = render(cards(1));
    expect(html).toContain(`<img src="${amp(GEIGER_275(1))}"`);
    expect(html).toContain(
      `<picture class="contents"><source media="(min-width: 768px)" srcSet="${amp(GEIGER_275(1).replace(/275/g, '550'))}"/>`,
    );
  });

  it('one of Patrick\'s own products asks for a larger copy of its own upload', () => {
    const html = render([{ kind: 'product', key: 'own', product: product(1, { imageUrl: OWN_400, sku: 'custom-x', detailUrl: '/products/x' }) }]);
    expect(html).toContain(`<img src="${amp(OWN_400)}"`);
    expect(html).toContain(`srcSet="${amp(OWN_400.replace('w=400', 'w=800'))}"`);
  });

  it('a strip of four requests the default image at every width except the tablet, where it is 2 by 2', () => {
    const html = render(cards(4));
    expect(html).toContain('<div class="mt-5 grid grid-cols-4 gap-4 sm:gap-5 lg:grid-cols-8">');
    for (let n = 1; n <= 4; n++) expect(html).toContain(`<img src="${amp(GEIGER_275(n))}"`);
    expect(count(html, '<source media="(min-width: 768px) and (max-width: 1023.98px)"')).toBe(4);
    expect(html).not.toContain('<source media="(min-width: 768px)" ');
    // No card is moved on a desktop: the old four-column geometry.
    expect(html).not.toContain('col-start');
  });

  it('centres a short last row: five cards put the fourth half a card in from the tablet up', () => {
    const html = render(cards(5));
    expect(html).toContain('<div class="mt-5 grid grid-cols-4 gap-4 sm:gap-5 md:grid-cols-6">');
    expect(count(html, 'col-span-2 md:col-start-2')).toBe(1);
    // The fifth card is alone on its row on a phone and centred there.
    expect(count(html, 'col-span-2 col-start-2 md:col-start-auto')).toBe(1);
  });

  it('a strip of eight is the default card everywhere: no larger image, no larger text', () => {
    // Three per row on a tablet and four on a desktop are both the card at
    // the size it always was, so it requests what every other grid requests.
    const html = render(cards(8));
    expect(html).toContain('<div class="mt-5 grid grid-cols-4 gap-4 sm:gap-5 md:grid-cols-6 lg:grid-cols-8">');
    expect(html).not.toContain('<picture');
    expect(html).not.toContain('<source');
    for (let n = 1; n <= 8; n++) expect(html).toContain(`<img src="${amp(GEIGER_275(n))}"`);
    expect(html).not.toMatch(/(md|lg|xl):text-/);
    // The seventh starts the tablet's centred row of two and is an ordinary card on a desktop.
    expect(count(html, 'col-span-2 md:col-start-2 lg:col-start-auto')).toBe(1);
  });

  it('in the blog column three cards ask for the larger image only from 1,344px', () => {
    // Beside the sidebar the card is 171px wide at 1024 and 256 at 1280,
    // smaller than its default image; on a page it is over 300px from 1024.
    const blog = renderInBlog(cards(3));
    expect(count(blog, '<source media="(min-width: 1344px)"')).toBe(3);
    expect(blog).not.toContain('(min-width: 1024px)');
    const page = render(cards(3));
    expect(count(page, '<source media="(min-width: 1024px)"')).toBe(3);
    // Nothing else differs between the two columns.
    expect(blog.replace(/\(min-width: 1344px\)/g, '(min-width: 1024px)')).toBe(page);
    // A lone card and a strip of four are the same in both.
    expect(renderInBlog(cards(1))).toBe(render(cards(1)));
    expect(renderInBlog(cards(4))).toBe(render(cards(4)));
    expect(renderInBlog(cards(8))).toBe(render(cards(8)));
  });

  it('the blog body, and only the blog body, tells the grid it is in the blog column', () => {
    const read = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8');
    expect(read('blog/BlogBody.tsx')).toContain('<StripCardGrid cards={cards} column="blog" />');
    // A page, a landing page and a video have no sidebar beside the strip.
    for (const file of ['page-sections/ProductStrip.tsx', 'videos/VideoRelatedProducts.tsx']) {
      expect(read(file), file).toContain('<StripCardGrid cards={cards} />');
      expect(read(file), file).not.toContain('column=');
    }
  });

  it('a card whose image has no larger copy is a plain img, with no picture around it', () => {
    const html = render([{ kind: 'product', key: 'k', product: product(1, { imageUrl: 'https://example.com/a.jpg' }) }]);
    expect(html).not.toContain('<picture');
    expect(html).toContain('<img src="https://example.com/a.jpg"');
  });

  it('a manual card takes the same placement and title size as a product card', () => {
    const html = render([
      { kind: 'manual', key: 'm', title: 'Hand made card', image: { asset: { _ref: 'x' } } as never, href: '/contact', isExternal: false },
    ]);
    expect(html).toContain('w-[70%] max-w-[19rem] md:w-[max(50%,22rem)] md:max-w-full');
    expect(html).toContain('md:text-lg md:leading-snug');
    expect(html).toContain('Hand made card');
  });
});

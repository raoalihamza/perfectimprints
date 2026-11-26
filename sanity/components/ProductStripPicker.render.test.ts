/**
 * UX-300: what the picker stores must RENDER.
 *
 * FIX-870's symptom was a strip that stored happily and rendered nothing at
 * all, and it stayed hidden for two months because no test ran an entry from
 * the write side to the render side. So the entries the picker writes (through
 * `entryForOption`, the one writer the component calls; the jsdom test
 * ProductStripPicker.test.tsx proves the component stores exactly these) go
 * through the real pipeline here:
 *
 *   picked option  ->  entryForOption (the picker's writer, the shared helper)
 *                  ->  dereference (the ONE simulated step: what the GROQ
 *                      projection `defined(_ref) => @->{...}` returns under
 *                      the published perspective)
 *                  ->  resolveStripCards (the real resolver)
 *                      with stripRefToGeigerProduct (the real normalizer)
 *                  ->  cards
 *
 * Node environment on purpose: the reference normalizer lives in a
 * `server-only` module, which a jsdom test file cannot load.
 */
import { describe, expect, it, vi } from 'vitest';

import type { GeigerProduct } from '../../lib/product-types';
import { resolveStripCards } from '../../lib/products/strip-cards';
import type { StripProductEntry, StripProductRefEntry } from '../../lib/sanity/strip-product-entries';
import {
  entryForOption,
  geigerOptions,
  ownOptionsFromDocs,
  type StripOption,
} from './strip-picker-model';

// `server-only` is a build-time poison pill with no runtime behaviour to test.
vi.mock('server-only', () => ({}));
// eslint-disable-next-line import/first
import { stripRefToGeigerProduct } from '../../lib/sanity/queries/strip-entries';

const PAGE_ID = 'd7509e38-f9d9-45b9-bebc-3ea111cc366d';
const CUSTOM_ID = 'foam-fingers';

function product(sku: string, name: string): GeigerProduct {
  return {
    sku,
    name,
    brand: null,
    low_price: 1.5,
    high_price: 2.5,
    msrp: 2.5,
    min_qty: 100,
    imageUrl: `https://imgsirv.geiger.com/${sku}.jpg?format=webp&thumbnail=275&w=275&h=275`,
    description: null,
    category_paths: [],
    badges: [],
    is_new_item: false,
    is_on_sale: false,
    product_type_unigram: null,
    geiger_url: `https://www.geiger.com/p/item-${sku}`,
  } as GeigerProduct;
}

const catalog = new Map<string, GeigerProduct>(
  [product('519160', 'Pepper Spray Keychain'), product('506872', 'Pepper Grinder Pen')].map((p) => [p.sku, p]),
);

/** The published documents a reference can point at, as the projection returns them. */
const published = new Map<string, StripProductRefEntry>([
  [
    PAGE_ID,
    {
      _type: 'productPage',
      _id: PAGE_ID,
      title: 'Custom Pepper Spray with Key Ring - 0.5 oz',
      slug: 'ps751-emt',
      pricingTiers: [{ minQty: 50, price: 6.06 }],
    } as StripProductRefEntry,
  ],
  [
    CUSTOM_ID,
    {
      _type: 'customProduct',
      _id: CUSTOM_ID,
      title: '12" #1 Foam Fingers',
      externalUrl: 'https://example-vendor.test/foam-fingers',
    },
  ],
]);

type Stored = Record<string, unknown>;

function dereference(stored: readonly Stored[]): (StripProductEntry | null)[] {
  return stored.map((entry) => {
    if (typeof entry._ref !== 'string') return entry as StripProductEntry;
    return published.get(entry._ref) ?? null;
  });
}

const render = (stored: readonly Stored[]) =>
  resolveStripCards(dereference(stored), { skuProducts: catalog, resolveRef: stripRefToGeigerProduct });

const geiger = geigerOptions([
  { sku: '519160', name: 'Pepper Spray Keychain', brand: null },
  { sku: '506872', name: 'Pepper Grinder Pen', brand: 'Souvenir' },
]);
const own = ownOptionsFromDocs([
  { _id: PAGE_ID, _type: 'productPage', title: 'Custom Pepper Spray with Key Ring - 0.5 oz', slug: 'ps751-emt', sku: 'PS751' },
  { _id: CUSTOM_ID, _type: 'customProduct', title: '12" #1 Foam Fingers' },
]);
const page = own.find((o) => o.kind === 'productPage') as StripOption;
const custom = own.find((o) => o.kind === 'customProduct') as StripOption;

const pick = (...options: StripOption[]) => options.map((o) => entryForOption(o) as unknown as Stored);
const cardProduct = (card: ReturnType<typeof render>[number]): GeigerProduct => {
  if (card.kind !== 'product') throw new Error('expected a product card');
  return card.product;
};

describe('a block built with the picker renders (UX-300)', () => {
  it('a Geiger product and a Product Page in the same block both render, in the order picked', () => {
    const stored = pick(geiger[0], page, geiger[1]);
    // The stored shape, key aside: what the old input stored.
    expect(stored.map(({ _key, ...rest }) => rest)).toEqual([
      { _type: 'blogProduct', sku: '519160' },
      { _type: 'relatedProductRef', _ref: PAGE_ID },
      { _type: 'blogProduct', sku: '506872' },
    ]);

    const cards = render(stored);
    expect(cards).toHaveLength(3);
    // The Geiger card: the live catalog product, linking out through the affiliate URL.
    expect(cardProduct(cards[0]).sku).toBe('519160');
    expect(cardProduct(cards[0]).geiger_url).toBe('https://www.geiger.com/p/item-519160');
    expect(cardProduct(cards[0]).detailUrl).toBeUndefined();
    // His own page: an internal card to /products/<slug>.
    expect(cardProduct(cards[1]).name).toBe('Custom Pepper Spray with Key Ring - 0.5 oz');
    expect(cardProduct(cards[1]).detailUrl).toBe('/products/ps751-emt');
    expect(cardProduct(cards[2]).sku).toBe('506872');
  });

  it('a Custom Product picked here renders as its own external card', () => {
    const cards = render(pick(custom));
    expect(cards).toHaveLength(1);
    expect(cardProduct(cards[0]).name).toBe('12" #1 Foam Fingers');
  });

  it('for contrast, the FIX-870 shape for the same page renders NOTHING, which is why it is never written', () => {
    expect(render([{ _key: 'x', _type: 'blogProduct', sku: `custom-${PAGE_ID}` }])).toEqual([]);
    expect(JSON.stringify(pick(page, custom))).not.toContain('"sku"');
  });

  it('picker entries render beside entries that were already in the block, which are untouched', () => {
    const existing: Stored[] = [
      { _key: 'e42b4ac10719', _type: 'blogProduct', sku: '519160' },
      { _key: 'aaaaaaaaaaaa', _type: 'blogProduct', title: 'Manual card', url: 'https://example.test/x' },
    ];
    const cards = render([...existing, ...pick(page)]);
    expect(cards.map((c) => c.kind)).toEqual(['product', 'manual', 'product']);
    expect(cardProduct(cards[2]).detailUrl).toBe('/products/ps751-emt');
  });
});

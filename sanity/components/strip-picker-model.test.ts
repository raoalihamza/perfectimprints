/**
 * UX-300: the rules behind the product-strip picker, tested without a Studio.
 *
 * The two things that matter most are at the top: what a pick STORES (the
 * shape the old input stored, a Product Page as a reference and never as a
 * `custom-...` SKU, the FIX-870 bug), and that the search finds both kinds.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  OWN_PRODUCTS_QUERY,
  STRIP_OWN_RESULT_LIMIT,
  STRIP_RESULT_LIMIT,
  addedIdentities,
  entryForOption,
  geigerOptions,
  kindLabel,
  newEntryKey,
  optionDetail,
  optionIdentity,
  ownOptionsFromDocs,
  rankStripOptions,
  type OwnProductDoc,
  type StripOption,
} from './strip-picker-model';

const root = resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n/g, '\n');

/**
 * What the Studio's OWN input stored, copied from production on 2026-11-27
 * (the video "custom-promotional-products-test-before-you-buy-in-bulk", both
 * entries added by hand: Add item, choose the type, search, pick). These two
 * objects are the definition of "the stored shape" for this ticket.
 */
const HAND_PICKED_GEIGER = { _key: 'e42b4ac10719', _type: 'blogProduct', sku: '519160' };
const HAND_PICKED_PAGE = {
  _key: '116ef339bcb3',
  _ref: 'd7509e38-f9d9-45b9-bebc-3ea111cc366d',
  _type: 'relatedProductRef',
};

const PAGE_DOC: OwnProductDoc = {
  _id: 'd7509e38-f9d9-45b9-bebc-3ea111cc366d',
  _type: 'productPage',
  title: 'Custom Pepper Spray with Key Ring - 0.5 oz',
  slug: 'ps751-emt',
  sku: 'PS751',
  brand: null,
};
const CUSTOM_DOC: OwnProductDoc = {
  _id: 'custom-product-1',
  _type: 'customProduct',
  title: '12" #1 Foam Fingers',
  brand: 'Spirit',
};

const geiger = geigerOptions([
  { sku: '519160', name: 'Pepper Spray Keychain', brand: null },
  { sku: '506872', name: 'Souvenir Jalan Pen', brand: 'Souvenir' },
  { sku: '501014 90A', name: 'Vinyl Football', brand: null },
]);
const own = ownOptionsFromDocs([PAGE_DOC, CUSTOM_DOC]);
const pageOption = own.find((o) => o.kind === 'productPage') as StripOption;
const customOption = own.find((o) => o.kind === 'customProduct') as StripOption;
const geigerOption = geiger[0];

describe('what a pick stores is exactly what the old input stored', () => {
  it('a Geiger product: the hand-picked entry, key aside', () => {
    const entry = entryForOption(geigerOption, HAND_PICKED_GEIGER._key);
    expect(entry).toEqual(HAND_PICKED_GEIGER);
    expect(Object.keys(entry as object).sort()).toEqual(Object.keys(HAND_PICKED_GEIGER).sort());
  });

  it('one of Patrick\'s Product Pages: the hand-picked REFERENCE, key aside', () => {
    const entry = entryForOption(pageOption, HAND_PICKED_PAGE._key);
    expect(entry).toEqual(HAND_PICKED_PAGE);
    expect(Object.keys(entry as object).sort()).toEqual(Object.keys(HAND_PICKED_PAGE).sort());
  });

  it('a Product Page is NEVER stored as a `custom-...` SKU (the FIX-870 bug)', () => {
    for (const option of own) {
      const entry = entryForOption(option) as unknown as Record<string, unknown>;
      expect(entry).not.toHaveProperty('sku');
      expect(entry._ref).toBe(option.suggestionSku.slice('custom-'.length));
      expect(JSON.stringify(entry)).not.toContain('custom-d7509e38');
    }
  });

  it('a Custom Product is a reference too', () => {
    expect(entryForOption(customOption, 'k')).toEqual({
      _type: 'relatedProductRef',
      _key: 'k',
      _ref: 'custom-product-1',
    });
  });

  it('a draft-only document is never stored (the published page could not show it)', () => {
    const [draft] = ownOptionsFromDocs([{ ...PAGE_DOC, _id: 'drafts.only-a-draft' }]);
    expect(draft.unpublished).toBe(true);
    expect(entryForOption(draft)).toBeNull();
  });

  it('writes the key in the shape the Studio writes: twelve hex characters, new each time', () => {
    const keys = new Set(Array.from({ length: 200 }, () => newEntryKey()));
    expect(keys.size).toBe(200);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{12}$/);
    expect(HAND_PICKED_GEIGER._key).toMatch(/^[0-9a-f]{12}$/);
    expect((entryForOption(geigerOption) as { _key: string })._key).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('the options', () => {
  it('a Geiger option carries its SKU; a blank SKU is dropped', () => {
    expect(geigerOptions([{ sku: ' ', name: 'x', brand: null }])).toEqual([]);
    expect(geigerOption).toMatchObject({ kind: 'geiger', suggestionSku: '519160', itemNumber: '519160' });
  });

  it('a published document wins over its own draft copy, and is addable', () => {
    const options = ownOptionsFromDocs([
      { ...PAGE_DOC, _id: `drafts.${PAGE_DOC._id}`, title: 'Unsaved new title' },
      PAGE_DOC,
    ]);
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({
      unpublished: false,
      title: 'Custom Pepper Spray with Key Ring - 0.5 oz',
      suggestionSku: `custom-${PAGE_DOC._id}`,
    });
  });

  it('ignores any other document type the read might return', () => {
    expect(ownOptionsFromDocs([{ _id: 'x', _type: 'blogPost', title: 'A post' }])).toEqual([]);
  });

  it('the read covers both of Patrick\'s types and skips release versions', () => {
    expect(OWN_PRODUCTS_QUERY).toContain('"productPage", "customProduct"');
    expect(OWN_PRODUCTS_QUERY).toContain('versions.**');
  });

  it('labels tell the kinds apart', () => {
    expect(kindLabel('geiger')).toBe('Geiger');
    expect(kindLabel('productPage')).toBe('Your Product Page');
    expect(kindLabel('customProduct')).toBe('Your Custom Product');
    expect(optionDetail(geiger[1])).toBe('SKU 506872 · Souvenir');
    expect(optionDetail(pageOption)).toBe('Item PS751 · /products/ps751-emt');
    expect(optionDetail(customOption)).toBe('Spirit');
  });
});

describe('the search covers both kinds', () => {
  const q = (query: string) => rankStripOptions(own, geiger, query);

  it('one word finds a Geiger product and Patrick\'s own page together', () => {
    const r = q('pepper spray');
    expect(r.own.map((o) => o.title)).toEqual(['Custom Pepper Spray with Key Ring - 0.5 oz']);
    expect(r.geiger.map((o) => o.suggestionSku)).toEqual(['519160']);
  });

  it('a Geiger SKU with a space is found by its exact number', () => {
    expect(q('501014 90a').geiger.map((o) => o.suggestionSku)).toEqual(['501014 90A']);
  });

  it('a Product Page is found by its own item number and by its slug', () => {
    expect(q('ps751').own).toHaveLength(1);
    expect(q('ps751-emt').own).toHaveLength(1);
  });

  it('a brand finds its products', () => {
    expect(q('souvenir').geiger.map((o) => o.suggestionSku)).toEqual(['506872']);
    expect(q('spirit').own.map((o) => o.kind)).toEqual(['customProduct']);
  });

  it('an empty search lists nothing', () => {
    expect(q('')).toEqual({ own: [], ownTotal: 0, geiger: [], geigerTotal: 0 });
  });

  it('neither kind can crowd the other out of the thirty rows', () => {
    const manyOwn = ownOptionsFromDocs(
      Array.from({ length: 40 }, (_, i) => ({ _id: `page-${i}`, _type: 'productPage', title: `Custom Pens ${i}` })),
    );
    const manyGeiger = geigerOptions(
      Array.from({ length: 400 }, (_, i) => ({ sku: String(600000 + i), name: `Gel Pens ${i}`, brand: null })),
    );
    const r = rankStripOptions(manyOwn, manyGeiger, 'pens');
    expect(r.own).toHaveLength(STRIP_OWN_RESULT_LIMIT);
    expect(r.ownTotal).toBe(40);
    expect(r.geiger).toHaveLength(STRIP_RESULT_LIMIT - STRIP_OWN_RESULT_LIMIT);
    expect(r.geigerTotal).toBe(400);
    // With none of his own matching, Geiger gets every row.
    expect(rankStripOptions([], manyGeiger, 'pens').geiger).toHaveLength(STRIP_RESULT_LIMIT);
  });

  it('ranks with the Category Override picker\'s own function, which this ticket did not change', () => {
    const model = read('sanity/components/strip-picker-model.ts');
    expect(model).toMatch(/import \{ rankMatches \} from '\.\/rank-matches';/);
    expect(model.match(/rankMatches\(/g)).toHaveLength(2);
  });
});

describe('already in this block', () => {
  it('reads a SKU entry and a reference entry, and matches the option for each', () => {
    const stored = addedIdentities([HAND_PICKED_GEIGER, HAND_PICKED_PAGE]);
    expect(stored.has(optionIdentity(geigerOption))).toBe(true);
    expect(stored.has(optionIdentity(pageOption))).toBe(true);
    expect(stored.has(optionIdentity(geiger[1]))).toBe(false);
    expect(stored.has(optionIdentity(customOption))).toBe(false);
  });

  it('compares SKUs the way the site does: trimmed, any case, inner space kept', () => {
    const stored = addedIdentities([{ sku: ' 501014 90a ' }]);
    expect(stored.has(optionIdentity(geiger[2]))).toBe(true);
  });

  it('a manual card, a blank entry and a legacy `custom-...` SKU count as nothing', () => {
    const stored = addedIdentities([
      { title: 'Manual card', url: 'https://example.test' },
      {},
      null,
      { sku: `custom-${PAGE_DOC._id}` },
    ]);
    expect(stored.size).toBe(0);
    // So the page whose legacy entry renders nothing can still be added properly.
    expect(stored.has(optionIdentity(pageOption))).toBe(false);
  });

  it('a missing or malformed value is an empty block', () => {
    expect(addedIdentities(undefined).size).toBe(0);
    expect(addedIdentities('nope').size).toBe(0);
  });
});

describe('the files themselves', () => {
  it('the model has no React, no Sanity and no fetch in it', () => {
    const model = read('sanity/components/strip-picker-model.ts');
    expect(model).not.toMatch(/from 'react'|from 'sanity'|fetch\(/);
  });

  it('no em dash in the new files', () => {
    for (const rel of [
      'sanity/components/strip-picker-model.ts',
      'sanity/components/strip-picker-model.test.ts',
      'sanity/components/ProductStripPicker.tsx',
      'sanity/components/ProductStripPicker.test.tsx',
    ]) {
      expect(read(rel), rel).not.toContain(String.fromCharCode(0x2014));
    }
  });
});

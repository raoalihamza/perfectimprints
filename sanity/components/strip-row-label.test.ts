/**
 * UX-301: what a product-strip row says, and the one shared load behind it.
 *
 * Three things are pinned here: the label rule (a name when the catalog knows
 * the SKU, otherwise nothing better than before), the load (one fetch however
 * many rows ask, a failure never remembered), and that this ticket is DISPLAY
 * ONLY: the entry type stores the same four fields and nothing here can write.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ loadStudioJson: vi.fn() }));
vi.mock('./load-json', () => ({ loadStudioJson: mocks.loadStudioJson }));

// eslint-disable-next-line import/first
import {
  findInProductList,
  loadProductList,
  peekProductList,
  resetProductListCache,
} from './product-list';
// eslint-disable-next-line import/first
import { SKU_SUBTITLE_PREFIX, skuFromPreview, skuSubtitle, stripRowLabel } from './strip-row-label';

const root = resolve(__dirname, '..', '..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8').replace(/\r\n/g, '\n');
const DOT = String.fromCharCode(0xb7);

const file = {
  products: [
    { sku: '519160', name: 'Pepper Spray Keychain', brand: null },
    { sku: '506872', name: 'Souvenir Jalan Pen', brand: 'Souvenir' },
    { sku: '501014 90A', name: 'Vinyl Football', brand: null },
  ],
};

beforeEach(() => {
  mocks.loadStudioJson.mockReset();
  mocks.loadStudioJson.mockResolvedValue(file);
  resetProductListCache();
});

describe('the label', () => {
  it('a SKU the catalog knows shows the product name over its SKU', () => {
    expect(stripRowLabel('519160', file.products[0])).toEqual({
      title: 'Pepper Spray Keychain',
      subtitle: 'SKU 519160',
    });
  });

  it('adds the brand when the product has one, as the picker row does', () => {
    expect(stripRowLabel('506872', file.products[1])).toEqual({
      title: 'Souvenir Jalan Pen',
      subtitle: `SKU 506872 ${DOT} Souvenir`,
    });
  });

  it('has nothing better to say without a SKU, without a product, or without a name', () => {
    expect(stripRowLabel('', file.products[0])).toBeNull();
    expect(stripRowLabel('999999', null)).toBeNull();
    expect(stripRowLabel('519160', { name: '  ', brand: 'x' })).toBeNull();
  });
});

describe('the SKU a row is drawn for', () => {
  it('is the extra value prepare hands over', () => {
    expect(skuFromPreview({ sku: ' 501014 90A ', subtitle: 'anything' })).toBe('501014 90A');
  });

  it('is read back out of the subtitle when no extra value arrives', () => {
    expect(skuFromPreview({ subtitle: skuSubtitle('501014 90A') })).toBe('501014 90A');
    expect(skuSubtitle('519160')).toBe(`${SKU_SUBTITLE_PREFIX}519160`);
  });

  it('is empty for a manual card and for a subtitle that is not text', () => {
    expect(skuFromPreview({ subtitle: 'Manual entry' })).toBe('');
    expect(skuFromPreview({ subtitle: { not: 'a string' } })).toBe('');
    expect(skuFromPreview({})).toBe('');
  });
});

describe('the shared load', () => {
  it('fetches the list once however many rows ask, at once or later', async () => {
    const results = await Promise.all(Array.from({ length: 25 }, () => loadProductList()));
    await loadProductList();
    expect(mocks.loadStudioJson).toHaveBeenCalledTimes(1);
    expect(mocks.loadStudioJson).toHaveBeenCalledWith('product-list.json');
    expect(new Set(results).size).toBe(1);
    expect(results[0]?.products).toHaveLength(3);
  });

  it('nothing is remembered until a load has finished, then it is there without a fetch', async () => {
    expect(peekProductList()).toBeNull();
    await loadProductList();
    expect(peekProductList()?.bySku.size).toBe(3);
    expect(mocks.loadStudioJson).toHaveBeenCalledTimes(1);
  });

  it('a FAILED load is not remembered: the next ask tries again', async () => {
    mocks.loadStudioJson.mockResolvedValueOnce(null);
    expect(await loadProductList()).toBeNull();
    expect(peekProductList()).toBeNull();
    expect((await loadProductList())?.products).toHaveLength(3);
    expect(mocks.loadStudioJson).toHaveBeenCalledTimes(2);
  });

  it('a malformed file counts as a failed load', async () => {
    mocks.loadStudioJson.mockResolvedValueOnce({ nope: true });
    expect(await loadProductList()).toBeNull();
  });

  it('finds a SKU the way the site compares SKUs: trimmed, any case, inner space kept', async () => {
    const list = await loadProductList();
    expect(findInProductList(list, ' 501014 90a ')?.name).toBe('Vinyl Football');
    expect(findInProductList(list, '50101490A')).toBeNull();
    expect(findInProductList(list, '')).toBeNull();
    expect(findInProductList(null, '519160')).toBeNull();
  });
});

describe('display only: what is stored did not change (UX-301)', () => {
  const schema = read('sanity/schemas/objects/blog-products.ts');
  const entryType = schema.slice(schema.indexOf('export const blogProduct = defineType({'), schema.indexOf('export default defineType({'));

  it('the entry type still stores exactly the four fields it stored before', () => {
    const names = [...entryType.matchAll(/defineField\(\{\s*name: '([a-zA-Z]+)'/g)].map((m) => m[1]);
    expect(names).toEqual(['sku', 'title', 'image', 'url']);
  });

  it('the row is drawn by the preview component, and prepare still returns the stored title first', () => {
    expect(entryType).toContain('components: { preview: BlogProductPreview },');
    expect(entryType).toContain("title: title || sku || 'Untitled product',");
    expect(entryType).toContain("subtitle: sku ? skuSubtitle(sku) : 'Manual entry',");
    // No default and no initial value was added to any field: nothing new is written on Add item.
    expect(entryType).not.toContain('initialValue');
  });

  it('nothing in the preview path can write to a document', () => {
    for (const rel of [
      'sanity/components/StripEntryPreview.tsx',
      'sanity/components/strip-row-label.ts',
      'sanity/components/product-list.ts',
    ]) {
      const code = read(rel);
      for (const writer of ['onChange', 'useClient', 'insert(', 'unset(', 'setIfMissing(', 'patch', '.create(', '.commit(']) {
        expect(code.split('\n').filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('//')).join('\n'), `${rel} / ${writer}`).not.toContain(writer);
      }
    }
    // The only thing taken from the form API is a type.
    expect(read('sanity/components/StripEntryPreview.tsx')).toContain("import type { PreviewProps } from 'sanity';");
  });

  it('the Category Override picker is still not among the edits', () => {
    const picker = read('sanity/components/ProductPicker.tsx');
    expect(picker).not.toMatch(/product-list'|strip-row-label|StripEntryPreview/);
  });

  it('no em dash in the new files', () => {
    for (const rel of [
      'sanity/components/StripEntryPreview.tsx',
      'sanity/components/StripEntryPreview.test.tsx',
      'sanity/components/strip-row-label.ts',
      'sanity/components/strip-row-label.test.ts',
      'sanity/components/product-list.ts',
    ]) {
      expect(read(rel), rel).not.toContain(String.fromCharCode(0x2014));
    }
  });
});

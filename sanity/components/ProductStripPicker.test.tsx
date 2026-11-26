// @vitest-environment jsdom
/**
 * UX-300: the product-strip picker, driven for real.
 *
 * The component is rendered under React 19 `act` with the `sanity` form API,
 * the Studio client and the build-time product list mocked, and a small
 * stand-in for the Studio applies the patches it emits, so the test sees what
 * Patrick sees: type once, click a Geiger product, click one of his own
 * Product Pages, and the list is still open with the search text still there.
 *
 * What was STORED is taken from the emitted patches and compared with what the
 * old input stored. The other half FIX-870 taught this project to never skip,
 * that the stored entries RENDER, is ProductStripPicker.render.test.ts: the
 * real resolver needs a server-only module, which a jsdom test file cannot
 * load, so it runs in the node environment against the same stored entries.
 */
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  loadStudioJson: vi.fn(),
}));

vi.mock('sanity', () => ({
  insert: (items: unknown[], position: string, path: unknown[]) => ({ type: 'insert', items, position, path }),
  setIfMissing: (value: unknown) => ({ type: 'setIfMissing', value }),
  useClient: () => ({ fetch: mocks.fetch }),
}));
vi.mock('./load-json', () => ({ loadStudioJson: mocks.loadStudioJson }));

// eslint-disable-next-line import/first
import { ProductStripInput } from './ProductStripPicker';
// eslint-disable-next-line import/first
import { entryForOption, geigerOptions, ownOptionsFromDocs } from './strip-picker-model';
// eslint-disable-next-line import/first
import { resetProductListCache } from './product-list';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// Fixtures. The Product Page and the two hand-picked entries are real: read
// from production on 2026-11-27 (see strip-picker-model.test.ts).
// ---------------------------------------------------------------------------

const PAGE_ID = 'd7509e38-f9d9-45b9-bebc-3ea111cc366d';
const HAND_PICKED_GEIGER = { _key: 'e42b4ac10719', _type: 'blogProduct', sku: '519160' };
const HAND_PICKED_PAGE = { _key: '116ef339bcb3', _ref: PAGE_ID, _type: 'relatedProductRef' };

const productList = {
  products: [
    { sku: '519160', name: 'Pepper Spray Keychain', brand: null },
    { sku: '506872', name: 'Pepper Grinder Pen', brand: 'Souvenir' },
    { sku: '507338', name: 'Spiral Notebook', brand: null },
  ],
};

const ownDocs = [
  { _id: PAGE_ID, _type: 'productPage', title: 'Custom Pepper Spray with Key Ring - 0.5 oz', slug: 'ps751-emt', sku: 'PS751' },
  { _id: `drafts.${PAGE_ID}`, _type: 'productPage', title: 'Custom Pepper Spray with Key Ring - 0.5 oz', slug: 'ps751-emt', sku: 'PS751' },
  { _id: 'drafts.not-live-yet', _type: 'productPage', title: 'Pepper Spray Holster (unfinished)', slug: 'holster' },
  { _id: 'foam-fingers', _type: 'customProduct', title: '12" #1 Foam Fingers' },
];

type Patch = { type: string; items?: Record<string, unknown>[]; position?: string; path?: unknown[]; value?: unknown };
type Item = Record<string, unknown>;

let patchLog: Patch[][] = [];
let currentValue: Item[] | undefined;

/** What the Studio does with the two patches the picker is allowed to emit. */
function applyPatches(prev: Item[] | undefined, patches: Patch[]): Item[] | undefined {
  let next = prev;
  for (const patch of patches) {
    if (patch.type === 'setIfMissing') {
      if (next === undefined) next = patch.value as Item[];
    } else if (patch.type === 'insert') {
      expect(patch.position).toBe('after');
      expect(patch.path).toEqual([-1]);
      next = [...(next ?? []), ...(patch.items ?? [])];
    } else {
      throw new Error(`the picker emitted a patch it must never emit: ${patch.type}`);
    }
  }
  return next;
}

function Studio({ initial, readOnly = false }: { initial?: Item[]; readOnly?: boolean }) {
  const [value, setValue] = useState<Item[] | undefined>(initial);
  currentValue = value;
  const props = {
    value,
    readOnly,
    onChange: (patches: Patch[]) => {
      patchLog.push(patches);
      setValue((prev) => applyPatches(prev, patches));
    },
    // The Studio's own array list: untouched by the picker, so a marker is enough.
    renderDefault: (p: { value?: Item[] }) => (
      <ul data-default-list="">
        {(p.value ?? []).map((item) => (
          <li key={String(item._key)}>{String(item._key)}</li>
        ))}
      </ul>
    ),
  } as unknown as Parameters<typeof ProductStripInput>[0];
  return <ProductStripInput {...props} />;
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  patchLog = [];
  currentValue = undefined;
  mocks.fetch.mockReset();
  mocks.fetch.mockResolvedValue(ownDocs);
  mocks.loadStudioJson.mockReset();
  mocks.loadStudioJson.mockResolvedValue(productList);
  // The Geiger list is remembered for the life of a Studio tab (UX-301); each
  // test starts with nothing remembered.
  resetProductListCache();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const input = () => container.querySelector('input[aria-label="Search products to add"]') as HTMLInputElement;
const results = () => container.querySelector('[data-strip-results]');
const rows = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[data-strip-option]'));
const row = (identity: string) =>
  container.querySelector<HTMLButtonElement>(`[data-strip-option="${identity}"]`) as HTMLButtonElement;

async function mount(initial?: Item[], readOnly = false) {
  await act(async () => {
    root.render(<Studio initial={initial} readOnly={readOnly} />);
  });
}

/** Type into the controlled input and wait out the 180 ms debounce and the two loads. */
async function type(text: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input(), text);
    input().dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 260));
  });
}

async function click(identity: string) {
  await act(async () => {
    row(identity).click();
  });
}

// ---------------------------------------------------------------------------

describe('the picker Patrick asked for (UX-300)', () => {
  it('loads nothing until the search box is used, and leaves the Studio list in place', async () => {
    await mount([HAND_PICKED_GEIGER]);
    expect(mocks.loadStudioJson).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(container.querySelector('[data-default-list]')?.textContent).toBe('e42b4ac10719');
    expect(results()).toBeNull();
    // The search box sits ABOVE the list, so rows do not move as the list grows.
    const picker = container.querySelector('[data-strip-picker]') as Element;
    const list = container.querySelector('[data-default-list]') as Element;
    expect(picker.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('one search lists Geiger products and his own products together, each labelled', async () => {
    await mount();
    await type('pepper');
    expect(mocks.loadStudioJson).toHaveBeenCalledWith('product-list.json');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch.mock.calls[0][2]).toEqual({ perspective: 'raw' });

    const text = results()?.textContent ?? '';
    expect(text).toContain('Your products (2)');
    expect(text).toContain('Geiger products (2)');
    expect(row(`ref:${PAGE_ID}`).textContent).toContain('Your Product Page');
    expect(row(`ref:${PAGE_ID}`).textContent).toContain('Item PS751');
    expect(row('sku:519160').textContent).toContain('Geiger');
    expect(row('sku:519160').textContent).toContain('SKU 519160');
    // A page that exists only as a draft is shown, and cannot be added.
    expect(row('ref:not-live-yet').textContent).toContain('Not published yet');
    expect(row('ref:not-live-yet').disabled).toBe(true);
  });

  it('adds a Geiger product AND a Product Page from one search, and the list stays open', async () => {
    await mount();
    await type('pepper');
    const before = rows().map((r) => r.dataset.stripOption);

    await click('sku:519160');
    // Still open, same rows in the same places, search text untouched.
    expect(input().value).toBe('pepper');
    expect(rows().map((r) => r.dataset.stripOption)).toEqual(before);
    expect(row('sku:519160').dataset.added).toBe('true');
    expect(row('sku:519160').disabled).toBe(true);
    expect(row('sku:519160').textContent).toContain('Added');
    expect(row(`ref:${PAGE_ID}`).disabled).toBe(false);

    await click(`ref:${PAGE_ID}`);
    await click('sku:506872');
    expect(input().value).toBe('pepper');
    expect(rows().map((r) => r.dataset.stripOption)).toEqual(before);

    // Three clicks, three inserts, and nothing but inserts.
    expect(patchLog).toHaveLength(3);
    for (const patches of patchLog) {
      expect(patches.map((p) => p.type)).toEqual(['setIfMissing', 'insert']);
      expect(patches[1].items).toHaveLength(1);
    }

    // THE STORED SHAPE: what the old input stored, key aside.
    const stored = currentValue as Item[];
    const strip = ({ _key, ...rest }: Item) => rest;
    const { _key: gk, ...handGeiger } = HAND_PICKED_GEIGER;
    const { _key: pk, ...handPage } = HAND_PICKED_PAGE;
    expect(gk).toMatch(/^[0-9a-f]{12}$/);
    expect(pk).toMatch(/^[0-9a-f]{12}$/);
    expect(stored.map(strip)).toEqual([handGeiger, handPage, { _type: 'blogProduct', sku: '506872' }]);
    for (const entry of stored) expect(entry._key).toMatch(/^[0-9a-f]{12}$/);
    expect(new Set(stored.map((e) => e._key)).size).toBe(3);
    // The FIX-870 shape appears nowhere.
    expect(JSON.stringify(stored)).not.toContain('custom-');
    expect(stored[1]).not.toHaveProperty('sku');

    // And it is what the model's one writer produces for the same options, which
    // is what ProductStripPicker.render.test.ts renders through the real resolver.
    const page = ownOptionsFromDocs(ownDocs).find((o) => o.suggestionSku === `custom-${PAGE_ID}`)!;
    const [g1, g2] = geigerOptions(productList.products);
    expect(stored.map(strip)).toEqual([g1, page, g2].map((o) => strip(entryForOption(o) as unknown as Item)));
  });

  it('never rewrites what is already in the block', async () => {
    const manual = { _key: 'aaaaaaaaaaaa', _type: 'blogProduct', title: 'Manual card', url: 'https://example.test/x' };
    const initial = [HAND_PICKED_PAGE, manual, HAND_PICKED_GEIGER];
    await mount(initial);
    await type('pepper');
    // What was added by hand before is already marked.
    expect(row('sku:519160').dataset.added).toBe('true');
    expect(row(`ref:${PAGE_ID}`).dataset.added).toBe('true');

    await click('sku:506872');
    const stored = currentValue as Item[];
    expect(stored).toHaveLength(4);
    // The same three objects, by identity, in the same order.
    expect(stored[0]).toBe(HAND_PICKED_PAGE);
    expect(stored[1]).toBe(manual);
    expect(stored[2]).toBe(HAND_PICKED_GEIGER);
    expect(patchLog.flat().some((p) => p.type !== 'setIfMissing' && p.type !== 'insert')).toBe(false);
  });

  it('a product already in the block cannot be added again, and a double click adds once', async () => {
    await mount([HAND_PICKED_GEIGER]);
    await type('pepper');
    await click('sku:519160');
    expect(patchLog).toHaveLength(0);

    // Two clicks inside one tick, before the document has echoed the first back.
    await act(async () => {
      row('sku:506872').click();
      row('sku:506872').click();
    });
    expect(patchLog).toHaveLength(1);
    expect((currentValue as Item[]).filter((e) => e.sku === '506872')).toHaveLength(1);
  });

  it('a second search works the same way, and an empty box closes the list', async () => {
    await mount();
    await type('pepper');
    await click('sku:519160');
    await type('notebook');
    expect(rows().map((r) => r.dataset.stripOption)).toEqual(['sku:507338']);
    await click('sku:507338');
    expect((currentValue as Item[]).map((e) => e.sku)).toEqual(['519160', '507338']);
    await type('');
    expect(results()).toBeNull();
  });

  it('says so when nothing matches', async () => {
    await mount();
    await type('zzzz');
    expect(results()?.textContent).toContain('No product matches');
  });

  it('still offers Geiger products when his own products cannot be read, and says what is missing', async () => {
    mocks.fetch.mockRejectedValue(new Error('offline'));
    await mount();
    await type('pepper');
    expect(results()?.textContent).toContain('Your own Product Pages could not be loaded');
    // Same tier for both names, so the shared ranking falls back to SKU order.
    expect(rows().map((r) => r.dataset.stripOption)).toEqual(['sku:506872', 'sku:519160']);
  });

  it('still offers his own products when the Geiger list cannot be loaded', async () => {
    mocks.loadStudioJson.mockResolvedValue(null);
    await mount();
    await type('pepper');
    expect(results()?.textContent).toContain('The Geiger product list could not be loaded');
    expect(row(`ref:${PAGE_ID}`)).not.toBeNull();
    await click(`ref:${PAGE_ID}`);
    expect((currentValue as Item[])[0]).toMatchObject({ _type: 'relatedProductRef', _ref: PAGE_ID });
  });

  it('a read-only document shows the list and no search box', async () => {
    await mount([HAND_PICKED_GEIGER], true);
    expect(input()).toBeNull();
    expect(container.querySelector('[data-default-list]')).not.toBeNull();
  });
});

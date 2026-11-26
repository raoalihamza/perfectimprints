// @vitest-environment jsdom
/**
 * UX-301: the row of a Geiger entry shows the product's name.
 *
 * The preview component is rendered for real under React 19 `act`, with the
 * build-time list mocked and the Studio's own preview replaced by a stand-in
 * that prints the title and subtitle it was handed. That is the whole
 * contract: the component may change those two values and nothing else, and
 * when it has nothing better it must hand the Studio exactly what it was given.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ loadStudioJson: vi.fn() }));
vi.mock('./load-json', () => ({ loadStudioJson: mocks.loadStudioJson }));

// eslint-disable-next-line import/first
import { loadProductList, resetProductListCache } from './product-list';
// eslint-disable-next-line import/first
import { BlogProductPreview } from './StripEntryPreview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOT = String.fromCharCode(0xb7);
const productList = {
  products: [
    { sku: '519160', name: 'Pepper Spray Keychain', brand: null },
    { sku: '506872', name: 'Souvenir Jalan Pen', brand: 'Souvenir' },
    { sku: '501014 90A', name: 'Vinyl Football', brand: null },
  ],
};

type Props = Parameters<typeof BlogProductPreview>[0];
let handed: Record<string, unknown>[] = [];

/** What the schema's `prepare` returns for a stored entry (see blog-products.ts). */
function prepared(entry: { sku?: string; title?: string }): Record<string, unknown> {
  return {
    title: entry.title || entry.sku || 'Untitled product',
    subtitle: entry.sku ? `SKU: ${entry.sku}` : 'Manual entry',
    media: undefined,
    sku: entry.sku,
  };
}

function rowProps(values: Record<string, unknown>, id: string): Props {
  return {
    ...values,
    layout: 'default',
    renderDefault: (p: Record<string, unknown>) => {
      handed.push(p);
      return (
        <div data-row={id}>
          <span data-title="">{String(p.title)}</span>
          <span data-subtitle="">{String(p.subtitle)}</span>
        </div>
      );
    },
  } as unknown as Props;
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  handed = [];
  mocks.loadStudioJson.mockReset();
  mocks.loadStudioJson.mockResolvedValue(productList);
  resetProductListCache();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const title = (id: string) => container.querySelector(`[data-row="${id}"] [data-title]`)?.textContent;
const subtitle = (id: string) => container.querySelector(`[data-row="${id}"] [data-subtitle]`)?.textContent;

async function mount(rows: [string, Record<string, unknown>][]) {
  await act(async () => {
    root.render(
      <>
        {rows.map(([id, values]) => (
          <BlogProductPreview key={id} {...rowProps(values, id)} />
        ))}
      </>,
    );
  });
  // Let the (mocked) list load settle.
  await act(async () => {
    await Promise.resolve();
  });
}

describe('a product-strip row (UX-301)', () => {
  it('four quick adds read as four product names, not four numbers', async () => {
    await mount([
      ['a', prepared({ sku: '519160' })],
      ['b', prepared({ sku: '506872' })],
      ['c', prepared({ sku: '501014 90A' })],
      ['d', prepared({ sku: ' 506872 ' })],
    ]);
    expect(title('a')).toBe('Pepper Spray Keychain');
    expect(subtitle('a')).toBe('SKU 519160');
    expect(title('b')).toBe('Souvenir Jalan Pen');
    expect(subtitle('b')).toBe(`SKU 506872 ${DOT} Souvenir`);
    expect(title('c')).toBe('Vinyl Football');
    expect(title('d')).toBe('Souvenir Jalan Pen');
    // One file load for the whole list of rows.
    expect(mocks.loadStudioJson).toHaveBeenCalledTimes(1);
  });

  it('shows the row as it always was until the list arrives, then the name', async () => {
    let release: (value: unknown) => void = () => {};
    mocks.loadStudioJson.mockReturnValue(new Promise((r) => (release = r)));
    await mount([['a', prepared({ sku: '519160' })]]);
    expect(title('a')).toBe('519160');
    expect(subtitle('a')).toBe('SKU: 519160');
    await act(async () => {
      release(productList);
      await Promise.resolve();
    });
    expect(title('a')).toBe('Pepper Spray Keychain');
  });

  it('shows the name on the first paint when the picker has already loaded the list', async () => {
    await loadProductList();
    await act(async () => {
      root.render(<BlogProductPreview {...rowProps(prepared({ sku: '519160' }), 'a')} />);
    });
    expect(handed[0].title).toBe('Pepper Spray Keychain');
    expect(mocks.loadStudioJson).toHaveBeenCalledTimes(1);
  });

  it('a manual card is handed to the Studio untouched, and loads nothing', async () => {
    const values = prepared({ title: 'My own card' });
    const props = rowProps(values, 'm');
    await act(async () => {
      root.render(<BlogProductPreview {...props} />);
    });
    expect(title('m')).toBe('My own card');
    expect(subtitle('m')).toBe('Manual entry');
    expect(mocks.loadStudioJson).not.toHaveBeenCalled();
    // The very same props object: nothing was added, changed or dropped.
    expect(handed.every((p) => p.title === 'My own card' && p.subtitle === 'Manual entry')).toBe(true);
  });

  it('a SKU the list does not hold stays exactly as before', async () => {
    await mount([['x', prepared({ sku: 'GONE-456' })]]);
    expect(title('x')).toBe('GONE-456');
    expect(subtitle('x')).toBe('SKU: GONE-456');
  });

  it('a list that cannot be loaded leaves every row as before', async () => {
    mocks.loadStudioJson.mockResolvedValue(null);
    await mount([
      ['a', prepared({ sku: '519160' })],
      ['b', prepared({ sku: '506872' })],
    ]);
    expect(title('a')).toBe('519160');
    expect(subtitle('b')).toBe('SKU: 506872');
  });

  it('an entry with a SKU and a manual title shows the catalog product, which is what the site renders', async () => {
    await mount([['a', prepared({ sku: '519160', title: 'Fallback title' })]]);
    expect(title('a')).toBe('Pepper Spray Keychain');
    // ...and the fallback title when the SKU is not in the catalog, as the site does.
    await mount([['b', prepared({ sku: 'GONE-456', title: 'Fallback title' })]]);
    expect(title('b')).toBe('Fallback title');
  });

  it('still finds the name when only the subtitle carries the SKU', async () => {
    const { sku: _dropped, ...withoutExtra } = prepared({ sku: '506872' });
    await mount([['a', withoutExtra]]);
    expect(title('a')).toBe('Souvenir Jalan Pen');
  });

  it('changes the title and subtitle and nothing else it was given', async () => {
    const values = { ...prepared({ sku: '519160' }), media: 'the-media', description: 'kept', status: 'kept-too' };
    await mount([['a', values]]);
    const last = handed[handed.length - 1];
    expect(last.title).toBe('Pepper Spray Keychain');
    expect(last.media).toBe('the-media');
    expect(last.description).toBe('kept');
    expect(last.status).toBe('kept-too');
    expect(last.layout).toBe('default');
    expect(Object.keys(last).sort()).toEqual([...Object.keys(values), 'layout', 'renderDefault'].sort());
  });
});

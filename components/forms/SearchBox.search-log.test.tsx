// @vitest-environment jsdom
/**
 * SEARCH-400: the three moments, driven through the REAL search box, the REAL
 * results-page island and the REAL sender (only the search index, the router
 * and `navigator.sendBeacon` are stand-ins). Each moment must record exactly
 * once: not twice, not never. And a recording that fails must change nothing
 * the visitor sees.
 */
import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  push: vi.fn(),
  beacons: [] as Blob[],
  beaconThrows: false,
  /** SEARCH-401: hold the next searches unanswered (to look at the dropdown mid-search). */
  hold: false,
  release: [] as Array<() => void>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: m.push, prefetch: vi.fn() }),
}));

vi.mock('@/components/search/SearchEmptyCTA', () => ({
  SearchEmptyCTA: ({ query }: { query?: string }) => <p data-empty>No matches for {query}</p>,
}));

vi.mock('@/lib/search/load-index', () => ({
  prefetchSearchIndex: vi.fn(),
  search: vi.fn(async (q: string) => {
    if (m.hold) return new Promise((resolve) => m.release.push(() => resolve([])));
    if (/spinner|zzz/i.test(q)) return [];
    if (/brandfirst/.test(q)) {
      // Raw ranking puts the brand first; the dropdown shows categories first.
      return [
        { type: 'brand', title: 'Koozie', url: '/brands/koozie', refIndex: 2, score: 0.1 },
        { type: 'category', title: 'Koozies', url: '/cat/koozies', refIndex: 0, score: 0.2 },
        { type: 'category', title: 'Can Coolers', url: '/cat/can-coolers', refIndex: 1, score: 0.3 },
      ];
    }
    return [
      { type: 'category', title: 'Koozies', url: '/cat/koozies', refIndex: 0, score: 0.1 },
      { type: 'category', title: 'Can Coolers', url: '/cat/can-coolers', refIndex: 1, score: 0.2 },
      { type: 'brand', title: 'Koozie', url: '/brands/koozie', refIndex: 2, score: 0.3 },
    ];
  }),
}));

import { SearchBox } from './SearchBox';
import { SearchLogScope } from '@/components/search/SearchLogScope';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

/** jsdom's Blob has no text(); FileReader reads it. */
function blobText(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });
}

async function sent(): Promise<Array<Record<string, unknown>>> {
  return Promise.all(m.beacons.map(async (b) => JSON.parse(await blobText(b)) as Record<string, unknown>));
}

function input(): HTMLInputElement {
  return container.querySelector('input[type="search"]') as HTMLInputElement;
}

async function wait(ms: number) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

/** Type like a person: one character at a time, then let the dropdown answer. */
async function typeText(text: string) {
  const el = input();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    el.focus();
  });
  for (let i = 1; i <= text.length; i++) {
    await act(async () => {
      setter.call(el, text.slice(0, i));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  await wait(220);
}

async function clearText() {
  const el = input();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await wait(220);
}

async function clickOutside() {
  await act(async () => {
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  });
}

async function pressEnter() {
  await act(async () => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

async function render(node: React.ReactNode) {
  await act(async () => {
    root.render(<StrictMode>{node}</StrictMode>);
  });
}

beforeEach(() => {
  m.push.mockReset();
  m.beacons.length = 0;
  m.beaconThrows = false;
  m.hold = false;
  m.release.length = 0;
  window.sessionStorage.clear();
  Object.defineProperty(window.navigator, 'sendBeacon', {
    configurable: true,
    value: (_url: string, data: Blob) => {
      if (m.beaconThrows) throw new Error('beacon broken');
      m.beacons.push(data);
      return true;
    },
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('moment 3: a search that found nothing', () => {
  it('typing a search that finds nothing and leaving records it once, with found 0', async () => {
    await render(<SearchBox />);
    await typeText('fidget spinners');
    expect(container.querySelector('[data-empty]')).not.toBeNull();
    expect(m.beacons).toHaveLength(0); // nothing while typing
    await clickOutside();
    await clickOutside(); // a second click outside adds nothing
    expect(await sent()).toEqual([{ term: 'fidget spinners', kind: 'typed', found: 0, searched: true }]);
  });

  it('emptying the box after a search that found nothing records that search, once', async () => {
    await render(<SearchBox />);
    await typeText('fidget spinners');
    await clearText();
    await typeText('koozies');
    await clickOutside();
    expect((await sent()).map((s) => [s.term, s.found])).toEqual([
      ['fidget spinners', 0],
      ['koozies', 3],
    ]);
  });

  it('focus leaving the box ends the search too', async () => {
    await render(<SearchBox />);
    await typeText('zzz widgets');
    await act(async () => input().blur());
    expect((await sent()).map((s) => s.kind)).toEqual(['typed']);
  });
});

describe('moment 2: a suggestion clicked', () => {
  it('records one pick with what was clicked, and navigation is not held up', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    const row = container.querySelector('a[href="/cat/koozies"]') as HTMLAnchorElement;
    await act(async () => {
      row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(m.push).toHaveBeenCalledWith('/cat/koozies');
    await clickOutside();
    expect(await sent()).toEqual([
      {
        term: 'koozies',
        kind: 'pick',
        found: 3,
        searched: true,
        click: { type: 'category', title: 'Koozies', url: '/cat/koozies' },
        firstClick: true,
      },
    ]);
  });

  it('choosing a suggestion with the arrow keys and Enter records one pick', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    await act(async () => {
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    });
    await pressEnter();
    expect(m.push).toHaveBeenCalledWith('/cat/koozies');
    expect((await sent()).map((s) => s.kind)).toEqual(['pick']);
  });
});

describe('moment 1: Enter pressed', () => {
  it('the box records nothing itself; the results page records the search once, then what is clicked', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    await pressEnter();
    expect(m.push).toHaveBeenCalledWith('/search?q=koozies');
    await clickOutside();
    expect(m.beacons).toHaveLength(0);

    // The results page, rendered twice over by StrictMode's double effects.
    await render(
      <SearchLogScope className="mt-8" query="koozies" found={2} shown={['Foam Koozie', 'Neoprene Koozie']}>
        <a href="https://patrickblack.geiger.com/p/foam-koozie-501003">
          <h3>Foam Koozie</h3>
        </a>
        <a href="https://patrickblack.geiger.com/p/neoprene-koozie-501004">
          <h3>Neoprene Koozie</h3>
        </a>
      </SearchLogScope>,
    );
    expect(await sent()).toEqual([
      { term: 'koozies', kind: 'enter', found: 2, searched: true, shown: ['Foam Koozie', 'Neoprene Koozie'] },
    ]);

    // Two products clicked from the same search: two clicks, ONE search that got a click.
    for (const card of [...container.querySelectorAll('a')]) {
      await act(async () => {
        card.addEventListener('click', (e) => e.preventDefault(), { once: true });
        card.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      });
    }
    const all = await sent();
    expect(all).toHaveLength(3);
    expect(all[1]).toEqual({
      term: 'koozies',
      kind: 'click',
      found: 2,
      searched: false,
      click: { type: 'product', title: 'Foam Koozie', url: 'https://patrickblack.geiger.com/p/foam-koozie-501003' },
      firstClick: true,
    });
    expect(all[2]).toMatchObject({ kind: 'click', searched: false, firstClick: false, click: { title: 'Neoprene Koozie' } });
  });

  it('a refresh or Back to the same results within 30 minutes does not count again', async () => {
    const page = <SearchLogScope query="koozies" found={5}><p>results</p></SearchLogScope>;
    await render(page);
    await act(async () => root.unmount());
    root = createRoot(container);
    await render(page);
    expect((await sent()).map((s) => s.kind)).toEqual(['enter']);
  });

  it('the results page keeps the exact wrapper it always had', async () => {
    await render(<SearchLogScope className="mt-8" query="pens" found={2}><p>x</p></SearchLogScope>);
    expect(container.innerHTML).toBe('<div class="mt-8"><p>x</p></div>');
  });
});

describe('across moments: one search counts once', () => {
  it('looking at the dropdown, leaving, then pressing Enter on the same words counts once', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    await clickOutside();
    await render(<SearchLogScope query="koozies" found={4}><p>x</p></SearchLogScope>);
    expect((await sent()).map((s) => s.kind)).toEqual(['typed']);
  });

  it('nothing personal ever leaves the browser', async () => {
    await render(<SearchBox />);
    // anna@firma.de is an address the web-address rule would not catch on its own.
    for (const personal of ['jane.doe@example.com', 'anna@firma.de', '850 200 4020']) {
      await typeText(personal);
      await act(async () => input().blur()); // the search ends
      await clearText();
    }
    expect(m.beacons).toHaveLength(0);
    // The same steps with an ordinary search do send, so the silence above is the rule, not the harness.
    await typeText('koozies');
    await act(async () => input().blur());
    expect((await sent()).map((s) => s.term)).toEqual(['koozies']);
  });
});

describe('a recording that fails changes nothing the visitor sees', () => {
  it('a broken beacon still navigates, and no error reaches the page', async () => {
    m.beaconThrows = true;
    const fetchSpy = vi.fn(async () => {
      throw new Error('offline');
    });
    vi.stubGlobal('fetch', fetchSpy);
    const errors: unknown[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.error);
    window.addEventListener('error', onError);
    try {
      await render(<SearchBox />);
      await typeText('koozies');
      const row = container.querySelector('a[href="/cat/koozies"]') as HTMLAnchorElement;
      await act(async () => {
        row.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      });
      expect(m.push).toHaveBeenCalledWith('/cat/koozies');
      // In a browser the click moved focus to the link; coming back focuses the box again.
      await act(async () => input().blur());
      await clearText();
      await typeText('fidget spinners');
      expect(container.querySelector('[data-empty]')).not.toBeNull(); // the dropdown still answers
      await clickOutside();
      expect(container.querySelector('[role="listbox"]')).toBeNull(); // and still closes
      expect(fetchSpy).toHaveBeenCalled(); // the fallback was tried and failed quietly
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener('error', onError);
      vi.unstubAllGlobals();
    }
  });
});

describe('SEARCH-401', () => {
  it('2.2: the one-frame "No matches" state never records a search that was still being answered', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    await clearText(); // a new query starts from an empty dropdown: the state that flashes
    m.hold = true;
    await typeText('zzz unseen');
    expect(container.textContent).toContain('Searching'); // the answer has not arrived
    await clickOutside();
    m.hold = false;
    await act(async () => {
      m.release.forEach((r) => r());
    });
    await wait(50);
    // Only the koozies search, ended when the box was emptied; nothing for the unanswered query.
    expect((await sent()).map((s) => [s.term, s.kind, s.found])).toEqual([['koozies', 'typed', 3]]);
  });

  it('2.2: the flash on a whole pasted word, and after a search that found nothing, records nothing either', async () => {
    const paste = async (value: string) => {
      const el = input();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      await act(async () => {
        el.focus();
        setter.call(el, value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await render(<SearchBox />);
    // A whole word pasted into an empty box: the first render shows "No matches" for it.
    m.hold = true;
    await paste('neon signs pasted');
    await wait(220);
    await clickOutside();
    expect(m.beacons).toHaveLength(0);
    m.hold = false;
    await act(async () => {
      m.release.forEach((r) => r());
    });
    m.release.length = 0;
    // A search that truly found nothing, then more typed while the next answer is pending.
    await act(async () => input().blur());
    await clearText();
    await typeText('zzz widgets');
    m.hold = true;
    await paste('zzz widgets blue');
    await wait(220);
    await clickOutside();
    // The search that was answered (with nothing) is recorded; the unanswered one is not.
    expect((await sent()).map((s) => [s.term, s.found])).toEqual([['zzz widgets', 0]]);
    m.hold = false;
    await act(async () => {
      m.release.forEach((r) => r());
    });
  });

  it('2.3: a middle-click on a suggestion records it as clicked, once', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    const row = container.querySelector('a[href="/cat/can-coolers"]') as HTMLAnchorElement;
    await act(async () => {
      row.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    });
    expect(m.push).not.toHaveBeenCalled(); // the browser opens the new tab; the page stays
    const second = container.querySelector('a[href="/cat/koozies"]') as HTMLAnchorElement;
    await act(async () => {
      second.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    const all = await sent();
    expect(all.map((s) => [s.kind, s.searched, s.firstClick, (s.click as { title: string }).title])).toEqual([
      ['pick', true, true, 'Can Coolers'],
      ['pick', false, false, 'Koozies'], // same search: a click, not a second clicked search
    ]);
  });

  it('2.3: a right-button auxclick records nothing', async () => {
    await render(<SearchBox />);
    await typeText('koozies');
    const row = container.querySelector('a[href="/cat/koozies"]') as HTMLAnchorElement;
    await act(async () => {
      row.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 2 }));
    });
    expect(m.beacons).toHaveLength(0);
  });

  it('2.5: a search left without a click names the first results the visitor SAW, in the dropdown order', async () => {
    await render(<SearchBox />);
    await typeText('koozie brandfirst');
    await clickOutside();
    expect(await sent()).toEqual([
      { term: 'koozie brandfirst', kind: 'typed', found: 3, searched: true, shown: ['Koozies', 'Can Coolers'] },
    ]);
  });

  it('a search that found nothing sends no result names', async () => {
    await render(<SearchBox />);
    await typeText('zzz widgets');
    await clickOutside();
    expect((await sent())[0]).not.toHaveProperty('shown');
  });
});

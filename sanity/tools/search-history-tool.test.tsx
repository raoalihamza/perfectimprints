// @vitest-environment jsdom
/**
 * SEARCH-400: the "Search History" tab, rendered for real with the Studio
 * client mocked. The searches that found nothing come first; the site switch
 * reads the other site's days; nothing is ever written.
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  fetch: vi.fn(),
  writes: 0,
}));

vi.mock('sanity', () => ({
  useClient: () => client,
}));

const client = {
  fetch: (...args: unknown[]) => m.fetch(...args),
  create: () => {
    m.writes++;
  },
  patch: () => {
    m.writes++;
  },
  delete: () => {
    m.writes++;
  },
};

import fs from 'node:fs';
import path from 'node:path';
import { NOBODY_CLICKED_MEANS, SEARCH_HISTORY_QUERY, searchHistoryTool } from './search-history-tool';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = new Date().toISOString().slice(0, 10);
const Tool = searchHistoryTool.component as React.ComponentType;

function day(terms: unknown[], extra: Record<string, unknown> = {}) {
  return { day: TODAY, events: terms.length, full: false, terms, ...extra };
}
function term(text: string, searches: number, noResults: number, clicks: unknown[] = []) {
  return { key: text, searches, noResults, lastAt: `${TODAY}T10:00:00.000Z`, spellings: [{ text, count: searches }], clicks, otherClicks: 0 };
}

let container: HTMLDivElement;
let root: Root;

async function mount() {
  await act(async () => {
    root.render(<Tool />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  m.fetch.mockReset();
  m.writes = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('Search History tab', () => {
  it('leads with the searches nobody clicked, then what found nothing, then everything', async () => {
    m.fetch.mockResolvedValue([
      day([
        {
          ...term('koozies', 4, 0, [{ type: 'category', title: 'Koozies', url: '/cat/koozies', count: 3 }]),
          clickedSearches: 2,
          lastShown: ['Koozies', 'Can Coolers'],
        },
        term('fidget spinners', 3, 3),
        term('challenge coins', 1, 1),
      ]),
    ]);
    await mount();
    const text = container.textContent ?? '';
    expect(text).toContain('6 of 8 searches in the last 30 days ended with nobody clicking anything. 4 searches found nothing at all.');
    const sections = container.querySelectorAll('section');
    expect([...sections].map((x) => x.querySelector('h2')?.textContent)).toEqual([
      'Searched, but nobody clicked anything',
      'Searches that found nothing',
      'Everything people searched for',
    ]);
    const cells = (sec: Element) =>
      [...sec.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent));
    expect(cells(sections[0])).toEqual([
      ['fidget spinners', '3', '3', 'No matches', 'nothing'],
      ['koozies', '4', '2', 'Koozies / Can Coolers', 'Koozies (3)'],
      ['challenge coins', '1', '1', 'No matches', 'nothing'],
    ]);
    // A line that happened once is greyed out; the others are not.
    expect([...sections[0].querySelectorAll('tbody tr')].map((tr) => tr.getAttribute('data-once'))).toEqual([null, null, 'true']);
    expect(cells(sections[1]).map((r) => r[0])).toEqual(['fidget spinners', 'challenge coins']);
    expect(cells(sections[2]).map((r) => r.slice(0, 4))).toEqual([
      ['koozies', '4', '2', '-'],
      ['fidget spinners', '3', '3', '3'],
      ['challenge coins', '1', '1', '1'],
    ]);
    const link = sections[0].querySelector('a') as HTMLAnchorElement;
    expect(link.textContent).toBe('Koozies');
    expect(link.href).toBe('https://www.perfectimprints.com/cat/koozies');
    expect(text).toContain(NOBODY_CLICKED_MEANS);
    expect(m.writes).toBe(0);
  });

  it('the sentence that says what "nobody clicked" means is the same in the panel and in the guide', () => {
    const guide = fs.readFileSync(path.resolve(__dirname, '..', '..', 'perfect-imprints-sanity-guide.html'), 'utf8').replace(/\s+/g, ' ');
    expect(guide).toContain(NOBODY_CLICKED_MEANS);
  });

  it('reads the live site by default and the staging site when switched', async () => {
    m.fetch.mockResolvedValue([]);
    await mount();
    expect(m.fetch).toHaveBeenLastCalledWith(SEARCH_HISTORY_QUERY, expect.objectContaining({ type: 'searchLogDay', site: 'production' }));
    const staging = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Staging (test searches)')!;
    await act(async () => staging.click());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(m.fetch).toHaveBeenLastCalledWith(SEARCH_HISTORY_QUERY, expect.objectContaining({ site: 'staging' }));
    expect(container.textContent).toContain('on the staging site');
  });

  it('an empty history says so plainly', async () => {
    m.fetch.mockResolvedValue([]);
    await mount();
    expect(container.textContent).toContain('No searches recorded in the last 30 days.');
    expect(container.textContent).toContain('Nothing to show yet.');
  });

  it('a day that hit the ceiling is named', async () => {
    m.fetch.mockResolvedValue([day([term('pens', 1, 0)], { full: true })]);
    await mount();
    expect(container.textContent).toContain('the daily limit of 300 was reached');
  });

  it('a failed read shows a plain message, not a crash', async () => {
    m.fetch.mockRejectedValue(new Error('network'));
    await mount();
    expect(container.textContent).toContain('could not be loaded. Press Refresh to try again.');
  });
});

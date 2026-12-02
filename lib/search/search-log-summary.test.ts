import { describe, expect, it } from 'vitest';

import { rangeStart, summarizeSearchLog, type StoredSearchDay } from './search-log-summary';

const term = (o: Record<string, unknown>) => ({ key: 'x', searches: 1, noResults: 0, spellings: [], clicks: [], otherClicks: 0, ...o });

const DAYS: StoredSearchDay[] = [
  {
    day: '2026-12-02',
    terms: [
      term({ key: 'koozy', searches: 2, noResults: 0, lastAt: '2026-12-02T10:00:00Z', spellings: [{ text: 'koozies', count: 2 }], clicks: [{ type: 'product', title: 'Foam Koozie', url: 'https://patrickblack.geiger.com/p/1', count: 1 }] }),
      term({ key: 'fidgetspinner', searches: 3, noResults: 3, lastAt: '2026-12-02T11:00:00Z', spellings: [{ text: 'fidget spinners', count: 3 }] }),
    ],
  },
  {
    day: '2026-11-28',
    terms: [
      term({ key: 'koozy', searches: 3, noResults: 1, lastAt: '2026-11-28T09:00:00Z', spellings: [{ text: 'Koozie', count: 1 }, { text: 'koozies', count: 2 }], clicks: [{ type: 'product', title: 'Foam Koozie', url: 'https://patrickblack.geiger.com/p/1', count: 2 }] }),
      term({ key: 'challengecoin', searches: 1, noResults: 1, lastAt: '2026-11-28T08:00:00Z', spellings: [{ text: 'challenge coins', count: 1 }] }),
    ],
  },
  { day: '2026-10-01', full: true, terms: [term({ key: 'old', searches: 9, noResults: 9, spellings: [{ text: 'old stuff', count: 9 }] })] },
];

describe('the Search History summary', () => {
  it('ranges end today and include it', () => {
    expect(rangeStart('2026-12-02', 7)).toBe('2026-11-26');
    expect(rangeStart('2026-12-02', 30)).toBe('2026-11-03');
    expect(rangeStart('2026-03-01', 2)).toBe('2026-02-28');
  });

  it('merges a term across days and spellings, most typed spelling shown', () => {
    const s = summarizeSearchLog(DAYS, '2026-12-02', 7);
    const k = s.searched.find((l) => l.key === 'koozy')!;
    expect(k).toMatchObject({ term: 'koozies', otherSpellings: ['Koozie'], searches: 5, noResults: 1 });
    expect(k.clicks).toEqual([expect.objectContaining({ title: 'Foam Koozie', count: 3 })]);
  });

  it('lists what found nothing first, most often first, and leaves out older days', () => {
    const s = summarizeSearchLog(DAYS, '2026-12-02', 7);
    expect(s.nothingFound.map((l) => [l.term, l.noResults])).toEqual([
      ['fidget spinners', 3],
      ['koozies', 1], // a tie goes to the most recently searched
      ['challenge coins', 1],
    ]);
    expect(s.totalSearches).toBe(9);
    expect(s.totalNoResults).toBe(5);
    expect(s.fullDays).toEqual([]);
  });

  it('a wider range reaches older days and reports a day the ceiling was hit', () => {
    const s = summarizeSearchLog(DAYS, '2026-12-02', 90);
    expect(s.nothingFound[0]).toMatchObject({ term: 'old stuff', noResults: 9 });
    expect(s.fullDays).toEqual(['2026-10-01']);
  });

  it('the merge rule is recomputed from the stored spellings', () => {
    const s = summarizeSearchLog(
      [{ day: '2026-12-02', terms: [term({ key: 'stale-a', spellings: [{ text: 'Koozies', count: 1 }] }), term({ key: 'stale-b', spellings: [{ text: 'koozie', count: 1 }] })] }],
      '2026-12-02',
      7,
    );
    expect(s.searched).toHaveLength(1);
    expect(s.searched[0].searches).toBe(2);
  });

  it('nothing stored is an empty summary, not an error', () => {
    const s = summarizeSearchLog([], '2026-12-02', 30);
    expect(s).toMatchObject({ totalSearches: 0, nothingFound: [], searched: [], daysWithData: 0 });
    expect(summarizeSearchLog([{ day: '2026-12-02', terms: [{} as never] }], '2026-12-02', 7).searched).toEqual([]);
  });
});

describe('SEARCH-401: searched, but nobody clicked anything', () => {
  const t = (text: string, searches: number, clickedSearches: number, extra: Record<string, unknown> = {}) =>
    term({ key: text, searches, clickedSearches, spellings: [{ text, count: searches }], lastAt: '2026-12-02T10:00:00Z', ...extra });

  it('nobody clicked = searches - searches that got a click, summed over the period', () => {
    const s = summarizeSearchLog(
      [
        { day: '2026-12-02', terms: [t('neon signs', 3, 0, { lastShown: ['Champagne Glasses', 'Wine Tote'] })] },
        { day: '2026-12-01', terms: [t('neon signs', 2, 1, { lastShown: ['Older Answer'], lastAt: '2026-12-01T10:00:00Z' })] },
      ],
      '2026-12-02',
      7,
    );
    expect(s.nobodyClicked[0]).toMatchObject({ term: 'neon signs', searches: 5, clickedSearches: 1, noClick: 4 });
    expect(s.nobodyClicked[0].lastShown).toEqual(['Champagne Glasses', 'Wine Tote']); // the most recent answer
    expect(s.totalNoClick).toBe(4);
  });

  it('the real gaps come first: eight searches with one click outrank one search with none', () => {
    const s = summarizeSearchLog(
      [{ day: '2026-12-02', terms: [t('one-off', 1, 0), t('often missed', 8, 1), t('mostly fine', 30, 27), t('three of three', 3, 0)] }],
      '2026-12-02',
      7,
    );
    expect(s.nobodyClicked.map((l) => [l.term, l.noClick])).toEqual([
      ['often missed', 7],
      ['three of three', 3], // a tie on 3 goes to the higher share: 3 of 3 before 3 of 30
      ['mostly fine', 3],
      ['one-off', 1],
    ]);
  });

  it('a term every search clicked does not appear; the count never goes below zero', () => {
    const s = summarizeSearchLog(
      [
        { day: '2026-12-02', terms: [t('koozies', 4, 4)] },
        // A click recorded just after midnight lands on the next day with no search of its own.
        { day: '2026-12-03', terms: [t('pens', 0, 1)] },
        { day: '2026-12-02', terms: [t('pens', 1, 0)] },
      ],
      '2026-12-03',
      7,
    );
    expect(s.nobodyClicked).toEqual([]);
    expect(s.searched.find((l) => l.term === 'pens')).toMatchObject({ searches: 1, clickedSearches: 1, noClick: 0 });
  });
});

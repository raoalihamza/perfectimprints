/**
 * SEARCH-400: turns the stored day documents into the two lists Patrick reads
 * in the Studio's "Search History" tab. Pure (the Studio bundle imports it).
 *
 *  1. SEARCHED, BUT NOBODY CLICKED ANYTHING (SEARCH-401, now first): every
 *     term with at least one search after which the visitor clicked none of
 *     the results, the real gaps first (rule at `nobodyClickedOrder`), with
 *     what the search showed and what people clicked when they did.
 *  2. SEARCHES THAT FOUND NOTHING: every term the search returned nothing for
 *     at least once in the period, most often first.
 *  3. WHAT PEOPLE SEARCHED FOR: every term, most searched first.
 *
 * "Nobody clicked" is `searches - clickedSearches`, both counted per search in
 * the visitor's browser (lib/search/search-log-client.ts), summed over the
 * period, and never below zero (a click recorded just after midnight UTC can
 * land on the next day's document).
 *
 * Lines are merged with `searchTermKey`, RECOMPUTED here from the spellings
 * stored, so if the merge rule is ever improved the history re-merges with it.
 */

import { searchTermKey, type SearchLogClickType } from './search-log';

export const SEARCH_LOG_RANGES = [7, 30, 90] as const;
export type SearchLogRange = (typeof SEARCH_LOG_RANGES)[number];

/** A stored day as the panel reads it (only the fields it needs, all optional). */
export interface StoredSearchDay {
  day?: string;
  events?: number;
  full?: boolean;
  fullAt?: string;
  terms?: Array<{
    key?: string;
    searches?: number;
    noResults?: number;
    spellings?: Array<{ text?: string; count?: number }>;
    clicks?: Array<{ type?: string; title?: string; url?: string; count?: number }>;
    otherClicks?: number;
    clickedSearches?: number;
    lastShown?: string[];
    lastAt?: string;
  }>;
}

export interface SummaryClick {
  type: SearchLogClickType | 'page';
  title: string;
  url: string;
  count: number;
}

export interface SummaryLine {
  key: string;
  /** The spelling typed most often; ties go to the most recent. */
  term: string;
  /** The other spellings, most typed first. */
  otherSpellings: string[];
  searches: number;
  noResults: number;
  /** Searches that got at least one click on a result. */
  clickedSearches: number;
  /** Searches after which nobody clicked anything: searches - clickedSearches, never below 0. */
  noClick: number;
  /** What the most recent search for the term showed first (at most 2 names). */
  lastShown: string[];
  lastAt: string;
  clicks: SummaryClick[];
  otherClicks: number;
}

export interface SearchLogSummary {
  from: string;
  to: string;
  totalSearches: number;
  totalNoResults: number;
  /** Searches after which nobody clicked anything (SEARCH-401). */
  totalNoClick: number;
  /** Terms with at least one search nobody clicked, the real gaps first. */
  nobodyClicked: SummaryLine[];
  /** Terms that found nothing at least once, most "nothing" first. */
  nothingFound: SummaryLine[];
  /** Every term, most searched first. */
  searched: SummaryLine[];
  /** Days in the period on which the daily ceiling was reached. */
  fullDays: string[];
  /** Days in the period that recorded anything. */
  daysWithData: number;
}

/** The first day of a period that ends on `today` (inclusive), `YYYY-MM-DD`. */
export function rangeStart(today: string, days: number): string {
  const d = new Date(`${today}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - (days - 1));
  return d.toISOString().slice(0, 10);
}

function n(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

interface Acc {
  key: string;
  searches: number;
  noResults: number;
  clickedSearches: number;
  lastShown: string[];
  lastShownAt: string;
  lastAt: string;
  spellings: Map<string, { count: number; lastAt: string }>;
  clicks: Map<string, SummaryClick>;
  otherClicks: number;
}

/**
 * The order of the "nobody clicked" list (SEARCH-401): the real gaps first.
 *
 *  1. MORE SEARCHES NOBODY CLICKED come first. Eight searches with one click
 *     (seven unanswered) outrank one search with none: the count is how many
 *     visitors left without what they came for, which is the size of the gap.
 *  2. On a tie, the HIGHER SHARE nobody clicked: three of three unanswered is
 *     a clearer gap than three of thirty, where most people found something.
 *  3. Then the most recently searched, then A to Z, so the order is stable.
 */
export function nobodyClickedOrder(a: SummaryLine, b: SummaryLine): number {
  return (
    b.noClick - a.noClick ||
    b.noClick / Math.max(1, b.searches) - a.noClick / Math.max(1, a.searches) ||
    b.lastAt.localeCompare(a.lastAt) ||
    a.term.localeCompare(b.term)
  );
}

export function summarizeSearchLog(days: StoredSearchDay[], today: string, range: number): SearchLogSummary {
  const from = rangeStart(today, range);
  const lines = new Map<string, Acc>();
  const fullDays: string[] = [];
  let daysWithData = 0;

  for (const d of days) {
    if (!d?.day || d.day < from || d.day > today) continue;
    if (d.full) fullDays.push(d.day);
    if ((d.terms ?? []).length > 0) daysWithData += 1;
    for (const t of d.terms ?? []) {
      const spellings = (t.spellings ?? []).filter((s) => typeof s.text === 'string' && s.text.trim());
      const key = searchTermKey(spellings[0]?.text ?? t.key ?? '') || t.key || '';
      if (!key) continue;
      let acc = lines.get(key);
      if (!acc) {
        acc = { key, searches: 0, noResults: 0, clickedSearches: 0, lastShown: [], lastShownAt: '', lastAt: '', spellings: new Map(), clicks: new Map(), otherClicks: 0 };
        lines.set(key, acc);
      }
      const lastAt = typeof t.lastAt === 'string' ? t.lastAt : `${d.day}T00:00:00.000Z`;
      acc.searches += n(t.searches);
      acc.noResults += n(t.noResults);
      acc.clickedSearches += n(t.clickedSearches);
      if (lastAt > acc.lastAt) acc.lastAt = lastAt;
      const shown = Array.isArray(t.lastShown) ? t.lastShown.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [];
      if (shown.length > 0 && lastAt >= acc.lastShownAt) {
        acc.lastShown = shown.slice(0, 2);
        acc.lastShownAt = lastAt;
      }
      for (const s of spellings) {
        const text = s.text!.trim();
        const prev = acc.spellings.get(text);
        acc.spellings.set(text, {
          count: (prev?.count ?? 0) + n(s.count),
          lastAt: prev && prev.lastAt > lastAt ? prev.lastAt : lastAt,
        });
      }
      for (const c of t.clicks ?? []) {
        const title = typeof c.title === 'string' ? c.title : '';
        const url = typeof c.url === 'string' ? c.url : '';
        if (!title && !url) continue;
        const id = url || title;
        const prev = acc.clicks.get(id);
        acc.clicks.set(id, {
          type: (c.type as SummaryClick['type']) ?? 'page',
          title: prev?.title || title,
          url,
          count: (prev?.count ?? 0) + n(c.count),
        });
      }
      acc.otherClicks += n(t.otherClicks);
    }
  }

  const all: SummaryLine[] = [...lines.values()]
    .map((a) => {
      const byUse = [...a.spellings.entries()].sort(
        (x, y) => y[1].count - x[1].count || y[1].lastAt.localeCompare(x[1].lastAt) || x[0].localeCompare(y[0]),
      );
      return {
        key: a.key,
        term: byUse[0]?.[0] ?? a.key,
        otherSpellings: byUse.slice(1).map(([text]) => text),
        searches: a.searches,
        noResults: a.noResults,
        clickedSearches: a.clickedSearches,
        noClick: Math.max(0, a.searches - a.clickedSearches),
        lastShown: a.lastShown,
        lastAt: a.lastAt,
        clicks: [...a.clicks.values()].sort((x, y) => y.count - x.count || x.title.localeCompare(y.title)),
        otherClicks: a.otherClicks,
      };
    })
    // A line holding only clicks (its search was counted on an earlier day) still shows its clicks.
    .filter((l) => l.searches > 0 || l.clicks.length > 0 || l.otherClicks > 0);

  const searched = [...all].sort(
    (a, b) => b.searches - a.searches || b.lastAt.localeCompare(a.lastAt) || a.term.localeCompare(b.term),
  );
  const nobodyClicked = all.filter((l) => l.noClick > 0).sort(nobodyClickedOrder);
  const nothingFound = all
    .filter((l) => l.noResults > 0)
    .sort((a, b) => b.noResults - a.noResults || b.lastAt.localeCompare(a.lastAt) || a.term.localeCompare(b.term));

  return {
    from,
    to: today,
    totalSearches: all.reduce((s, l) => s + l.searches, 0),
    totalNoResults: all.reduce((s, l) => s + l.noResults, 0),
    totalNoClick: all.reduce((s, l) => s + l.noClick, 0),
    nobodyClicked,
    nothingFound,
    searched,
    fullDays: fullDays.sort(),
    daysWithData,
  };
}

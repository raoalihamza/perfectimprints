/**
 * SEARCH-400: the browser half of the search log. One function, `sendSearchLog`,
 * and it must never be noticed by the visitor:
 *
 *  - FIRE AND FORGET. It returns nothing and is never awaited. It hands the
 *    event to `navigator.sendBeacon`, which queues it in the browser and
 *    returns at once, and which still delivers when the click it follows
 *    navigates away. Where sendBeacon is missing it falls back to a `keepalive`
 *    fetch whose promise is dropped.
 *  - IT NEVER THROWS. Every step is inside one try/catch. A failure (no
 *    network, the route down, sessionStorage blocked in a private window, the
 *    server refusing) loses the record and nothing else.
 *  - THE SAME RULES AS THE SERVER RUN FIRST. A term the server would refuse
 *    (an email address, a phone number, a web address, profanity) is never
 *    sent at all, so it never leaves the visitor's browser.
 *  - ONE SEARCH COUNTS ONCE. A search for the same term from the same tab
 *    within 30 minutes (a refresh, Back, the dropdown left and reopened, Enter
 *    after looking at the dropdown) is sent as `searched: false`, which only
 *    adds what was clicked, or is not sent at all when nothing was clicked.
 *  - ITS FIRST CLICK COUNTS ONCE (SEARCH-401). The same per-tab record notes
 *    whether that search has had a click on a result yet, so the first click
 *    says `firstClick: true` and later ones do not: the panel counts searches
 *    that got a click, not clicks.
 */

import {
  SEARCH_LOG_DEDUPE_MS,
  SEARCH_LOG_LIMITS,
  SEARCH_LOG_ROUTE,
  cleanSearchTerm,
  searchTermKey,
  searchTermProblem,
  type SearchLogClickInput,
  type SearchLogKind,
} from './search-log';

const STORAGE_PREFIX = 'pi.searchLog.';

export interface SearchLogInput {
  term: string;
  kind: SearchLogKind;
  found: number;
  click?: SearchLogClickInput;
  /** SEARCH-401: the names of the first results the visitor was shown (at most 2). */
  shown?: string[];
}

interface TabRecord {
  /** When this tab last COUNTED a search for the term. */
  at: number;
  /** Whether a result of that counted search has been clicked (SEARCH-401). */
  clicked: boolean;
}

function readRecord(name: string): TabRecord | null {
  const raw = window.sessionStorage.getItem(name);
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<TabRecord>;
    if (typeof r.at === 'number' && Number.isFinite(r.at)) return { at: r.at, clicked: r.clicked === true };
  } catch {
    /* a malformed record reads as none */
  }
  return null;
}

/**
 * True when this tab has not counted a search for `key` in the last 30 minutes,
 * and marks it counted (with no click yet). Storage that cannot be read or
 * written (a private window, a blocked site-data setting) answers true:
 * counting a search twice is a smaller fault than losing it.
 */
function claimSearch(key: string, now: number): boolean {
  try {
    const name = `${STORAGE_PREFIX}${key}`;
    const last = readRecord(name);
    if (last && now - last.at < SEARCH_LOG_DEDUPE_MS) return false;
    window.sessionStorage.setItem(name, JSON.stringify({ at: now, clicked: false }));
    return true;
  } catch {
    return true;
  }
}

/**
 * SEARCH-401: true for the FIRST click on a result of the search this tab
 * counted for `key`, and marks it clicked; false for every later click on the
 * same search. This is what lets the panel count searches that got a click
 * (once each) rather than clicks. A click with no record (storage blocked, or
 * cleared) answers true, the same direction as `claimSearch`.
 */
function claimFirstClick(key: string, now: number): boolean {
  try {
    const name = `${STORAGE_PREFIX}${key}`;
    const last = readRecord(name);
    if (last?.clicked) return false;
    window.sessionStorage.setItem(name, JSON.stringify({ at: last?.at ?? now, clicked: true }));
    return true;
  } catch {
    return true;
  }
}

export function sendSearchLog(input: SearchLogInput): void {
  try {
    if (typeof window === 'undefined') return;
    const term = cleanSearchTerm(input.term);
    if (!term || searchTermProblem(term)) return;
    const key = searchTermKey(term);
    if (!key) return;
    const now = Date.now();
    const searched = input.kind === 'click' ? false : claimSearch(key, now);
    if (!searched && !input.click) return;
    // The search is claimed first, so a pick's click is that search's first click.
    const firstClick = input.click ? claimFirstClick(key, now) : false;
    const shown = (input.shown ?? []).filter((t) => typeof t === 'string' && t.trim()).slice(0, SEARCH_LOG_LIMITS.shownPerSearch);
    const body = JSON.stringify({
      term,
      kind: input.kind,
      found: Number.isFinite(input.found) ? Math.max(0, Math.floor(input.found)) : 0,
      searched,
      ...(input.click ? { click: input.click, firstClick } : {}),
      ...(shown.length ? { shown } : {}),
    });
    if (body.length > SEARCH_LOG_LIMITS.bodyMaxBytes) return;
    const nav = window.navigator;
    let queued = false;
    try {
      queued =
        typeof nav?.sendBeacon === 'function' &&
        nav.sendBeacon(SEARCH_LOG_ROUTE, new Blob([body], { type: 'application/json' }));
    } catch {
      queued = false; // a beacon that throws falls back to fetch below
    }
    if (queued) return;
    if (typeof window.fetch === 'function') {
      void window
        .fetch(SEARCH_LOG_ROUTE, {
          method: 'POST',
          body,
          headers: { 'content-type': 'application/json' },
          keepalive: true,
          credentials: 'same-origin',
        })
        .catch(() => {
          /* recording is best effort; the visitor never sees a failure */
        });
    }
  } catch {
    /* recording is best effort; the visitor never sees a failure */
  }
}

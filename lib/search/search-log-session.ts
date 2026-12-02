/**
 * SEARCH-400: when a search typed into the dropdown has ENDED, and what it
 * ended on. Pure, no browser objects, so the rules are tested without a DOM.
 *
 * The dropdown searches on every pause in typing, so "a search" is not every
 * query the box ever ran: typing "koozies" runs "ko", "koo", "kooz" on the way.
 * One search is one SESSION, and only its last answer counts:
 *
 *  - A session grows while the text only grows or shrinks at the end (typing,
 *    backspacing). The latest answer the dropdown SHOWED replaces the last.
 *  - It breaks when the box is emptied or its text is replaced by something
 *    that is neither an extension nor a shortening of what was there (select
 *    all and type, paste). The answer the old session last showed is what is
 *    recorded: that is "searched for fidget spinners, saw nothing, tried
 *    something else", the line Patrick is paying for.
 *  - It ends when the visitor leaves the dropdown without choosing: a click
 *    outside it, Escape, focus moving out of the search box, the tab being
 *    hidden or closed.
 *  - It is HANDED OFF, and records nothing here, when the visitor chooses: a
 *    suggestion (recorded as a pick, with what was clicked) or the results
 *    page (recorded by that page, with what that page found).
 *
 * Nothing is recorded for a query whose answer was never shown. "Shown" means
 * the search RETURNED its answer (`shown` is called with the results the
 * search gave back), never what happens to be on screen: the dropdown's
 * one-frame "No matches" flash before "Searching..." is a render state and can
 * never reach this module (SEARCH-401 checked and tested this).
 */

export interface ShownSearch {
  query: string;
  found: number;
  /** SEARCH-401: the names of the first results shown, in display order (at most 2). */
  titles?: string[];
}

export class SearchLogSession {
  private lastValue = '';
  private pending: ShownSearch | null = null;
  private ended = false;

  /** The box's text changed. Returns the search to record when the change starts a new one. */
  input(value: string): ShownSearch | null {
    const next = value.trim().toLowerCase();
    const prev = this.lastValue.trim().toLowerCase();
    this.lastValue = value;
    this.ended = false;
    const breaks = next === '' || !(next.startsWith(prev) || prev.startsWith(next));
    if (!breaks) return null;
    const out = this.pending;
    this.pending = null;
    return out;
  }

  /** The search returned `found` results for `query`. Ignored once the session ended. */
  shown(query: string, found: number, titles?: string[]): void {
    if (this.ended || !query.trim()) return;
    this.pending = { query: query.trim(), found, ...(titles && titles.length ? { titles: titles.slice(0, 2) } : {}) };
  }

  /**
   * The dropdown was opened again on an answer it already holds (the visitor
   * left, then came back to the same text). The answer counts again, and the
   * 30 minute de-duplication in the sender keeps it from counting twice.
   */
  resume(query: string, found: number, titles?: string[]): void {
    this.ended = false;
    this.shown(query, found, titles);
  }

  /** The visitor left without choosing. Returns the search to record, once. */
  end(): ShownSearch | null {
    const out = this.pending;
    this.pending = null;
    this.ended = true;
    return out;
  }

  /** The visitor chose something; whoever records the choice records the search. */
  handOff(): void {
    this.pending = null;
    this.ended = true;
  }

  /** For tests: what would be recorded now. */
  peek(): ShownSearch | null {
    return this.pending;
  }
}

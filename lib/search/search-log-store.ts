/**
 * SEARCH-400: writing one search into its day document.
 *
 * READ, FOLD, WRITE WITH A REVISION GUARD (the quote numbering / daily AI cap
 * pattern): read the day document and its `_rev`, fold the event in with the
 * pure `applySearchEvent` (where every ceiling lives), and commit with
 * `ifRevisionId`, so two searches arriving at once cannot overwrite each other.
 * A conflict is retried with fresh state a bounded number of times.
 *
 * NEVER THROWS. Every outcome is a value the route turns into a quiet answer.
 *
 * WHY A FULL DAY IS ALSO REMEMBERED IN MEMORY. Once a serverless instance has
 * seen today's document marked full it stops asking Sanity for the rest of
 * that day, so a flood after the ceiling costs no Sanity requests at all from
 * that instance (other instances learn it with one read each).
 *
 * Client-agnostic like lib/ai/daily-usage-cap.ts: the route passes the server
 * write client, the tests a fake with real conflict semantics.
 */

import {
  applySearchEvent,
  emptySearchLogDay,
  normalizeSearchLogDay,
  searchLogDayId,
  searchLogDayKey,
  type SearchLogEvent,
  type SearchLogSite,
} from './search-log';

const MAX_ATTEMPTS = 3;

/** The minimal Sanity client surface this needs. */
export interface SearchLogStoreClient {
  getDocument(id: string): Promise<Record<string, unknown> | undefined | null>;
  createIfNotExists(doc: { _id: string; _type: string } & Record<string, unknown>): Promise<unknown>;
  patch(id: string): {
    ifRevisionId(rev: string): {
      set(attrs: Record<string, unknown>): { commit(): Promise<unknown> };
    };
  };
}

export type RecordOutcome =
  | { recorded: true; full: boolean }
  | { recorded: false; reason: 'daily-limit' | 'term-limit' | 'unavailable' };

/** Day documents this instance has already seen full. Keyed by document id. */
const fullDays = new Set<string>();

/** For tests: forget what this instance remembered. */
export function resetSearchLogMemory(): void {
  fullDays.clear();
}

function pause(attempt: number): Promise<void> {
  const ms = 60 * attempt + Math.floor(Math.random() * 120);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function recordSearchEvent(
  client: SearchLogStoreClient,
  site: SearchLogSite,
  key: string,
  event: SearchLogEvent,
  now: Date = new Date(),
): Promise<RecordOutcome> {
  const day = searchLogDayKey(now);
  const id = searchLogDayId(site, day);
  if (fullDays.has(id)) return { recorded: false, reason: 'daily-limit' };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      let raw = await client.getDocument(id);
      if (!raw) {
        await client.createIfNotExists({ ...emptySearchLogDay(site, day) });
        raw = await client.getDocument(id);
      }
      const current = normalizeSearchLogDay(raw, site, day);
      if (!current._rev) {
        await pause(attempt);
        continue;
      }
      const result = applySearchEvent(current, key, event, now);
      if (result.recorded === false) {
        if (result.reason === 'daily-limit') fullDays.add(id);
        return { recorded: false, reason: result.reason };
      }
      const next = result.day;
      await client
        .patch(id)
        .ifRevisionId(current._rev)
        .set({
          events: next.events,
          full: next.full,
          ...(next.fullAt ? { fullAt: next.fullAt } : {}),
          terms: next.terms,
        })
        .commit();
      if (next.full) fullDays.add(id);
      return { recorded: true, full: next.full };
    } catch {
      // A revision conflict (another search won the race) or a transient API
      // error: try again with fresh state. A failed commit wrote nothing.
      await pause(attempt);
    }
  }
  return { recorded: false, reason: 'unavailable' };
}

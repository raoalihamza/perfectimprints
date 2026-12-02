import { beforeEach, describe, expect, it } from 'vitest';

import { SEARCH_LOG_LIMITS, searchTermKey, type SearchLogEvent } from './search-log';
import { recordSearchEvent, resetSearchLogMemory, type SearchLogStoreClient } from './search-log-store';

const NOW = new Date('2026-12-02T15:00:00.000Z');
const ID = 'searchLog.production.2026-12-02';

/** A fake Sanity with real revision semantics: a stale ifRevisionId is refused. */
function fakeSanity() {
  const docs = new Map<string, Record<string, unknown>>();
  let rev = 0;
  const calls = { get: 0, create: 0, commit: 0, conflicts: 0 };
  let failNext = 0;
  const client: SearchLogStoreClient = {
    async getDocument(id) {
      calls.get++;
      const d = docs.get(id);
      return d ? JSON.parse(JSON.stringify(d)) : undefined;
    },
    async createIfNotExists(doc) {
      calls.create++;
      if (!docs.has(doc._id)) docs.set(doc._id, { ...doc, _rev: `r${++rev}` });
      return docs.get(doc._id);
    },
    patch(id) {
      return {
        ifRevisionId(expected) {
          return {
            set(attrs) {
              return {
                async commit() {
                  calls.commit++;
                  if (failNext > 0) {
                    failNext--;
                    throw new Error('network');
                  }
                  const d = docs.get(id);
                  if (!d || d._rev !== expected) {
                    calls.conflicts++;
                    throw new Error('revision mismatch');
                  }
                  docs.set(id, { ...d, ...JSON.parse(JSON.stringify(attrs)), _rev: `r${++rev}` });
                  return docs.get(id);
                },
              };
            },
          };
        },
      };
    },
  };
  return { client, docs, calls, failNextCommits: (n: number) => (failNext = n) };
}

const ev = (term: string, o: Partial<SearchLogEvent> = {}): SearchLogEvent => ({ term, kind: 'typed', found: 0, searched: true, ...o });
const rec = (c: SearchLogStoreClient, term: string, o: Partial<SearchLogEvent> = {}) =>
  recordSearchEvent(c, 'production', searchTermKey(term), ev(term, o), NOW);

beforeEach(() => resetSearchLogMemory());

describe('writing a search into its day', () => {
  it('creates the day and records the search: one read and one write when the day exists', async () => {
    const s = fakeSanity();
    expect(await rec(s.client, 'koozies')).toEqual({ recorded: true, full: false });
    const before = { ...s.calls };
    expect(await rec(s.client, 'pens', { found: 9 })).toEqual({ recorded: true, full: false });
    expect(s.calls.get - before.get).toBe(1);
    expect(s.calls.commit - before.commit).toBe(1);
    const day = s.docs.get(ID)!;
    expect(day).toMatchObject({ _type: 'searchLogDay', site: 'production', day: '2026-12-02', events: 2, full: false });
  });

  it('two searches at once both count (the revision guard retries the loser)', async () => {
    const s = fakeSanity();
    await rec(s.client, 'warmup');
    const [a, b] = await Promise.all([rec(s.client, 'koozies'), rec(s.client, 'koozies')]);
    expect(a.recorded && b.recorded).toBe(true);
    const terms = s.docs.get(ID)!.terms as Array<{ key: string; searches: number }>;
    expect(terms.find((t) => t.key === searchTermKey('koozies'))!.searches).toBe(2);
    expect(s.docs.get(ID)!.events).toBe(3);
    expect(s.calls.conflicts).toBeGreaterThan(0);
  });

  it('the ceiling: the 300th event marks the day full and nothing more is asked of Sanity', async () => {
    const s = fakeSanity();
    await rec(s.client, 'warmup');
    s.docs.set(ID, { ...s.docs.get(ID)!, events: SEARCH_LOG_LIMITS.eventsPerDay - 1 });
    expect(await rec(s.client, 'pens')).toEqual({ recorded: true, full: true });
    const before = { ...s.calls };
    for (let i = 0; i < 50; i++) expect(await rec(s.client, `flood ${i}`)).toEqual({ recorded: false, reason: 'daily-limit' });
    expect(s.calls).toEqual(before); // zero Sanity requests after the ceiling, on this instance
    expect(s.docs.get(ID)!.events).toBe(SEARCH_LOG_LIMITS.eventsPerDay);
  });

  it('another instance learns the day is full with one read and no write', async () => {
    const s = fakeSanity();
    await rec(s.client, 'warmup');
    s.docs.set(ID, { ...s.docs.get(ID)!, events: SEARCH_LOG_LIMITS.eventsPerDay, full: true });
    resetSearchLogMemory(); // a fresh instance
    const before = { ...s.calls };
    expect(await rec(s.client, 'pens')).toEqual({ recorded: false, reason: 'daily-limit' });
    expect(s.calls.get - before.get).toBe(1);
    expect(s.calls.commit - before.commit).toBe(0);
  });

  it('Sanity failing loses the record quietly and never throws', async () => {
    const s = fakeSanity();
    await rec(s.client, 'warmup');
    s.failNextCommits(10);
    expect(await rec(s.client, 'pens')).toEqual({ recorded: false, reason: 'unavailable' });
    const broken: SearchLogStoreClient = {
      getDocument: async () => {
        throw new Error('down');
      },
      createIfNotExists: async () => {
        throw new Error('down');
      },
      patch: () => {
        throw new Error('down');
      },
    };
    await expect(rec(broken, 'pens')).resolves.toEqual({ recorded: false, reason: 'unavailable' });
  });

  it('writes only the day document of its own site', async () => {
    const s = fakeSanity();
    await recordSearchEvent(s.client, 'staging', searchTermKey('pens'), ev('pens'), NOW);
    expect([...s.docs.keys()]).toEqual(['searchLog.staging.2026-12-02']);
  });
});

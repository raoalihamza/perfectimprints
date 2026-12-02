import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  rev: 0,
  requests: 0,
  down: false,
  noClient: false,
}));

vi.mock('@/lib/sanity/write-client', () => ({
  getSanityWriteClient: () =>
    m.noClient
      ? null
      : {
          async getDocument(id: string) {
            m.requests++;
            if (m.down) throw new Error('down');
            const d = m.docs.get(id);
            return d ? JSON.parse(JSON.stringify(d)) : undefined;
          },
          async createIfNotExists(doc: { _id: string }) {
            m.requests++;
            if (m.down) throw new Error('down');
            if (!m.docs.has(doc._id)) m.docs.set(doc._id, { ...doc, _rev: `r${++m.rev}` });
          },
          patch(id: string) {
            return {
              ifRevisionId(rev: string) {
                return {
                  set(attrs: Record<string, unknown>) {
                    return {
                      async commit() {
                        m.requests++;
                        if (m.down) throw new Error('down');
                        const d = m.docs.get(id);
                        if (!d || d._rev !== rev) throw new Error('mismatch');
                        m.docs.set(id, { ...d, ...JSON.parse(JSON.stringify(attrs)), _rev: `r${++m.rev}` });
                      },
                    };
                  },
                };
              },
            };
          },
        },
}));

import { SEARCH_LOG_LIMITS } from '@/lib/search/search-log';
import { resetSearchLogMemory } from '@/lib/search/search-log-store';
import { POST } from './route';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
let ipSeq = 0;

function req(body: unknown, h: Record<string, string> = {}): Request {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('https://www.perfectimprints.com/api/search-log', {
    method: 'POST',
    body: text,
    headers: {
      host: 'www.perfectimprints.com',
      'user-agent': CHROME,
      'content-type': 'application/json',
      'x-forwarded-for': `10.0.0.${++ipSeq}`,
      ...h,
    },
  });
}

async function send(body: unknown, h?: Record<string, string>) {
  const res = await POST(req(body, h));
  expect(res.status).toBe(200);
  return (await res.json()) as { recorded: boolean; reason?: string };
}

const TODAY_ID = () => `searchLog.production.${new Date().toISOString().slice(0, 10)}`;
const ok = { term: 'fidget spinners', kind: 'typed', found: 0, searched: true };

beforeEach(() => {
  m.docs.clear();
  m.requests = 0;
  m.down = false;
  m.noClient = false;
  resetSearchLogMemory();
});
afterEach(() => vi.restoreAllMocks());

describe('POST /api/search-log', () => {
  it('records a search that found nothing, once', async () => {
    expect(await send(ok)).toEqual({ recorded: true });
    const day = m.docs.get(TODAY_ID())!;
    expect(day.events).toBe(1);
    expect(day.terms).toEqual([expect.objectContaining({ searches: 1, noResults: 1 })]);
  });

  it('SEARCH-401: what the search showed and its first click reach the day document', async () => {
    await send({ term: 'neon signs', kind: 'typed', found: 25, searched: true, shown: ['Champagne Glasses', 'Wine Tote'] });
    await send({
      term: 'neon signs',
      kind: 'pick',
      found: 25,
      searched: true,
      firstClick: true,
      click: { type: 'product', title: 'Neon Sign', url: 'https://patrickblack.geiger.com/p/neon-1' },
    });
    const t = (m.docs.get(TODAY_ID())!.terms as Array<Record<string, unknown>>)[0];
    expect(t).toMatchObject({ searches: 2, clickedSearches: 1, lastShown: ['Champagne Glasses', 'Wine Tote'] });
  });

  it('every refusal is a quiet 200 and costs Sanity nothing', async () => {
    const cases: Array<[unknown, Record<string, string> | undefined, string]> = [
      [ok, { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, 'not-a-browser'],
      [ok, { 'user-agent': 'curl/8.4.0' }, 'not-a-browser'],
      [ok, { host: 'localhost:3000' }, 'not-recorded-here'],
      [ok, { host: 'staging-perfectimprints.vercel.app' }, 'not-recorded-here'],
      [ok, { origin: 'https://evil.example' }, 'other-site'],
      [ok, { 'sec-fetch-site': 'cross-site' }, 'other-site'],
      ['not json', undefined, 'not-json'],
      [{ ...ok, term: 'x'.repeat(SEARCH_LOG_LIMITS.bodyMaxBytes + 10) }, undefined, 'too-large'],
      [{ ...ok, term: 'jane@example.com' }, undefined, 'email'],
      [{ ...ok, term: '850 200 4020' }, undefined, 'phone'],
      [{ ...ok, kind: 'drop table' }, undefined, 'kind'],
    ];
    for (const [body, h, reason] of cases) {
      expect(await send(body, h), reason).toEqual({ recorded: false, reason });
    }
    expect(m.requests).toBe(0);
  });

  it('a staging search goes to the staging day, never the live one', async () => {
    expect(await send(ok, { host: 'dev.perfectimprints.com', origin: 'https://dev.perfectimprints.com' })).toEqual({ recorded: true });
    expect([...m.docs.keys()]).toEqual([TODAY_ID().replace('production', 'staging')]);
  });

  it('the ceiling: past it every request answers quietly and the dataset stops growing', async () => {
    await send(ok);
    const day = m.docs.get(TODAY_ID())!;
    m.docs.set(TODAY_ID(), { ...day, events: SEARCH_LOG_LIMITS.eventsPerDay - 1 });
    expect(await send({ ...ok, term: 'one more' })).toEqual({ recorded: true });
    const after = JSON.stringify(m.docs.get(TODAY_ID()));
    const requests = m.requests;
    for (let i = 0; i < 20; i++) expect(await send({ ...ok, term: `flood ${i}` })).toEqual({ recorded: false, reason: 'daily-limit' });
    expect(JSON.stringify(m.docs.get(TODAY_ID()))).toBe(after);
    expect(m.requests).toBe(requests);
  });

  it('one visitor is held to 30 events in 10 minutes', async () => {
    const h = { 'x-forwarded-for': '203.0.113.7' };
    const answers = [];
    for (let i = 0; i < 32; i++) answers.push(await send({ ...ok, term: `term ${i}` }, h));
    expect(answers.slice(0, 30).every((a) => a.recorded)).toBe(true);
    expect(answers.slice(30)).toEqual([
      { recorded: false, reason: 'rate-limited' },
      { recorded: false, reason: 'rate-limited' },
    ]);
  });

  it('Sanity down or not configured: still a quiet 200, and the term is never logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    m.down = true;
    expect(await send({ ...ok, term: 'secret project name' })).toEqual({ recorded: false, reason: 'unavailable' });
    m.down = false;
    m.noClient = true;
    expect(await send({ ...ok, term: 'secret project name' })).toEqual({ recorded: false, reason: 'unavailable' });
    for (const call of warn.mock.calls) expect(String(call.join(' '))).not.toContain('secret project');
  });
});

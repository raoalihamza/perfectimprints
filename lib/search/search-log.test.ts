import { describe, expect, it } from 'vitest';

import {
  SEARCH_LOG_LIMITS,
  applySearchEvent,
  cleanClickUrl,
  cleanSearchTerm,
  emptySearchLogDay,
  foldSearchWord,
  isLikelyBot,
  isSameSiteRequest,
  readSearchLogPayload,
  searchLogDayId,
  searchLogSiteForHost,
  searchTermKey,
  searchTermProblem,
  type SearchLogDay,
  type SearchLogEvent,
} from './search-log';

const NOW = new Date('2026-12-02T15:00:00.000Z');

function headers(map: Record<string, string>) {
  return { get: (name: string) => map[name.toLowerCase()] ?? null };
}

describe('the term: what may be stored', () => {
  it('keeps the term as typed, only tidied', () => {
    expect(cleanSearchTerm('  Custom   Koozies \n')).toBe('Custom Koozies');
    expect(cleanSearchTerm(`koo${String.fromCharCode(0x200b)}zies`)).toBe('koozies');
    expect(cleanSearchTerm(42)).toBeNull();
    expect(cleanSearchTerm('   ')).toBeNull();
  });

  it('accepts ordinary searches, item numbers included', () => {
    for (const t of ['koozies', 'custom tote bags', 'Yeti', '501014 90A', 'pens', "men's polos", 't-shirts', 'ok']) {
      expect(searchTermProblem(t), t).toBeNull();
    }
  });

  it('drops personal data and spam whole', () => {
    expect(searchTermProblem('jane.doe@example.com')).toBe('email');
    expect(searchTermProblem('call me at jane@acme.co please')).toBe('email');
    expect(searchTermProblem('850-200-4020')).toBe('phone');
    expect(searchTermProblem('(800) 773-9472')).toBe('phone');
    expect(searchTermProblem('+1 850 200 4020 pens')).toBe('phone');
    expect(searchTermProblem('4111 1111 1111 1111')).toBe('phone');
    expect(searchTermProblem('https://spam.example/x')).toBe('link');
    expect(searchTermProblem('www.cheap-stuff.com')).toBe('link');
    expect(searchTermProblem('buy pens at pens.com')).toBe('link');
    expect(searchTermProblem('<script>alert(1)</script>')).toBe('markup');
    expect(searchTermProblem('fuck this')).toBe('rude');
    expect(searchTermProblem('aaaaaaaaaa')).toBe('mashing');
  });

  it('does not mistake real searches for rude words or phone numbers', () => {
    expect(searchTermProblem('Sussex mugs')).toBeNull();
    expect(searchTermProblem('scunthorpe united scarves')).toBeNull();
    expect(searchTermProblem('cocktail shakers')).toBeNull();
    expect(searchTermProblem('2026 calendars')).toBeNull();
    expect(searchTermProblem('501014 90A')).toBeNull();
  });

  it('enforces the length and word limits', () => {
    expect(searchTermProblem('a')).toBe('too-short');
    expect(searchTermProblem('x'.repeat(5) + ' ' + 'pen '.repeat(20).trim())).toBe('too-long');
    expect(searchTermProblem('one two three four five six seven eight nine ten eleven')).toBe('too-many-words');
    expect(searchTermProblem('---')).toBe('no-letters');
    expect(searchTermProblem('p'.repeat(SEARCH_LOG_LIMITS.termMaxChars))).toBe('mashing');
  });
});

describe('the merge key: which searches are one line', () => {
  it('koozies, Koozie and KOOZIES are one line', () => {
    const k = searchTermKey('koozies');
    expect(searchTermKey('Koozie')).toBe(k);
    expect(searchTermKey('KOOZIES')).toBe(k);
    expect(searchTermKey(' koozies ')).toBe(k);
  });

  it('folds the common plurals and spacing', () => {
    expect(searchTermKey('t-shirts')).toBe(searchTermKey('t shirt'));
    expect(searchTermKey('tshirts')).toBe(searchTermKey('t-shirt'));
    expect(searchTermKey('tote bags')).toBe(searchTermKey('totebag'));
    expect(searchTermKey('Glasses')).toBe(searchTermKey('glass'));
    expect(searchTermKey('lunch boxes')).toBe(searchTermKey('lunch box'));
    expect(searchTermKey('beanies')).toBe(searchTermKey('beanie'));
    expect(searchTermKey('batteries')).toBe(searchTermKey('battery'));
    expect(searchTermKey("Men's Polos")).toBe(searchTermKey('mens polo'));
    expect(searchTermKey('pies')).toBe(searchTermKey('pie'));
  });

  it('keeps word order, spelling variants and item numbers apart', () => {
    expect(searchTermKey('custom tote bags')).not.toBe(searchTermKey('tote bags custom'));
    expect(searchTermKey('koozie')).not.toBe(searchTermKey('coozie'));
    expect(searchTermKey('501014 90A')).toBe('50101490a');
    expect(foldSearchWord('bus')).toBe('bus');
    expect(foldSearchWord('glass')).toBe('glass');
  });
});

describe('the payload the route reads', () => {
  const base = { term: 'koozies', kind: 'typed', found: 0, searched: true };

  it('reads a valid event', () => {
    const r = readSearchLogPayload(base);
    expect(r).toMatchObject({ ok: true, key: searchTermKey('koozies'), event: { term: 'koozies', kind: 'typed', found: 0, searched: true } });
  });

  it('refuses anything malformed', () => {
    expect(readSearchLogPayload(null)).toMatchObject({ ok: false });
    expect(readSearchLogPayload([])).toMatchObject({ ok: false });
    expect(readSearchLogPayload({ ...base, kind: 'delete' })).toMatchObject({ ok: false, reason: 'kind' });
    expect(readSearchLogPayload({ ...base, found: -1 })).toMatchObject({ ok: false, reason: 'found' });
    expect(readSearchLogPayload({ ...base, found: '3' })).toMatchObject({ ok: false, reason: 'found' });
    expect(readSearchLogPayload({ ...base, term: 'me@x.com' })).toMatchObject({ ok: false, reason: 'email' });
  });

  it('a click never counts as a search, and needs something clicked', () => {
    expect(readSearchLogPayload({ ...base, kind: 'click', searched: true })).toMatchObject({ ok: false, reason: 'nothing-to-record' });
    const r = readSearchLogPayload({ ...base, kind: 'click', click: { type: 'product', title: 'Foam Koozie', url: 'https://patrickblack.geiger.com/p/x' } });
    expect(r).toMatchObject({ ok: true, event: { searched: false } });
  });

  it('keeps only the site own paths and Geiger addresses as click links', () => {
    expect(cleanClickUrl('/cat/koozies')).toBe('/cat/koozies');
    expect(cleanClickUrl('https://patrickblack.geiger.com/p/foam-501003')).toBe('https://patrickblack.geiger.com/p/foam-501003');
    expect(cleanClickUrl('https://www.geiger.com/p/x')).toBe('https://www.geiger.com/p/x');
    expect(cleanClickUrl('https://evil.example/x')).toBeNull();
    expect(cleanClickUrl('https://geiger.com.evil.example/x')).toBeNull();
    expect(cleanClickUrl('//evil.example/x')).toBeNull();
    expect(cleanClickUrl('javascript:alert(1)')).toBeNull();
    const r = readSearchLogPayload({ ...base, kind: 'pick', click: { type: 'product', title: 'Foam Koozie', url: 'https://evil.example' } });
    expect(r).toMatchObject({ ok: true, event: { click: { title: 'Foam Koozie', url: '' } } });
  });
});

describe('who and where records', () => {
  it('only the live and staging hosts record', () => {
    expect(searchLogSiteForHost('www.perfectimprints.com')).toBe('production');
    expect(searchLogSiteForHost('WWW.perfectimprints.com:443')).toBe('production');
    expect(searchLogSiteForHost('dev.perfectimprints.com')).toBe('staging');
    expect(searchLogSiteForHost('localhost:3000')).toBeNull();
    expect(searchLogSiteForHost('staging-perfectimprints.vercel.app')).toBeNull();
    expect(searchLogSiteForHost('perfectimprints.com')).toBeNull();
    expect(searchLogSiteForHost(null)).toBeNull();
  });

  it('crawlers and scripts do not record; ordinary browsers do', () => {
    expect(isLikelyBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
    expect(isLikelyBot('Mozilla/5.0 (compatible; bingbot/2.0)')).toBe(true);
    expect(isLikelyBot('Mozilla/5.0 (compatible;PetalBot;+https://webmaster.petalsearch.com/site/petalbot)')).toBe(true);
    expect(isLikelyBot('curl/8.4.0')).toBe(true);
    expect(isLikelyBot('python-requests/2.31')).toBe(true);
    expect(isLikelyBot('Mozilla/5.0 HeadlessChrome/120.0')).toBe(true);
    expect(isLikelyBot('')).toBe(true);
    expect(isLikelyBot(null)).toBe(true);
    expect(isLikelyBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(false);
    expect(isLikelyBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe(false);
    expect(isLikelyBot('Mozilla/5.0 (Linux; Android 9; CUBOT X20 PRO) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36')).toBe(false);
  });

  it('a request from another site is refused', () => {
    expect(isSameSiteRequest(headers({ origin: 'https://www.perfectimprints.com', 'sec-fetch-site': 'same-origin' }), 'production')).toBe(true);
    expect(isSameSiteRequest(headers({}), 'production')).toBe(true);
    expect(isSameSiteRequest(headers({ origin: 'https://evil.example' }), 'production')).toBe(false);
    expect(isSameSiteRequest(headers({ 'sec-fetch-site': 'cross-site' }), 'production')).toBe(false);
    expect(isSameSiteRequest(headers({ origin: 'https://dev.perfectimprints.com' }), 'production')).toBe(false);
  });

  it('a day is one dotted document per site', () => {
    expect(searchLogDayId('production', '2026-12-02')).toBe('searchLog.production.2026-12-02');
    expect(searchLogDayId('staging', '2026-12-02')).toBe('searchLog.staging.2026-12-02');
  });
});

describe('folding an event into the day', () => {
  const ev = (o: Partial<SearchLogEvent> = {}): SearchLogEvent => ({ term: 'koozies', kind: 'typed', found: 0, searched: true, ...o });
  const day = () => emptySearchLogDay('production', '2026-12-02');

  function apply(d: SearchLogDay, e: SearchLogEvent): SearchLogDay {
    const r = applySearchEvent(d, searchTermKey(e.term), e, NOW);
    if (r.recorded === false) throw new Error(r.reason);
    return r.day;
  }

  it('counts a search, a no-result search and the spelling', () => {
    let d = apply(day(), ev());
    d = apply(d, ev({ term: 'Koozie', found: 12 }));
    expect(d.events).toBe(2);
    expect(d.terms).toHaveLength(1);
    expect(d.terms[0]).toMatchObject({ searches: 2, noResults: 1 });
    expect(d.terms[0].spellings.map((s) => [s.text, s.count])).toEqual([
      ['koozies', 1],
      ['Koozie', 1],
    ]);
  });

  it('a click adds what was clicked without counting a search', () => {
    let d = apply(day(), ev({ found: 4 }));
    d = apply(d, ev({ kind: 'click', searched: false, click: { type: 'product', title: 'Foam Koozie', url: '/p/1' } }));
    d = apply(d, ev({ kind: 'click', searched: false, click: { type: 'product', title: 'Foam Koozie', url: '/p/1' } }));
    expect(d.terms[0].searches).toBe(1);
    expect(d.terms[0].clicks).toEqual([expect.objectContaining({ title: 'Foam Koozie', count: 2 })]);
  });

  it('never mutates the day it was given', () => {
    const d0 = day();
    const before = JSON.stringify(d0);
    apply(d0, ev());
    expect(JSON.stringify(d0)).toBe(before);
  });

  it('the event that reaches the daily ceiling marks the day full; the next is refused', () => {
    let d: SearchLogDay = { ...day(), events: SEARCH_LOG_LIMITS.eventsPerDay - 1 };
    d = apply(d, ev());
    expect(d.full).toBe(true);
    expect(d.fullAt).toBe(NOW.toISOString());
    expect(applySearchEvent(d, 'x', ev({ term: 'x pens' }), NOW)).toEqual({ recorded: false, reason: 'daily-limit' });
  });

  it('a new term past the term ceiling is dropped; a known term still counts', () => {
    let d = day();
    for (let i = 0; i < SEARCH_LOG_LIMITS.termsPerDay; i++) d = apply(d, ev({ term: `item ${i}` }));
    expect(applySearchEvent(d, searchTermKey('brand new'), ev({ term: 'brand new' }), NOW)).toEqual({ recorded: false, reason: 'term-limit' });
    const again = applySearchEvent(d, searchTermKey('item 3'), ev({ term: 'item 3' }), NOW);
    expect(again.recorded).toBe(true);
  });

  it('spellings and clicks per term are capped; extra clicks are counted, not named', () => {
    let d = day();
    for (let i = 0; i < 9; i++) d = apply(d, ev({ term: i % 2 ? 'KOOZIES' : `koozies${' '.repeat(0)}`, found: 1 }));
    for (let i = 0; i < 8; i++) d = apply(d, ev({ kind: 'click', searched: false, click: { type: 'product', title: `K${i}`, url: `/p/${i}` } }));
    const t = d.terms[0];
    expect(t.spellings.length).toBeLessThanOrEqual(SEARCH_LOG_LIMITS.spellingsPerTerm);
    expect(t.clicks).toHaveLength(SEARCH_LOG_LIMITS.clicksPerTerm);
    expect(t.otherClicks).toBe(3);
    expect(new Set(t.clicks.map((c) => c._key)).size).toBe(t.clicks.length);
  });
});

describe('SEARCH-401: a search that got a click, and what a search showed', () => {
  const base = { term: 'koozies', kind: 'pick', found: 3, searched: true, click: { type: 'category', title: 'Koozies', url: '/cat/koozies' } };

  it('reads firstClick only with a click, and keeps at most two clean result names', () => {
    expect(readSearchLogPayload({ ...base, firstClick: true })).toMatchObject({ ok: true, event: { firstClick: true } });
    const noClick = readSearchLogPayload({ term: 'koozies', kind: 'typed', found: 3, searched: true, firstClick: true });
    expect(noClick.ok && noClick.event).not.toHaveProperty('firstClick');
    const shown = readSearchLogPayload({
      term: 'neon signs',
      kind: 'typed',
      found: 25,
      searched: true,
      shown: ['Champagne Glasses', 'https://spam.example', 'Third One'],
    });
    expect(shown).toMatchObject({ ok: true, event: { shown: ['Champagne Glasses'] } });
    const junk = readSearchLogPayload({ term: 'neon signs', kind: 'typed', found: 25, searched: true, shown: 'not a list' });
    expect(junk.ok && junk.event).not.toHaveProperty('shown');
    const long = readSearchLogPayload({ term: 'neon signs', kind: 'typed', found: 2, searched: true, shown: ['x'.repeat(300)] });
    expect(long.ok && long.event.shown?.[0].length).toBe(SEARCH_LOG_LIMITS.titleMaxChars);
  });

  it('a search counts as clicked once, however many clicks follow', () => {
    let d = emptySearchLogDay('production', '2026-12-02');
    const fold = (e: SearchLogEvent) => {
      const r = applySearchEvent(d, searchTermKey(e.term), e, NOW);
      if (r.recorded === false) throw new Error(r.reason);
      d = r.day;
    };
    const click = { type: 'product' as const, title: 'Foam Koozie', url: '/p/1' };
    fold({ term: 'koozies', kind: 'enter', found: 4, searched: true, shown: ['Foam Koozie', 'Neoprene Koozie'] });
    fold({ term: 'koozies', kind: 'click', found: 4, searched: false, click, firstClick: true });
    fold({ term: 'koozies', kind: 'click', found: 4, searched: false, click: { ...click, title: 'Other' }, firstClick: false });
    fold({ term: 'koozies', kind: 'typed', found: 4, searched: true, shown: ['Neoprene Koozie'] }); // a second visitor, no click
    const t = d.terms[0];
    expect(t).toMatchObject({ searches: 2, clickedSearches: 1, lastShown: ['Neoprene Koozie'] });
    expect(t.clicks.reduce((s, c) => s + c.count, 0)).toBe(2); // two clicks, one clicked search
  });
});

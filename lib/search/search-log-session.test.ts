import { describe, expect, it } from 'vitest';

import { SearchLogSession } from './search-log-session';

/** Type a word letter by letter, the dropdown answering each prefix. */
function typeOut(s: SearchLogSession, word: string, answer: (q: string) => number) {
  const out: unknown[] = [];
  for (let i = 1; i <= word.length; i++) {
    const v = word.slice(0, i);
    const rec = s.input(v);
    if (rec) out.push(rec);
    s.shown(v, answer(v));
  }
  return out;
}

describe('one search is one session', () => {
  it('typing a word letter by letter records nothing until it ends, then only the last answer', () => {
    const s = new SearchLogSession();
    expect(typeOut(s, 'koozies', () => 7)).toEqual([]);
    expect(s.end()).toEqual({ query: 'koozies', found: 7 });
    expect(s.end()).toBeNull(); // once
  });

  it('backspacing and retyping is the same session', () => {
    const s = new SearchLogSession();
    typeOut(s, 'kooze', () => 0);
    expect(s.input('kooz')).toBeNull();
    s.shown('kooz', 3);
    expect(s.input('koozi')).toBeNull();
    s.shown('koozie', 9);
    expect(s.end()).toEqual({ query: 'koozie', found: 9 });
  });

  it('emptying the box records what the last search found, then starts again', () => {
    const s = new SearchLogSession();
    typeOut(s, 'fidget spinners', (q) => (q.length > 8 ? 0 : 2));
    expect(s.input('')).toEqual({ query: 'fidget spinners', found: 0 });
    typeOut(s, 'toys', () => 30);
    expect(s.end()).toEqual({ query: 'toys', found: 30 });
  });

  it('replacing the text (select all and type, paste) records the old search', () => {
    const s = new SearchLogSession();
    typeOut(s, 'fidget spinners', () => 0);
    expect(s.input('t')).toEqual({ query: 'fidget spinners', found: 0 });
  });

  it('choosing something hands the search off and records nothing here', () => {
    const s = new SearchLogSession();
    typeOut(s, 'pens', () => 50);
    s.handOff();
    expect(s.end()).toBeNull();
  });

  it('an answer that arrives after the visitor left is not recorded', () => {
    const s = new SearchLogSession();
    s.input('pens');
    expect(s.end()).toBeNull();
    s.shown('pens', 50);
    expect(s.end()).toBeNull();
  });

  it('reopening the dropdown on the same answer counts it again (the sender dedupes)', () => {
    const s = new SearchLogSession();
    typeOut(s, 'pens', () => 50);
    expect(s.end()).toEqual({ query: 'pens', found: 50 });
    s.resume('pens', 50);
    expect(s.end()).toEqual({ query: 'pens', found: 50 });
  });

  it('a query whose answer was never shown records nothing', () => {
    const s = new SearchLogSession();
    s.input('p');
    s.input('pe');
    expect(s.input('')).toBeNull();
    expect(s.end()).toBeNull();
  });
});

describe('SEARCH-401: what the search showed travels with it', () => {
  it('the last answer carries its first result names, at most two', () => {
    const s = new SearchLogSession();
    s.input('neon signs');
    s.shown('neon signs', 25, ['Champagne Glasses', 'Wine Tote', 'Third']);
    expect(s.end()).toEqual({ query: 'neon signs', found: 25, titles: ['Champagne Glasses', 'Wine Tote'] });
  });

  it('an answer with no names carries none', () => {
    const s = new SearchLogSession();
    s.input('zzz');
    s.shown('zzz', 0, []);
    expect(s.end()).toEqual({ query: 'zzz', found: 0 });
  });
});

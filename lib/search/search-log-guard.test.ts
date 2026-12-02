/**
 * SEARCH-400 structural guards: the promises the search log makes that a
 * future edit could quietly break.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
/** Source without comments, so a comment that names a forbidden thing does not trip a guard. */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*\/\//.test(l))
    .join('\n');

const CLIENT_SIDE = [
  'components/forms/SearchBox.tsx',
  'components/search/useSearchLog.ts',
  'components/search/SearchLogScope.tsx',
  'lib/search/search-log-client.ts',
  'lib/search/search-log-session.ts',
  'lib/search/search-log.ts',
];

describe('SEARCH-400 guards', () => {
  it('nothing the search box or the results page runs reads the URL during render (the M-SEO5 lesson: /cat stays static)', () => {
    for (const f of CLIENT_SIDE) expect(code(f), f).not.toMatch(/useSearchParams/);
  });

  it('the recording is never awaited by the search: the sender returns nothing and nothing awaits it', () => {
    expect(code('lib/search/search-log-client.ts')).toMatch(/export function sendSearchLog\([^)]*\): void/);
    for (const f of ['components/forms/SearchBox.tsx', 'components/search/useSearchLog.ts', 'components/search/SearchLogScope.tsx']) {
      expect(code(f), f).not.toMatch(/await\s+(sendSearchLog|log\.)/);
    }
  });

  it('the search box only talks to the log through the hook, and adds no markup', () => {
    const box = code('components/forms/SearchBox.tsx');
    expect(box).toMatch(/useSearchLogSession\(\)/);
    expect(box).not.toMatch(/sendSearchLog|sendBeacon|search-log-client/);
  });

  it('no browser code can reach a Sanity client or a token', () => {
    for (const f of [...CLIENT_SIDE, 'sanity/tools/search-history-tool.tsx', 'lib/search/search-log-summary.ts']) {
      const src = code(f);
      expect(src, f).not.toMatch(/lib\/sanity\/(client|write-client)|@sanity\/client|SANITY_API|process\.env/);
    }
  });

  it('the route writes only through the store, never logs the term, and answers 200 on every path', () => {
    const route = code('app/api/search-log/route.ts');
    expect(route).toMatch(/recordSearchEvent\(/);
    expect(route).not.toMatch(/console\.(log|warn|error)\([^)]*(term|read\.event|body)/);
    expect(route).not.toMatch(/status:\s*(4|5)\d\d/);
    expect(route).toMatch(/export const dynamic = 'force-dynamic'/);
  });

  it('the store writes only the day document, with a revision guard', () => {
    const store = code('lib/search/search-log-store.ts');
    expect(store).toMatch(/\.ifRevisionId\(current\._rev\)/);
    expect(store).not.toMatch(/\.delete\(|createOrReplace\(/);
    expect(code('lib/search/search-log.ts')).toMatch(/return `searchLog\.\$\{site\}\.\$\{day\}`/);
  });

  it('the day documents stay out of the Studio schema (read only through the Search History tab)', () => {
    expect(read('sanity/schemas/index.ts')).not.toMatch(/searchLog/);
  });

  it('the category route and the category components do not know the search log exists', () => {
    const walk = (dir: string): string[] =>
      fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)],
      );
    for (const f of [...walk('app/cat'), ...walk('components/category')]) {
      expect(read(f), f).not.toMatch(/search-log|SearchLog|searchLog/);
    }
  });
});

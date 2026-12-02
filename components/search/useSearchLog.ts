'use client';

import { useEffect, useMemo, useRef } from 'react';
import { sendSearchLog } from '@/lib/search/search-log-client';
import { SearchLogSession, type ShownSearch } from '@/lib/search/search-log-session';
import { resultTarget } from '@/lib/search/result-target';
import type { SearchLogClickType } from '@/lib/search/search-log';
import type { SearchItem } from '@/lib/search/types';

/**
 * SEARCH-400: the search box's side of the search log. The box tells this hook
 * what happened; the hook decides, through the pure `SearchLogSession`, when a
 * search has ended and sends it with `sendSearchLog`, which is fire and forget
 * and never throws. Nothing here is awaited, renders anything, or reads the URL
 * (no `useSearchParams`: the box sits on every page, /cat included).
 */
export interface SearchLogHandle {
  /** The box's text changed. */
  input(value: string): void;
  /** The search returned `found` results for `query`; `titles` are the first names shown. */
  shown(query: string, found: number, titles?: string[]): void;
  /** The dropdown was reopened on an answer it already holds. */
  resume(query: string, found: number, titles?: string[]): void;
  /** The visitor left the dropdown without choosing. */
  end(): void;
  /** The visitor went to the results page, which records the search itself. */
  handOff(): void;
  /** The visitor chose a suggestion. */
  pick(query: string, found: number, item: SearchItem): void;
}

function sendTyped(s: ShownSearch | null): void {
  if (s) sendSearchLog({ term: s.query, kind: 'typed', found: s.found, shown: s.titles });
}

export function useSearchLogSession(): SearchLogHandle {
  const ref = useRef<SearchLogSession | null>(null);
  if (!ref.current) ref.current = new SearchLogSession();

  useEffect(() => {
    const session = ref.current!;
    const flush = () => sendTyped(session.end());
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, []);

  return useMemo<SearchLogHandle>(() => {
    const session = ref.current!;
    return {
      input: (value) => sendTyped(session.input(value)),
      shown: (query, found, titles) => session.shown(query, found, titles),
      resume: (query, found, titles) => session.resume(query, found, titles),
      end: () => sendTyped(session.end()),
      handOff: () => session.handOff(),
      pick: (query, found, item) => {
        session.handOff();
        sendSearchLog({
          term: query,
          kind: 'pick',
          found,
          click: { type: item.type as SearchLogClickType, title: item.title, url: resultTarget(item).href },
        });
      },
    };
  }, []);
}

'use client';

import { useEffect, type MouseEvent, type ReactNode } from 'react';
import { sendSearchLog } from '@/lib/search/search-log-client';
import type { SearchLogClickType } from '@/lib/search/search-log';

/**
 * SEARCH-400: the results page's side of the search log. It renders exactly
 * the wrapper /search always had (a div with the same class), so the page's
 * markup is unchanged, and adds two things:
 *
 *  1. Once the page is showing a query, it records that search (the `enter`
 *     moment) with the number of products the page found: 0 is the "We
 *     couldn't find" page. Refreshing, or coming Back within 30 minutes, does
 *     not count it again (the sender's per-tab de-duplication).
 *  2. A click on a result inside it (a product card, a matching category or
 *     blog chip) records what was clicked against the same search, without
 *     counting a second search.
 *
 * Every value arrives as a PROP rendered by the server; it never calls
 * `useSearchParams` and never reads the URL.
 */

interface SearchLogScopeProps {
  query: string;
  /** Products the server found for the query (what the page shows). */
  found: number;
  /** SEARCH-401: the names of the first products the page shows (at most 2). */
  shown?: string[];
  className?: string;
  children: ReactNode;
}

/** What kind of thing an address on the results page is. */
export function clickTypeForHref(href: string): SearchLogClickType {
  if (/^https?:\/\//i.test(href) || href.startsWith('/products/')) return 'product';
  if (href.startsWith('/cat/')) return 'category';
  if (href.startsWith('/brands/')) return 'brand';
  if (href.startsWith('/blog/')) return 'blog';
  if (href.startsWith('/videos/')) return 'video';
  if (href === '/faq' || href.startsWith('/faq#')) return 'faq';
  return 'page';
}

function clickedLink(e: MouseEvent<HTMLElement>): { href: string; title: string } | null {
  const target = e.target as Element | null;
  const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!anchor || !e.currentTarget.contains(anchor)) return null;
  const href = anchor.getAttribute('href') ?? '';
  if (!href || href.startsWith('#')) return null;
  // A product card's name is its heading; a chip's name is its text.
  const heading = anchor.querySelector('h2, h3, h4');
  const title = (heading?.textContent ?? anchor.textContent ?? '').replace(/\s+/g, ' ').trim();
  return { href, title };
}

export function SearchLogScope({ query, found, shown, className, children }: SearchLogScopeProps) {
  // One string, so the effect does not re-run because the array is a new object.
  const shownKey = JSON.stringify(shown ?? []);
  useEffect(() => {
    if (query) sendSearchLog({ term: query, kind: 'enter', found, shown: JSON.parse(shownKey) as string[] });
  }, [query, found, shownKey]);

  const onClick = (e: MouseEvent<HTMLElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    const link = clickedLink(e);
    if (!link) return;
    sendSearchLog({
      term: query,
      kind: 'click',
      found,
      click: { type: clickTypeForHref(link.href), title: link.title, url: link.href },
    });
  };

  return (
    <div className={className} onClickCapture={onClick} onAuxClick={onClick}>
      {children}
    </div>
  );
}

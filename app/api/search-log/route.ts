import { NextResponse } from 'next/server';

import { createRateLimiter, getClientIp } from '@/lib/api/rate-limit';
import {
  SEARCH_LOG_LIMITS,
  isLikelyBot,
  isSameSiteRequest,
  readSearchLogPayload,
  searchLogSiteForHost,
} from '@/lib/search/search-log';
import { recordSearchEvent, type SearchLogStoreClient } from '@/lib/search/search-log-store';
import { getSanityWriteClient } from '@/lib/sanity/write-client';

/**
 * SEARCH-400: records one search from the site's search box.
 *
 * This is a public, unauthenticated route that writes to Sanity, like the lead
 * form (/api/leads) and the quote response (/api/quote-response) before it.
 * Anybody can post to it as often as they like, so it is built to be cheap to
 * refuse and impossible to break the search with:
 *
 *  1. FAILS QUIETLY. Every answer is 200 with `{ recorded: true|false }`. The
 *     browser sends it with sendBeacon and never reads the answer; a refusal,
 *     a ceiling, a Sanity outage or a bug here cannot reach the visitor.
 *  2. CHEAP CHECKS FIRST, no Sanity call: the body size (2 KB), a crawler or
 *     script user agent, a host that is not the live or staging site (so
 *     localhost and preview deployments record nothing), a request from
 *     another site's page, and the payload rules (the same ones the browser
 *     applied: no email address, phone number, web address, markup or
 *     profanity; 2 to 80 characters; at most 10 words).
 *  3. RATE LIMITS, only on valid events: 30 per visitor (IP) per 10 minutes and
 *     60 per minute per server instance. Spam damping, held in memory per
 *     instance (the lib/api/rate-limit.ts limitation, stated there).
 *  4. THE DAILY CEILING, durable, in Sanity: 300 events and 150 distinct terms
 *     per site per UTC day (lib/search/search-log.ts). The event that reaches
 *     300 marks the day full; after that one read refuses each request, and an
 *     instance that has seen the day full asks Sanity nothing more that day.
 *
 * NOTHING ABOUT THE VISITOR IS STORED OR LOGGED: not the IP (used only as the
 * in-memory rate-limit key), not the user agent, not a cookie. The search term
 * is never written to a log line either.
 *
 * Not a render path: no page reads this route, so nothing it does can change
 * how any page renders or whether it is static.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// A hung Sanity call must not hold a function open; the visitor is not waiting.
export const maxDuration = 10;

const visitorLimiter = createRateLimiter({ max: 30, windowMs: 10 * 60 * 1000 });
const instanceLimiter = createRateLimiter({ max: 60, windowMs: 60 * 1000 });

/** Logged once per instance per reason, so a flood cannot flood the logs. */
const loggedOnce = new Set<string>();
function warnOnce(reason: string, detail: string): void {
  if (loggedOnce.has(reason)) return;
  loggedOnce.add(reason);
  console.warn(`[search-log] ${detail}`);
}

function answer(recorded: boolean, reason?: string): NextResponse {
  return NextResponse.json(
    { recorded, ...(reason ? { reason } : {}) },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > SEARCH_LOG_LIMITS.bodyMaxBytes) return answer(false, 'too-large');
    if (isLikelyBot(request.headers.get('user-agent'))) return answer(false, 'not-a-browser');

    const site = searchLogSiteForHost(request.headers.get('x-forwarded-host') ?? request.headers.get('host'));
    if (!site) return answer(false, 'not-recorded-here');
    if (!isSameSiteRequest(request.headers, site)) return answer(false, 'other-site');

    const text = await request.text();
    if (new TextEncoder().encode(text).length > SEARCH_LOG_LIMITS.bodyMaxBytes) return answer(false, 'too-large');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return answer(false, 'not-json');
    }
    const read = readSearchLogPayload(body);
    if (read.ok === false) return answer(false, read.reason);

    if (visitorLimiter.isRateLimited(getClientIp(request))) return answer(false, 'rate-limited');
    if (instanceLimiter.isRateLimited('all')) return answer(false, 'rate-limited');

    const client = getSanityWriteClient();
    if (!client) {
      warnOnce('no-client', 'not recording searches: the Sanity write client is not configured (SANITY_API_TOKEN).');
      return answer(false, 'unavailable');
    }
    const outcome = await recordSearchEvent(client as unknown as SearchLogStoreClient, site, read.key, read.event);
    if (outcome.recorded === true) {
      if (outcome.full) warnOnce(`full-${site}`, `the daily search-log ceiling was reached on ${site}; later searches today are not recorded.`);
      return answer(true);
    }
    if (outcome.reason === 'unavailable') warnOnce('unavailable', 'a search could not be recorded: Sanity did not accept the write after retries.');
    return answer(false, outcome.reason);
  } catch {
    warnOnce('unexpected', 'a search could not be recorded: unexpected error (the visitor was not affected).');
    return answer(false, 'error');
  }
}

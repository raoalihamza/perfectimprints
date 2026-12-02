/**
 * SEARCH-400: what the site records when somebody uses its search box, and the
 * rules that decide what may be stored.
 *
 * Patrick's ask, verbatim: "I'd also like to be able to see search history from
 * the search box. That could help me know what I need to add to the site." The
 * list that matters is what people searched for and DID NOT FIND.
 *
 * PURE AND DEPENDENCY-FREE on purpose (one relative import of another pure
 * module): the browser sender, the server route and the Studio panel all import
 * it, so the same rule decides what is sent, what is stored and how lines are
 * merged. If the browser and the server ever disagreed about what counts as an
 * email address, an email address could be sent.
 *
 * WHAT IS STORED. One document per site per UTC day, holding a count per term:
 * how many searches, how many of them found nothing, the spellings people
 * typed, and what they clicked afterwards. Nothing else: no IP address, no
 * browser, no cookie, no visitor id, no referrer, no time of any single search.
 *
 * WHAT IS DROPPED ON THE WAY IN (in the browser before it is sent, and again on
 * the server): an email address, a phone number (10 or more digits in a run),
 * a web address, anything carrying markup characters, strong profanity, a term
 * under 2 or over 80 characters or over 10 words, and keyboard mashing. A
 * dropped term is dropped WHOLE, never trimmed, so half an address can never be
 * kept.
 */

import { NON_PRODUCTION_HOSTS, PRODUCTION_HOST } from '../seo/indexing-policy';

/** The route the browser posts to. */
export const SEARCH_LOG_ROUTE = '/api/search-log';

/** The `_type` of the day documents. Deliberately NOT registered in the Studio schema. */
export const SEARCH_LOG_DAY_TYPE = 'searchLogDay';

/**
 * Every ceiling in one place. The numbers are set for a site that expects
 * dozens of searches a MONTH: the daily ceiling is about a hundred times a busy
 * day, so a real visitor never meets it, and it caps what anybody hammering the
 * endpoint can put into the dataset (300 events and 150 terms a day, a few
 * hundred kilobytes at the very worst).
 */
export const SEARCH_LOG_LIMITS = {
  /** Recorded events per site per UTC day. The durable ceiling. */
  eventsPerDay: 300,
  /** Distinct terms per site per UTC day; a new term past this is dropped. */
  termsPerDay: 150,
  /** Spellings kept per term per day (the count still rises past it). */
  spellingsPerTerm: 5,
  /** Click targets kept per term per day; the rest are counted, not named. */
  clicksPerTerm: 5,
  /** Result names kept per search (SEARCH-401): what the search showed first. */
  shownPerSearch: 2,
  termMinChars: 2,
  termMaxChars: 80,
  termMaxWords: 10,
  titleMaxChars: 100,
  urlMaxChars: 200,
  /** The request body the route reads at most. */
  bodyMaxBytes: 2048,
  /** A result count above this is stored as this. */
  foundMax: 9999,
} as const;

/** A search counts once per term per browser tab within this window. */
export const SEARCH_LOG_DEDUPE_MS = 30 * 60 * 1000;

/**
 * The moments that send something.
 *
 *  - `enter`: the results page /search?q= was opened (Enter, the Search
 *    button, "See all results", the refine box on that page, or a shared link).
 *  - `pick`: a suggestion in the dropdown was clicked or chosen with Enter.
 *  - `typed`: the dropdown showed its answer and the visitor left it without
 *    choosing anything. When that answer was "No matches", this is the search
 *    Patrick is buying.
 *  - `click`: something was clicked on the results page after an `enter`. It
 *    adds what was clicked and never counts as a second search.
 */
export const SEARCH_LOG_KINDS = ['enter', 'pick', 'typed', 'click'] as const;
export type SearchLogKind = (typeof SEARCH_LOG_KINDS)[number];

export const SEARCH_LOG_CLICK_TYPES = ['category', 'product', 'brand', 'blog', 'video', 'faq', 'page'] as const;
export type SearchLogClickType = (typeof SEARCH_LOG_CLICK_TYPES)[number];

export interface SearchLogClickInput {
  type: SearchLogClickType;
  title: string;
  url: string;
}

/** What the browser sends. */
export interface SearchLogEvent {
  term: string;
  kind: SearchLogKind;
  /** How many results the search returned. 0 means it returned none (the visitor saw the no-match message). */
  found: number;
  /** False when this tab already counted the same search in the last 30 minutes. */
  searched: boolean;
  click?: SearchLogClickInput;
  /**
   * SEARCH-401: true on the FIRST click on a result of a counted search, decided
   * in the visitor's browser against the same per-tab record that counts the
   * search once. It is what makes "searched, nobody clicked" a per-search fact:
   * a search with three clicks still counts as one search that got a click.
   */
  firstClick?: boolean;
  /**
   * SEARCH-401: the names of the first results the visitor was shown (at most
   * 2), so the panel can show WHAT a search answered when nobody clicked it.
   * They are the site's own product, category and page names.
   */
  shown?: string[];
}

/** The two sites that record. Anything else (localhost, a preview deployment) records nothing. */
export type SearchLogSite = 'production' | 'staging';

// ---------------------------------------------------------------------------
// The term
// ---------------------------------------------------------------------------

// Control characters and the zero-width ones, which have no business in a search.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g;

/**
 * The term as typed, tidied only as far as storing it needs: control and
 * zero-width characters removed, runs of white space made one space, trimmed.
 * Case and punctuation are kept, because the panel shows what people typed.
 * Returns null for anything that is not a string.
 */
export function cleanSearchTerm(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.normalize('NFC').replace(CONTROL_CHARS, '').replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

/**
 * Strong profanity, matched as WHOLE words only so nothing in the catalogue can
 * trip it (whole-word matching is what keeps "Scunthorpe" and "Sussex" safe).
 * Kept short on purpose: words that are also product or brand words ("dick",
 * "cock", "pussy", "sex") are left out rather than risk dropping a real search.
 */
const RUDE_WORDS = new Set([
  'fuck', 'fucks', 'fucker', 'fuckers', 'fucking', 'fucked', 'motherfucker', 'motherfuckers',
  'shit', 'shits', 'shitty', 'bullshit', 'cunt', 'cunts', 'bitch', 'bitches', 'asshole', 'assholes',
  'nigger', 'niggers', 'nigga', 'niggas', 'faggot', 'faggots', 'retard', 'retards', 'whore', 'whores',
  'slut', 'sluts', 'porn', 'porno',
]);

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const LINK = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\.(?:com|net|org|io|co|us|info|biz|ru|cn|xyz|top|site|online)(?:\/|\b))/i;
const MARKUP = /[<>{}`\\]/;
const PHONE_SHAPED = /\+?\(?\d[\d\s().-]{6,}\d/g;
const MASHING = /(.)\1{5,}/u;
const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export type SearchTermProblem =
  | 'too-short'
  | 'too-long'
  | 'too-many-words'
  | 'no-letters'
  | 'email'
  | 'phone'
  | 'link'
  | 'markup'
  | 'rude'
  | 'mashing';

/**
 * Why a cleaned term must not be stored, or null when it may be. The order is
 * deliberate: the personal-data checks run before the shape checks, so the
 * reason given for "call me 850 200 4020" is the phone number, not its length.
 */
export function searchTermProblem(term: string): SearchTermProblem | null {
  if (EMAIL.test(term)) return 'email';
  for (const run of term.match(PHONE_SHAPED) ?? []) {
    if ((run.match(/\d/g) ?? []).length >= 10) return 'phone';
  }
  if (LINK.test(term)) return 'link';
  if (MARKUP.test(term)) return 'markup';
  const words = term.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (words.some((w) => RUDE_WORDS.has(w))) return 'rude';
  if (!HAS_LETTER_OR_DIGIT.test(term)) return 'no-letters';
  if (term.length < SEARCH_LOG_LIMITS.termMinChars) return 'too-short';
  if (term.length > SEARCH_LOG_LIMITS.termMaxChars) return 'too-long';
  if (term.split(' ').length > SEARCH_LOG_LIMITS.termMaxWords) return 'too-many-words';
  if (MASHING.test(term)) return 'mashing';
  return null;
}

/**
 * One word folded to the form its singular and plural share, ONLY for deciding
 * which searches are the same line. Never shown.
 *
 *   koozies, koozie -> koozy      (ies and ie both become y)
 *   glasses -> glass, boxes -> box, watches -> watch
 *   pens -> pen, bottles -> bottle, totes -> tote, shoes -> shoe
 *   glass, bus, lens-free words ending ss / us / is stay as they are
 *   anything starting with a digit (an item number) stays as it is
 *
 * Irregular plurals (knives / knife, lenses / lens) stay two lines. That is a
 * known, harmless miss: the panel shows both and Patrick reads them together.
 */
export function foldSearchWord(word: string): string {
  if (/^\p{N}/u.test(word) || word.length <= 3) return word;
  if (word.length >= 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ie')) return `${word.slice(0, -2)}y`;
  if (word.length >= 5 && /(ss|sh|ch|x|z)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/**
 * The merge key: which searches are one line in the panel. Lower case, accents
 * and apostrophes removed, every other mark treated as a space, each word
 * folded by `foldSearchWord`, and the words joined with NOTHING between them.
 *
 * So "koozies", "Koozie" and "KOOZIES" are one line; "t-shirts", "t shirts" and
 * "tshirt" are one line; "tote bags" and "totebags" are one line. Word ORDER is
 * kept: "tote bags custom" and "custom tote bags" stay two lines, and so do
 * spelling variants ("koozie" and "coozie"), because guessing those together
 * would also merge words that really differ.
 */
export function searchTermKey(term: string): string {
  const base = term
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['\u2018\u2019`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!base) return '';
  return base.split(' ').map(foldSearchWord).join('');
}

// ---------------------------------------------------------------------------
// The payload
// ---------------------------------------------------------------------------

function cleanTitle(raw: unknown): string | null {
  const title = cleanSearchTerm(raw);
  if (!title) return null;
  if (EMAIL.test(title) || LINK.test(title) || MARKUP.test(title)) return null;
  return title.length > SEARCH_LOG_LIMITS.titleMaxChars ? title.slice(0, SEARCH_LOG_LIMITS.titleMaxChars).trim() : title;
}

/**
 * A clicked address is kept only when it is one of the site's own paths or a
 * page on Geiger's site (the affiliate host the product cards link to). Any
 * other address is dropped and the title kept, so nobody can plant a link to
 * somewhere else in Patrick's panel.
 */
export function cleanClickUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const url = raw.trim();
  if (!url || url.length > SEARCH_LOG_LIMITS.urlMaxChars || /\s/.test(url)) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:' && (host === 'geiger.com' || host.endsWith('.geiger.com'))) return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function cleanClick(raw: unknown): SearchLogClickInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type = (SEARCH_LOG_CLICK_TYPES as readonly string[]).includes(r.type as string)
    ? (r.type as SearchLogClickType)
    : null;
  if (!type) return null;
  const title = cleanTitle(r.title);
  const url = cleanClickUrl(r.url);
  if (!title && !url) return null;
  return { type, title: title ?? '', url: url ?? '' };
}

export type SearchLogPayloadResult =
  | { ok: true; event: SearchLogEvent; key: string }
  | { ok: false; reason: string };

/**
 * Read what the browser sent. Everything is re-checked here, because anybody
 * can post to the route: the term goes through the same rules the browser
 * applied, the click through `cleanClick`, and a count that is not a whole
 * number between 0 and 9999 is refused.
 */
export function readSearchLogPayload(body: unknown): SearchLogPayloadResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, reason: 'not-an-object' };
  const b = body as Record<string, unknown>;
  if (!(SEARCH_LOG_KINDS as readonly string[]).includes(b.kind as string)) return { ok: false, reason: 'kind' };
  const kind = b.kind as SearchLogKind;
  const term = cleanSearchTerm(b.term);
  if (!term) return { ok: false, reason: 'no-term' };
  const problem = searchTermProblem(term);
  if (problem) return { ok: false, reason: problem };
  const key = searchTermKey(term);
  if (!key) return { ok: false, reason: 'no-term' };
  const foundRaw = b.found;
  if (typeof foundRaw !== 'number' || !Number.isFinite(foundRaw) || foundRaw < 0) return { ok: false, reason: 'found' };
  const found = Math.min(SEARCH_LOG_LIMITS.foundMax, Math.floor(foundRaw));
  const click = b.click === undefined ? undefined : cleanClick(b.click) ?? undefined;
  // A click on the results page never counts as a search; it only says what was clicked.
  const searched = kind === 'click' ? false : b.searched !== false;
  if (!searched && !click) return { ok: false, reason: 'nothing-to-record' };
  // Only a click can be a search's first click.
  const firstClick = !!click && b.firstClick === true;
  const shown = cleanShown(b.shown);
  return {
    ok: true,
    key,
    event: {
      term,
      kind,
      found,
      searched,
      ...(click ? { click } : {}),
      ...(firstClick ? { firstClick } : {}),
      ...(shown.length ? { shown } : {}),
    },
  };
}

/**
 * The result names a search showed (SEARCH-401): at most 2, each through the
 * same cleaning as a clicked title (no web address, email or markup, capped at
 * 100 characters). Anything else is dropped, never stored.
 */
function cleanShown(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw.slice(0, SEARCH_LOG_LIMITS.shownPerSearch)) {
    const title = cleanTitle(item);
    if (title) out.push(title);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The request
// ---------------------------------------------------------------------------

/**
 * Crawlers and scripts, by user agent. A search typed by a person comes from a
 * browser; Googlebot rendering a /search link, a link preview or a script
 * posting from a terminal records nothing. (Anybody can fake a user agent;
 * that is what the rate limit and the daily ceiling are for.)
 */
// `[a-z]bot[/;)]` catches Googlebot/, bingbot/, PetalBot; without catching a
// phone called "CUBOT X20" in an ordinary Android browser's user agent.
const NOT_A_PERSON =
  /[a-z]bot[/;)]|\bbot\b|\+https?:\/\/|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|preview|headless|phantomjs|lighthouse|pagespeed|gtmetrix|python|curl|wget|httpclient|okhttp|axios|node-fetch|undici|go-http|java\/|libwww|scrapy/i;

export function isLikelyBot(userAgent: string | null | undefined): boolean {
  if (!userAgent || !userAgent.trim()) return true;
  return NOT_A_PERSON.test(userAgent);
}

function hostOnly(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(',')[0].trim().toLowerCase();
  if (!first) return null;
  return first.replace(/:\d+$/, '') || null;
}

/**
 * Which site a request was made to, from its own Host header. Only the
 * production host and the listed staging hosts record; localhost, a preview
 * deployment and any other host record nothing, so a developer's local
 * searches can never reach Patrick's panel.
 */
export function searchLogSiteForHost(rawHost: string | null | undefined): SearchLogSite | null {
  const host = hostOnly(rawHost);
  if (!host) return null;
  if (host === PRODUCTION_HOST) return 'production';
  if (NON_PRODUCTION_HOSTS.includes(host)) return 'staging';
  return null;
}

/**
 * A browser on another site must not be able to post searches into this one.
 * When the browser says where the request came from (Origin, Sec-Fetch-Site),
 * it must be this host. When it says nothing (old browsers), the other checks
 * still apply.
 */
export function isSameSiteRequest(headers: { get(name: string): string | null }, site: SearchLogSite | null): boolean {
  const fetchSite = headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') return false;
  const origin = headers.get('origin');
  if (!origin) return true;
  try {
    return searchLogSiteForHost(new URL(origin).host) === site;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// The day document
// ---------------------------------------------------------------------------

export interface SearchLogSpelling {
  _key: string;
  text: string;
  count: number;
}

export interface SearchLogClick {
  _key: string;
  type: SearchLogClickType;
  title: string;
  url: string;
  count: number;
}

export interface SearchLogTerm {
  _key: string;
  /** The merge key, `searchTermKey`. The panel recomputes it, so a rule change re-merges history. */
  key: string;
  searches: number;
  /** Of those searches, how many were shown nothing. */
  noResults: number;
  spellings: SearchLogSpelling[];
  clicks: SearchLogClick[];
  /** Clicks on targets past the per-term limit: counted, not named. */
  otherClicks: number;
  /**
   * SEARCH-401: of the searches, how many got at least one click on a result.
   * Not the number of clicks (one search can lead to several); a search counts
   * here once. "Nobody clicked" is `searches - clickedSearches`.
   */
  clickedSearches: number;
  /** SEARCH-401: the first result names the latest search was shown (at most 2). */
  lastShown?: string[];
  firstAt: string;
  lastAt: string;
}

export interface SearchLogDay {
  _id: string;
  _type: typeof SEARCH_LOG_DAY_TYPE;
  _rev?: string;
  site: SearchLogSite;
  day: string;
  /** Events recorded today; the daily ceiling counts these. */
  events: number;
  /** True once the daily ceiling was reached; nothing more is recorded that day. */
  full: boolean;
  fullAt?: string;
  terms: SearchLogTerm[];
}

/** The UTC calendar day a moment falls in, `YYYY-MM-DD`. */
export function searchLogDayKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** `searchLog.<site>.<day>`. A dotted id, so it is never readable without a token. */
export function searchLogDayId(site: SearchLogSite, day: string): string {
  return `searchLog.${site}.${day}`;
}

export function emptySearchLogDay(site: SearchLogSite, day: string): SearchLogDay {
  return { _id: searchLogDayId(site, day), _type: SEARCH_LOG_DAY_TYPE, site, day, events: 0, full: false, terms: [] };
}

/** FNV-1a, 32 bits, as 8 hex characters: a short, stable array `_key`. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function uniqueKey(prefix: string, seed: string, taken: Set<string>): string {
  let k = `${prefix}${shortHash(seed)}`;
  let n = 1;
  while (taken.has(k)) k = `${prefix}${shortHash(`${seed}#${n++}`)}`;
  return k;
}

function count(n: unknown): number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** A stored day, read defensively: anything missing or malformed becomes empty. */
export function normalizeSearchLogDay(raw: unknown, site: SearchLogSite, day: string): SearchLogDay {
  const base = emptySearchLogDay(site, day);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<SearchLogDay>;
  return {
    ...base,
    ...(typeof r._rev === 'string' ? { _rev: r._rev } : {}),
    events: count(r.events),
    full: r.full === true,
    ...(typeof r.fullAt === 'string' ? { fullAt: r.fullAt } : {}),
    terms: Array.isArray(r.terms) ? r.terms.filter((t): t is SearchLogTerm => !!t && typeof t === 'object' && typeof t.key === 'string') : [],
  };
}

export type ApplyResult =
  | { recorded: true; day: SearchLogDay }
  | { recorded: false; reason: 'daily-limit' | 'term-limit' };

/**
 * Fold one event into a day. Pure: returns a new day, never mutates the one it
 * was given. The ceilings live here, so the route cannot forget one.
 *
 *  - A full day records nothing.
 *  - A NEW term past `termsPerDay` is dropped; terms already on the day still count.
 *  - The event that reaches `eventsPerDay` is recorded and marks the day full,
 *    so the ceiling costs no extra write and every later request is refused
 *    after one read.
 */
export function applySearchEvent(dayIn: SearchLogDay, key: string, event: SearchLogEvent, now: Date): ApplyResult {
  const L = SEARCH_LOG_LIMITS;
  if (dayIn.full || dayIn.events >= L.eventsPerDay) return { recorded: false, reason: 'daily-limit' };
  const at = now.toISOString();
  const terms = dayIn.terms.map((t) => ({ ...t, spellings: [...(t.spellings ?? [])], clicks: [...(t.clicks ?? [])] }));
  let entry = terms.find((t) => t.key === key);
  if (!entry) {
    if (terms.length >= L.termsPerDay) return { recorded: false, reason: 'term-limit' };
    entry = {
      _key: uniqueKey('t', key, new Set(terms.map((t) => t._key))),
      key,
      searches: 0,
      noResults: 0,
      spellings: [],
      clicks: [],
      otherClicks: 0,
      clickedSearches: 0,
      firstAt: at,
      lastAt: at,
    };
    terms.push(entry);
  }

  // SEARCH-401: what the search showed, and whether this click is its first.
  if (event.shown && event.shown.length > 0) entry.lastShown = event.shown.slice(0, L.shownPerSearch);
  if (event.click && event.firstClick) entry.clickedSearches = count(entry.clickedSearches) + 1;

  if (event.searched) {
    entry.searches = count(entry.searches) + 1;
    if (event.found === 0) entry.noResults = count(entry.noResults) + 1;
    entry.lastAt = at;
    const spelling = entry.spellings.find((s) => s.text === event.term);
    if (spelling) {
      const i = entry.spellings.indexOf(spelling);
      entry.spellings[i] = { ...spelling, count: count(spelling.count) + 1 };
    } else if (entry.spellings.length < L.spellingsPerTerm) {
      entry.spellings.push({ _key: uniqueKey('s', event.term, new Set(entry.spellings.map((s) => s._key))), text: event.term, count: 1 });
    }
  }

  if (event.click) {
    const c = event.click;
    const same = entry.clicks.find((x) => x.type === c.type && x.url === c.url && x.title === c.title);
    if (same) {
      const i = entry.clicks.indexOf(same);
      entry.clicks[i] = { ...same, count: count(same.count) + 1 };
    } else if (entry.clicks.length < L.clicksPerTerm) {
      entry.clicks.push({
        _key: uniqueKey('c', `${c.type}|${c.url}|${c.title}`, new Set(entry.clicks.map((x) => x._key))),
        ...c,
        count: 1,
      });
    } else {
      entry.otherClicks = count(entry.otherClicks) + 1;
    }
  }

  const events = dayIn.events + 1;
  const full = events >= L.eventsPerDay;
  return {
    recorded: true,
    day: { ...dayIn, events, full, ...(full ? { fullAt: at } : {}), terms },
  };
}

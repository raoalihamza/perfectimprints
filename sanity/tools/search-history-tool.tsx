/**
 * "Search History" Studio tool (SEARCH-400). What visitors typed into the
 * site's search box, read from the day documents the /api/search-log route
 * writes (`searchLog.<site>.<day>`, type `searchLogDay`, deliberately not a
 * registered schema type so they never appear in the desk).
 *
 * Built to be glanced at, not studied: the searches the site had NO answer for
 * come first, because that list is what tells Patrick what to add to the
 * catalogue; then everything people searched for, with what they clicked.
 *
 * READ ONLY. It reads through the signed-in user's own Studio session
 * (`useClient`), which is what a private dataset is designed for (SEC-100); it
 * writes nothing and never imports the site's read client. Plain React and the
 * `sanity` client, no @sanity/ui, like the other tools.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useClient, type Tool } from 'sanity';

import { NON_PRODUCTION_HOSTS, PRODUCTION_HOST } from '../../lib/seo/indexing-policy';
import { SEARCH_LOG_DAY_TYPE, SEARCH_LOG_LIMITS, type SearchLogSite } from '../../lib/search/search-log';
import {
  SEARCH_LOG_RANGES,
  rangeStart,
  summarizeSearchLog,
  type SearchLogRange,
  type StoredSearchDay,
  type SummaryClick,
  type SummaryLine,
} from '../../lib/search/search-log-summary';

const FG = 'var(--card-fg-color, #1a1a1a)';
const MUTED = 'var(--card-muted-fg-color, #6b7280)';
const BORDER = 'var(--card-border-color, #ced2d9)';
const RED = '#c81e1d';
const ORANGE = '#b45309';

/**
 * SEARCH-401: what "nobody clicked" means, in one sentence the data supports.
 * The same sentence is in the guide (section 30); keep them together.
 */
export const NOBODY_CLICKED_MEANS = `A search counts as "nobody clicked" when the person who made it did not click any of the results it showed them; this is noted for each search in that visitor's own browser, not worked out from daily totals, but it cannot see someone who read the results without clicking, or who opened one with a right-click.`;

const page: React.CSSProperties = {
  maxWidth: 960,
  margin: '0 auto',
  padding: 24,
  display: 'flex',
  flexDirection: 'column',
  gap: 18,
  color: FG,
};
const table: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 14 };
const th: React.CSSProperties = {
  textAlign: 'left',
  fontSize: 12,
  fontWeight: 600,
  color: MUTED,
  padding: '6px 8px',
  borderBottom: `1px solid ${BORDER}`,
};
const td: React.CSSProperties = { padding: '8px', borderBottom: `1px solid ${BORDER}`, verticalAlign: 'top' };
const num: React.CSSProperties = { ...td, textAlign: 'right', whiteSpace: 'nowrap', width: 90 };

function choice(active: boolean): React.CSSProperties {
  return {
    padding: '6px 12px',
    borderRadius: 4,
    border: `1px solid ${active ? FG : BORDER}`,
    background: active ? FG : 'transparent',
    color: active ? 'var(--card-bg-color, #fff)' : FG,
    font: 'inherit',
    fontSize: 13,
    cursor: 'pointer',
  };
}

/** Today as a UTC day, the calendar the day documents are kept in. */
function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function shortDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00.000Z` : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function siteOrigin(site: SearchLogSite): string {
  return `https://${site === 'production' ? PRODUCTION_HOST : NON_PRODUCTION_HOSTS[0]}`;
}

function clickHref(site: SearchLogSite, url: string): string | null {
  if (!url) return null;
  return url.startsWith('/') ? `${siteOrigin(site)}${url}` : url;
}

const SITES: { value: SearchLogSite; label: string }[] = [
  { value: 'production', label: 'Live site' },
  { value: 'staging', label: 'Staging (test searches)' },
];

export const SEARCH_HISTORY_QUERY = `*[_type == $type && site == $site && day >= $from]{ day, events, full, fullAt, terms }`;

function Spellings({ line }: { line: SummaryLine }) {
  if (line.otherSpellings.length === 0) return null;
  return (
    <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>also typed: {line.otherSpellings.join(', ')}</div>
  );
}

function Clicks({ site, line }: { site: SearchLogSite; line: SummaryLine }) {
  if (line.clicks.length === 0 && line.otherClicks === 0) return <span style={{ color: MUTED }}>nothing</span>;
  return (
    <span>
      {line.clicks.map((c: SummaryClick, i) => {
        const href = clickHref(site, c.url);
        const label = c.title || c.url;
        return (
          <span key={`${c.url}|${c.title}`}>
            {i > 0 ? ', ' : ''}
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: FG }}>
                {label}
              </a>
            ) : (
              label
            )}
            {c.count > 1 ? <span style={{ color: MUTED }}> ({c.count})</span> : null}
          </span>
        );
      })}
      {line.otherClicks > 0 ? (
        <span style={{ color: MUTED }}>
          {line.clicks.length > 0 ? ', ' : ''}
          {line.otherClicks} more
        </span>
      ) : null}
    </span>
  );
}

function SearchHistoryComponent() {
  const client = useClient({ apiVersion: '2024-10-01' });
  const [site, setSite] = useState<SearchLogSite>('production');
  const [range, setRange] = useState<SearchLogRange>(30);
  const [days, setDays] = useState<StoredSearchDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [today, setToday] = useState(utcToday);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const now = utcToday();
    setToday(now);
    try {
      const rows = await client.fetch<StoredSearchDay[]>(SEARCH_HISTORY_QUERY, {
        type: SEARCH_LOG_DAY_TYPE,
        site,
        from: rangeStart(now, 90),
      });
      setDays(Array.isArray(rows) ? rows : []);
    } catch {
      setError('The search history could not be loaded. Press Refresh to try again.');
    } finally {
      setLoading(false);
    }
  }, [client, site]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => (days ? summarizeSearchLog(days, today, range) : null), [days, today, range]);

  return (
    <div style={page}>
      <div>
        <h1 style={{ fontSize: 22, margin: 0, color: FG }}>Search History</h1>
        <p style={{ color: MUTED, fontSize: 14, margin: '6px 0 0' }}>
          What visitors typed into the search box on your site. Read the first list: searches where people looked and
          left without clicking anything. Those are the likeliest things your site is missing.
        </p>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {SEARCH_LOG_RANGES.map((r) => (
          <button key={r} type="button" style={choice(range === r)} onClick={() => setRange(r)}>
            Last {r} days
          </button>
        ))}
        <span style={{ width: 12 }} />
        {SITES.map((s) => (
          <button key={s.value} type="button" style={choice(site === s.value)} onClick={() => setSite(s.value)}>
            {s.label}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button type="button" style={choice(false)} onClick={() => void load()} disabled={loading}>
          {loading ? 'Loading...' : 'Refresh'}
        </button>
      </div>

      {error ? <div style={{ color: RED, fontSize: 14 }}>{error}</div> : null}
      {!summary && !error ? <div style={{ color: MUTED, fontSize: 14 }}>Loading...</div> : null}

      {summary ? (
        <>
          <div style={{ fontSize: 15 }}>
            {summary.totalSearches === 0 ? (
              <span>
                No searches recorded in the last {range} days
                {site === 'staging' ? ' on the staging site' : ''}. A search shows up here a few seconds after somebody
                makes it; press Refresh to see new ones.
              </span>
            ) : (
              <span>
                <strong style={{ color: summary.totalNoClick > 0 ? ORANGE : FG }}>{summary.totalNoClick}</strong> of{' '}
                {summary.totalSearches} {summary.totalSearches === 1 ? 'search' : 'searches'} in the last {range} days
                ended with nobody clicking anything. {summary.totalNoResults}{' '}
                {summary.totalNoResults === 1 ? 'search' : 'searches'} found nothing at all.
              </span>
            )}
          </div>

          {summary.fullDays.length > 0 ? (
            <div style={{ fontSize: 13, color: MUTED }}>
              On {summary.fullDays.map(shortDate).join(', ')} the daily limit of {SEARCH_LOG_LIMITS.eventsPerDay} was
              reached, so searches later that day were not recorded. On a normal day this never happens; if it does
              again, tell Ali.
            </div>
          ) : null}

          <section>
            <h2 style={{ fontSize: 18, margin: '4px 0 4px', color: ORANGE }}>Searched, but nobody clicked anything</h2>
            <p style={{ fontSize: 13, color: MUTED, margin: '0 0 8px' }}>
              People searched for these and left without clicking any of the results. The lines at the top are the
              likeliest gaps in your catalogue. Look at what the search showed: often it is not what they asked for. A
              line that happened only once (greyed out) is not worth acting on yet.
            </p>
            {summary.nobodyClicked.length === 0 ? (
              <p style={{ fontSize: 14, color: MUTED, margin: 0 }}>
                {summary.totalSearches === 0 ? 'Nothing to show yet.' : 'None. Every search in this period got a click.'}
              </p>
            ) : (
              <table style={table}>
                <thead>
                  <tr>
                    <th style={th}>What they searched for</th>
                    <th style={{ ...th, textAlign: 'right' }}>Searched</th>
                    <th style={{ ...th, textAlign: 'right' }}>Nobody clicked</th>
                    <th style={th}>What the search showed</th>
                    <th style={th}>What they clicked, when they did</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.nobodyClicked.map((line) => {
                    const once = line.noClick === 1;
                    const allNothing = line.noResults > 0 && line.noResults >= line.searches;
                    return (
                      <tr key={line.key} data-once={once ? 'true' : undefined} style={once ? { color: MUTED } : undefined}>
                        <td style={td}>
                          <strong style={once ? { fontWeight: 400 } : undefined}>{line.term}</strong>
                          <Spellings line={line} />
                        </td>
                        <td style={num}>{line.searches}</td>
                        <td style={{ ...num, color: once ? MUTED : ORANGE, fontWeight: once ? 400 : 600 }}>{line.noClick}</td>
                        <td style={td}>
                          {allNothing ? (
                            <span style={{ color: RED }}>No matches</span>
                          ) : line.lastShown.length > 0 ? (
                            line.lastShown.join(' / ')
                          ) : (
                            <span style={{ color: MUTED }}>not recorded</span>
                          )}
                        </td>
                        <td style={td}>
                          <Clicks site={site} line={line} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <h2 style={{ fontSize: 17, margin: '4px 0 8px', color: RED }}>Searches that found nothing</h2>
            {summary.nothingFound.length === 0 ? (
              <p style={{ fontSize: 14, color: MUTED, margin: 0 }}>
                {summary.totalSearches === 0
                  ? 'Nothing to show yet.'
                  : 'None. Every search in this period found something on the site.'}
              </p>
            ) : (
              <table style={table}>
                <thead>
                  <tr>
                    <th style={th}>What they searched for</th>
                    <th style={{ ...th, textAlign: 'right' }}>Times</th>
                    <th style={{ ...th, textAlign: 'right' }}>Last searched</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.nothingFound.map((line) => (
                    <tr key={line.key}>
                      <td style={td}>
                        <strong>{line.term}</strong>
                        <Spellings line={line} />
                      </td>
                      <td style={num}>{line.noResults}</td>
                      <td style={num}>{shortDate(line.lastAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <h2 style={{ fontSize: 17, margin: '4px 0 8px', color: FG }}>Everything people searched for</h2>
            {summary.searched.length === 0 ? (
              <p style={{ fontSize: 14, color: MUTED, margin: 0 }}>Nothing to show yet.</p>
            ) : (
              <table style={table}>
                <thead>
                  <tr>
                    <th style={th}>What they searched for</th>
                    <th style={{ ...th, textAlign: 'right' }}>Searched</th>
                    <th style={{ ...th, textAlign: 'right' }}>Nobody clicked</th>
                    <th style={{ ...th, textAlign: 'right' }}>Found nothing</th>
                    <th style={th}>What they clicked</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.searched.map((line) => (
                    <tr key={line.key}>
                      <td style={td}>
                        {line.term}
                        <Spellings line={line} />
                      </td>
                      <td style={num}>{line.searches}</td>
                      <td style={{ ...num, color: line.noClick > 0 ? ORANGE : MUTED }}>{line.noClick || '-'}</td>
                      <td style={{ ...num, color: line.noResults > 0 ? RED : MUTED }}>{line.noResults || '-'}</td>
                      <td style={td}>
                        <Clicks site={site} line={line} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <p style={{ fontSize: 12, color: MUTED, margin: 0 }}>
            {NOBODY_CLICKED_MEANS} One search is one visitor looking for one thing: typing a word, pressing Enter and
            clicking a result counts once. Spellings that differ only in capitals, plurals or spacing are one line
            (koozie, Koozies and koozies). Nothing about the visitor is kept: no name, no email, no address. Email
            addresses, phone numbers and web addresses typed into the box are never stored.
          </p>
        </>
      ) : null}
    </div>
  );
}

export const searchHistoryTool: Tool = {
  name: 'search-history',
  title: 'Search History',
  component: SearchHistoryComponent,
};

export default searchHistoryTool;

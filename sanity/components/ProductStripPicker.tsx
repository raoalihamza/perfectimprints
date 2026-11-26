/**
 * The product-strip picker (UX-300): search once, click several, keep going.
 *
 * Patrick's request: adding products to a product block should work like the
 * "Added SKUs" box on a Category Override, where the dropdown stays available
 * after a pick. Before this, every product was: Add item, choose the type,
 * search, pick, close, and start again.
 *
 * WHAT IT IS. An input for the five product-strip ARRAYS (the blog body's
 * product block, the page-builder product strip, landing-page related
 * products, video related products, product-page related products). It renders
 * a search box ABOVE the Studio's own list and changes nothing about that
 * list: the items, their order, drag to reorder, edit, remove and "Add item"
 * (still the way to a manual title / image / link card) are the default array
 * input, rendered through `renderDefault`. The box is above the list so that
 * the rows under the pointer do not move as the list grows.
 *
 * WHAT IT BORROWS. The Category Override picker (`ProductSkuPicker`) is not
 * touched and could not be reused whole: it edits a list of plain SKU strings
 * and searches the Geiger list only. Its parts are what this is built from:
 * the same build-time `product-list.json` (loaded once per Studio tab through
 * product-list.ts, which the list rows under the box share, UX-301), the same
 * `rankMatches` ranking, the same 180 ms debounce, the same dropdown, and the
 * behaviour Patrick named, which is simply that a pick does not clear the
 * search.
 *
 * WHAT IT STORES. Exactly what the old input stored, and nothing is built
 * here: every pick goes through `entryForOption` (strip-picker-model.ts), which
 * hands the shared write helper a suggestion and stores what comes back, a
 * `blogProduct` SKU entry for a Geiger product and a `relatedProductRef`
 * reference for one of Patrick's own. A pick is ONE `insert` at the end of the
 * array, so nothing already in the block is rewritten.
 *
 * Studio-only: plain React + the `sanity` form API, no @sanity/ui.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { insert, setIfMissing, useClient, type ArrayOfObjectsInputProps } from 'sanity';
import { loadProductList } from './product-list';
import {
  OWN_PRODUCTS_QUERY,
  STRIP_RESULT_LIMIT,
  addedIdentities,
  entryForOption,
  geigerOptions,
  kindLabel,
  optionDetail,
  optionIdentity,
  ownOptionsFromDocs,
  rankStripOptions,
  type OwnProductDoc,
  type StripOption,
} from './strip-picker-model';

const box: React.CSSProperties = {
  border: '1px solid var(--card-border-color, #ced2d9)',
  borderRadius: 4,
  padding: 8,
  background: 'var(--card-bg-color, #fff)',
};

const groupHeading: React.CSSProperties = {
  padding: '6px 10px',
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  color: '#6b7280',
  background: 'var(--card-bg-color, #fff)',
  borderBottom: '1px solid #e5e5e5',
};

const note: React.CSSProperties = {
  padding: '6px 10px',
  fontSize: 12,
  color: '#6b7280',
  borderBottom: '1px solid #eef1f5',
};

function badgeStyle(tone: 'own' | 'geiger' | 'added' | 'muted'): React.CSSProperties {
  const tones = {
    own: { background: '#16a34a', color: '#fff' },
    geiger: { background: '#eef1f5', color: '#231f20' },
    added: { background: '#231f20', color: '#fff' },
    muted: { background: '#fef3c7', color: '#7c2d12' },
  } as const;
  return {
    ...tones[tone],
    display: 'inline-block',
    borderRadius: 3,
    padding: '1px 6px',
    fontSize: 11,
    fontWeight: 600,
    whiteSpace: 'nowrap',
  };
}

type LoadState = 'idle' | 'loading' | 'ready';

/**
 * The two product sources, loaded the first time the search box is used
 * rather than every time a document opens. Either may fail on its own: the
 * search then covers what did load and says what is missing.
 */
function useStripOptions() {
  const client = useClient({ apiVersion: '2024-10-01' });
  const [state, setState] = useState<LoadState>('idle');
  const [geiger, setGeiger] = useState<StripOption[]>([]);
  const [own, setOwn] = useState<StripOption[]>([]);
  const [geigerError, setGeigerError] = useState(false);
  const [ownError, setOwnError] = useState(false);
  const started = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const activate = useCallback(() => {
    if (started.current) return;
    started.current = true;
    setState('loading');
    void (async () => {
      const [list, docs] = await Promise.all([
        loadProductList(),
        client
          .fetch<OwnProductDoc[]>(OWN_PRODUCTS_QUERY, {}, { perspective: 'raw' })
          .catch(() => null),
      ]);
      if (!alive.current) return;
      setGeiger(geigerOptions(list?.products ?? []));
      setGeigerError(list === null);
      setOwn(ownOptionsFromDocs(docs ?? []));
      setOwnError(docs === null);
      setState('ready');
    })();
  }, [client]);

  return { state, geiger, own, geigerError, ownError, activate };
}

function Row({
  option,
  added,
  onPick,
}: {
  option: StripOption;
  added: boolean;
  onPick: (option: StripOption) => void;
}) {
  const blocked = added || option.unpublished;
  const dimmed = added || option.unpublished;
  return (
    <button
      type="button"
      // A mouse click must not take the cursor out of the search box: after a
      // pick he can type the next search at once, without clicking back in.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick(option)}
      disabled={blocked}
      data-strip-option={optionIdentity(option)}
      data-added={added ? 'true' : 'false'}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 10,
        width: '100%',
        textAlign: 'left',
        border: 'none',
        borderBottom: '1px solid #eef1f5',
        // A dimmed row hardcodes a light background, so it forces dark text or
        // it is unreadable in the Studio's dark theme (the CategoryPicker rule).
        background: dimmed ? '#f6f8fa' : 'transparent',
        color: dimmed ? '#231f20' : undefined,
        padding: '8px 10px',
        cursor: blocked ? 'default' : 'pointer',
        font: 'inherit',
      }}
    >
      <span style={{ minWidth: 0 }}>
        <span style={{ fontSize: 13 }}>{option.title}</span>
        <span style={{ display: 'block', fontSize: 11, color: '#6b7280' }}>{optionDetail(option)}</span>
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
        <span style={badgeStyle(option.kind === 'geiger' ? 'geiger' : 'own')}>{kindLabel(option.kind)}</span>
        {added && <span style={badgeStyle('added')}>Added</span>}
        {!added && option.unpublished && <span style={badgeStyle('muted')}>Not published yet</span>}
      </span>
    </button>
  );
}

export function ProductStripInput(props: ArrayOfObjectsInputProps) {
  const { onChange, value, readOnly, renderDefault } = props;
  const opts = useStripOptions();
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Picks made here that the document has not echoed back yet, so a double
  // click cannot add a product twice. An identity leaves the moment the value
  // carries it; after that the value alone decides, so removing the item from
  // the list below makes its row addable again. A ref, not state: the second
  // click of a double click must see the first one even when both land before
  // React has rendered again; the counter only asks for that render.
  const pending = useRef<Set<string>>(new Set());
  const [, setPendingVersion] = useState(0);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebounced(query.trim().toLowerCase()), 180);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  const stored = useMemo(() => addedIdentities(value), [value]);

  useEffect(() => {
    let changed = false;
    for (const id of [...pending.current]) {
      if (stored.has(id)) {
        pending.current.delete(id);
        changed = true;
      }
    }
    if (changed) setPendingVersion((v) => v + 1);
  }, [stored]);

  const ranked = useMemo(
    () => rankStripOptions(opts.own, opts.geiger, debounced),
    [opts.own, opts.geiger, debounced],
  );

  const isAdded = (option: StripOption) => {
    const id = optionIdentity(option);
    return stored.has(id) || pending.current.has(id);
  };

  const pick = useCallback(
    (option: StripOption) => {
      if (readOnly) return;
      const id = optionIdentity(option);
      if (stored.has(id) || pending.current.has(id)) return;
      const entry = entryForOption(option);
      if (!entry) return;
      pending.current.add(id);
      // One insert at the end. Nothing already in the block is rewritten, and
      // the search text is deliberately left alone: that is the whole request.
      onChange([setIfMissing([]), insert([entry], 'after', [-1])]);
      setPendingVersion((v) => v + 1);
    },
    [onChange, readOnly, stored],
  );

  const shown = ranked.own.length + ranked.geiger.length;
  const total = ranked.ownTotal + ranked.geigerTotal;
  const loading = opts.state === 'loading';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {!readOnly && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-strip-picker="">
          <input
            type="text"
            value={query}
            onFocus={opts.activate}
            onChange={(e) => {
              opts.activate();
              setQuery(e.currentTarget.value);
            }}
            aria-label="Search products to add"
            placeholder="Search to add products: name, SKU, or brand. The list stays open, keep clicking."
            style={{ ...box, width: '100%', font: 'inherit' }}
          />

          {debounced && (
            <div style={{ ...box, maxHeight: 320, overflowY: 'auto', padding: 0 }} data-strip-results="">
              {loading && <div style={note}>Loading products...</div>}

              {opts.state === 'ready' && opts.ownError && (
                <div style={{ ...note, color: '#e11f1e' }}>
                  Your own Product Pages could not be loaded, so only Geiger products are listed. Reload
                  the Studio, or use &ldquo;Add item&rdquo; below.
                </div>
              )}
              {opts.state === 'ready' && opts.geigerError && (
                <div style={{ ...note, color: '#e11f1e' }}>
                  The Geiger product list could not be loaded, so only your own products are listed. Open
                  the Studio at the site address (for example <code>/admin3773752</code>), or use &ldquo;Add
                  item&rdquo; below and type the SKU.
                </div>
              )}

              {ranked.own.length > 0 && (
                <>
                  <div style={groupHeading}>
                    Your products ({ranked.own.length}
                    {ranked.ownTotal > ranked.own.length ? ` of ${ranked.ownTotal}` : ''})
                  </div>
                  {ranked.own.map((option) => (
                    <Row
                      key={optionIdentity(option)}
                      option={option}
                      added={isAdded(option)}
                      onPick={pick}
                    />
                  ))}
                </>
              )}

              {ranked.geiger.length > 0 && (
                <>
                  <div style={groupHeading}>
                    Geiger products ({ranked.geiger.length}
                    {ranked.geigerTotal > ranked.geiger.length ? ` of ${ranked.geigerTotal}` : ''})
                  </div>
                  {ranked.geiger.map((option) => (
                    <Row
                      key={optionIdentity(option)}
                      option={option}
                      added={isAdded(option)}
                      onPick={pick}
                    />
                  ))}
                </>
              )}

              {opts.state === 'ready' && total > shown && (
                <div style={{ ...note, borderBottom: 'none' }}>
                  Showing the {shown} closest of {total} matches (up to {STRIP_RESULT_LIMIT}). Keep typing to
                  narrow it down.
                </div>
              )}

              {opts.state === 'ready' && shown === 0 && (
                <div style={{ ...note, borderBottom: 'none', fontSize: 13 }}>
                  No product matches &ldquo;{query.trim()}&rdquo;.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {renderDefault(props)}
    </div>
  );
}

export default ProductStripInput;

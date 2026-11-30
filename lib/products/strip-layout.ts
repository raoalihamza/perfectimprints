/**
 * How a product strip lays out its cards, decided by HOW MANY CARDS IT
 * ACTUALLY RENDERS (UX-310, 2026-11-29; the tablet column revised 2026-12-01).
 *
 * Patrick's request: a strip of one, two or three products should fill the
 * row and look larger than a strip of four, and a strip whose last row is
 * short should centre that row instead of leaving it hanging to the left.
 * The table Ali decided, which this module is:
 *
 *   cards        desktop (1024px up)            tablet (768 to 1023px)        phone
 *   1            one wide card, centred         centred                       about 70% wide, centred
 *   2 or 3       3-per-row size, centred        same, centred                 2 across
 *   4            4 across, as before UX-310     2 by 2                        2 by 2
 *   5, 6 or 9    3 per row, last row centred    3 per row, last row centred   2 across
 *   7, 8, 10+    4 per row, last row centred    3 per row, last row centred   2 across
 *
 * THE TABLET, AND WHY ONLY FOUR IS SPECIAL THERE. Before UX-310 every strip
 * was three across on a tablet, which is right for every count except four
 * (three and an orphan). The first cut of UX-310 made every count above three
 * 2 across on a tablet to fix that one case; it also broke a perfect 3 by 2
 * at six cards and made a strip of nine 2,710px tall where it had been 1,202.
 * So only four is 2 by 2; every other count keeps three per row, and a short
 * last row is centred.
 *
 * "Cards" is the length of the list `resolveStripCards` returned, never the
 * number of entries stored: a hidden, deleted or unresolvable product has
 * already been dropped by then, so it can neither leave a gap nor throw the
 * count off.
 *
 * HOW A SHORT ROW IS CENTRED. The grid has TWICE as many tracks as it shows
 * cards per row and every card spans two of them, so a card can start half a
 * card in. The first card of a short last row is given the start track that
 * centres the row (`col-start-N`); the cards after it follow by ordinary
 * auto-placement. With the same gap, a card in a 2N-track grid spanning two
 * tracks is exactly as wide as a card in an N-track grid, so a strip of four
 * on a desktop is the same geometry it was before UX-310 (measured, not
 * assumed: TASKS.md UX-310). Flexbox with `justify-content: center` was the
 * obvious alternative and was not used: four cards whose widths are each
 * `calc((100% - 60px) / 4)` can round up past 100% and wrap to 3 + 1.
 *
 * Tailwind here is 3.4, with no container queries, so the breakpoints are the
 * viewport's. A strip inside the blog column (between the share rail and the
 * sidebar) is therefore narrower than the same strip on a page at the same
 * viewport; the card sizes are fractions of whatever column the strip is in.
 * That is the one thing the layout is told about its host (`StripColumn`),
 * and it is used for one decision only: when a card asks for its larger
 * image.
 *
 * Every class this module can return is spelled out in full below, because
 * Tailwind only generates a class it can find as a whole string in a source
 * file (tailwind.config.ts scans lib/).
 *
 * Pure: no React, no imports. The grid component, both card components and
 * the tests all take it.
 */

/** The four layouts of the table above. */
export type StripTier = 'single' | 'threes' | 'four' | 'fours';

/**
 * The column a strip sits in. `blog` is the blog post body, which from 1024px
 * shares the row with the share rail and the sidebar (the column is the
 * viewport less 472px there, measured: 552px at 1024, 808 at 1280, 968 at
 * 1440). `full` is everything else: a page, a landing page, a video.
 */
export type StripColumn = 'full' | 'blog';

/**
 * Extra classes a strip hands a card so a LARGER card reads as larger (title,
 * price and the small lines scale with it) rather than as the small card
 * stretched. Each string is appended to the card's own classes; an empty
 * string adds nothing.
 */
export interface StripCardAccent {
  /** The text block under the image (padding and gap). */
  body: string;
  /** The product name. */
  title: string;
  /** The price line. */
  price: string;
  /** The small lines: item number and minimum quantity. */
  meta: string;
}

export interface StripLayout {
  tier: StripTier;
  /** The class of the element that holds the cards. */
  containerClass: string;
  /** The placement class of the card at `index` (0-based). */
  itemClass: (index: number) => string;
  accent: StripCardAccent;
  /**
   * The media query at which a card in this layout is laid out larger than
   * the card's default image was sized for, and so asks for its larger image
   * (lib/products/card-image.ts). Outside it the card requests exactly what
   * every other grid on the site requests. Null when the layout never makes
   * the card larger than that: the card then has no larger image at all.
   */
  largeImageMedia: string | null;
}

/** Which layout a strip of `count` rendered cards gets. */
export function stripTier(count: number): StripTier {
  if (count <= 1) return 'single';
  if (count === 4) return 'four';
  if (count <= 3 || count === 5 || count === 6 || count === 9) return 'threes';
  return 'fours';
}

type GridTier = Exclude<StripTier, 'single'>;
type Breakpoint = 'md' | 'lg';

/**
 * Cards per row at each breakpoint a tier changes at, narrowest first. Below
 * the first one every tier is 2 across.
 */
const STEPS: Record<GridTier, ReadonlyArray<{ from: Breakpoint; cols: 3 | 4 }>> = {
  // Two, three, five, six and nine: three per row from the tablet up. Three
  // fill the row, two sit centred in it, five are 3 + 2.
  threes: [{ from: 'md', cols: 3 }],
  // Four: 2 by 2 until there is room for four across.
  four: [{ from: 'lg', cols: 4 }],
  // Seven, eight, ten and more: three per row on a tablet, four on a desktop.
  fours: [
    { from: 'md', cols: 3 },
    { from: 'lg', cols: 4 },
  ],
};

const CONTAINER: Record<StripTier, string> = {
  single: 'mt-5 flex justify-center',
  threes: 'mt-5 grid grid-cols-4 gap-4 sm:gap-5 md:grid-cols-6',
  four: 'mt-5 grid grid-cols-4 gap-4 sm:gap-5 lg:grid-cols-8',
  fours: 'mt-5 grid grid-cols-4 gap-4 sm:gap-5 md:grid-cols-6 lg:grid-cols-8',
};

/**
 * A lone card: about 70% of the column on a phone, capped so it never
 * outgrows the 275px image every card requests there; from the tablet up,
 * half the column (twice a four-across card) and never narrower than 22rem,
 * which is what keeps it a featured card in the blog column at 1024px, where
 * half the column is only 276px.
 */
const SINGLE_ITEM = 'w-[70%] max-w-[19rem] md:w-[max(50%,22rem)] md:max-w-full';

/** The start track that centres a short last row, by breakpoint. */
const START: Record<Breakpoint, Partial<Record<number, string>>> = {
  md: { 2: 'md:col-start-2', 3: 'md:col-start-3' },
  lg: { 2: 'lg:col-start-2', 3: 'lg:col-start-3', 4: 'lg:col-start-4' },
};

/** Back to auto-placement at a breakpoint where the card is not a row's first. */
const AUTO: Record<Breakpoint, string> = {
  md: 'md:col-start-auto',
  lg: 'lg:col-start-auto',
};

const NO_ACCENT: StripCardAccent = { body: '', title: '', price: '', meta: '' };

const ACCENT: Record<StripTier, StripCardAccent> = {
  // The featured card: every line a step or two up from the tablet.
  single: {
    body: 'md:gap-2.5 md:p-5',
    title: 'md:text-lg md:leading-snug',
    price: 'md:text-xl',
    meta: 'md:text-sm',
  },
  // Three per row: on a tablet the card is the size it always was; from
  // 1280px it passes 250px in every host and the text steps up once.
  threes: {
    body: '',
    title: 'xl:text-base xl:leading-snug',
    price: 'xl:text-lg',
    meta: '',
  },
  // Four across on a desktop is the card as it always was; on a tablet the
  // same strip is 2 by 2 and the card is half the column wide.
  four: {
    body: '',
    title: 'md:text-base md:leading-snug lg:text-sm lg:leading-snug',
    price: 'md:text-lg lg:text-base',
    meta: '',
  },
  // Three per row on a tablet and four on a desktop are both the card at the
  // size it always was.
  fours: NO_ACCENT,
};

/** A four-card strip is larger than before only on the tablet's 2 by 2. */
const TABLET_ONLY = '(min-width: 768px) and (max-width: 1023.98px)';

/**
 * Where a card's image box passes the 275px its default image was made for.
 *
 * Three per row: the box is (column - 40px) / 3 - 2px. On a page that passes
 * 275px before 1024px and is 305 to 326px from there; a tablet card (242px at
 * 820) is the size it was before UX-310 and keeps the default. In the BLOG
 * column the same three cards are only 171px wide at 1024 and 256 at 1280,
 * smaller than the default image, and the box reaches 275px at a 1,344px
 * viewport ((1344 - 472 - 40) / 3 - 2). Asking for the 550 image from 1024
 * there, as the first cut did, fetched about 11 KB a card for nothing.
 */
const LARGE_IMAGE_MEDIA: Record<StripColumn, Record<StripTier, string | null>> = {
  full: {
    single: '(min-width: 768px)',
    threes: '(min-width: 1024px)',
    four: TABLET_ONLY,
    fours: null,
  },
  blog: {
    single: '(min-width: 768px)',
    threes: '(min-width: 1344px)',
    four: TABLET_ONLY,
    fours: null,
  },
};

/**
 * The placement of one card in a grid tier. Below the tier's first breakpoint
 * the strip is 2 across (4 tracks), so an odd count leaves one card alone on
 * the last row and that card starts on track 2. At each breakpoint the strip
 * is `cols` across (2 x cols tracks): a last row of `k` cards starts
 * `cols - k` tracks in, and a card that was a row's first at the narrower
 * width and is not at this one goes back to auto-placement.
 */
function gridItemClass(index: number, count: number, tier: GridTier): string {
  const classes = ['col-span-2'];
  let placed = count % 2 === 1 && index === count - 1;
  if (placed) classes.push('col-start-2');
  for (const { from, cols } of STEPS[tier]) {
    const lastRow = count % cols;
    const start = lastRow > 0 && index === count - lastRow ? START[from][cols - lastRow + 1] : undefined;
    if (start) {
      classes.push(start);
      placed = true;
    } else if (placed) {
      classes.push(AUTO[from]);
      placed = false;
    }
  }
  return classes.join(' ');
}

/** The whole layout for a strip that renders `count` cards. */
export function stripLayout(count: number, column: StripColumn = 'full'): StripLayout {
  const tier = stripTier(count);
  return {
    tier,
    containerClass: CONTAINER[tier],
    itemClass: (index) => (tier === 'single' ? SINGLE_ITEM : gridItemClass(index, count, tier)),
    accent: ACCENT[tier],
    largeImageMedia: LARGE_IMAGE_MEDIA[column][tier],
  };
}

/**
 * The rows a strip of `count` cards forms, as card counts per row, at the
 * phone / tablet / desktop widths. Used by the tests and the documentation;
 * the classes above are what the browser lays out, and
 * lib/products/strip-layout.test.ts checks the two against each other.
 */
export function stripRows(count: number, width: 'phone' | 'tablet' | 'desktop'): number[] {
  if (count <= 0) return [];
  const tier = stripTier(count);
  if (tier === 'single') return [1];
  let perRow = 2;
  for (const { from, cols } of STEPS[tier]) {
    if (width === 'desktop' || (width === 'tablet' && from === 'md')) perRow = cols;
  }
  const rows: number[] = [];
  for (let left = count; left > 0; left -= perRow) rows.push(Math.min(perRow, left));
  return rows;
}

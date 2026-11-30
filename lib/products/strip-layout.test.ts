import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { stripLayout, stripRows, stripTier } from './strip-layout';

/**
 * UX-310: the strip is sized to what is in it. These tests hold the table Ali
 * decided, and they check the CLASSES against it by laying the cards out the
 * way a browser's grid auto-placement does, so a class that says one thing
 * and a table that says another cannot both pass.
 */

type Width = 'phone' | 'tablet' | 'desktop';

/** Which Tailwind variants apply at each width (md = 768px, lg = 1024px, xl = 1280px). */
const ACTIVE: Record<Width, string[]> = {
  phone: [''],
  tablet: ['', 'sm', 'md'],
  desktop: ['', 'sm', 'md', 'lg', 'xl'],
};

/** The value of the LAST matching utility at this width, the way the cascade resolves it. */
function resolve(classes: string, width: Width, pattern: RegExp): string | null {
  let value: string | null = null;
  // Tailwind emits variants in breakpoint order, so a later breakpoint wins.
  for (const variant of ACTIVE[width]) {
    for (const cls of classes.split(/\s+/)) {
      const [prefix, name] = cls.includes(':') ? cls.split(':') : ['', cls];
      if (prefix !== variant) continue;
      const m = pattern.exec(name);
      if (m) value = m[1];
    }
  }
  return value;
}

interface Placed {
  row: number;
  start: number;
  span: number;
}

/**
 * CSS grid auto-placement, sparse packing, row flow, for items that all span
 * two tracks and may carry a definite start track. This is the algorithm in
 * CSS Grid Level 1 section 8.5 reduced to the one case the strip uses.
 */
function place(count: number, width: Width): { tracks: number; items: Placed[] } {
  const layout = stripLayout(count);
  const tracks = Number(resolve(layout.containerClass, width, /^grid-cols-(\d+)$/));
  const items: Placed[] = [];
  let row = 1;
  let cursor = 1;
  for (let i = 0; i < count; i++) {
    const cls = layout.itemClass(i);
    const span = Number(resolve(cls, width, /^col-span-(\d+)$/));
    const startRaw = resolve(cls, width, /^col-start-(\d+|auto)$/);
    if (startRaw && startRaw !== 'auto') {
      const start = Number(startRaw);
      if (start < cursor) row += 1;
      cursor = start;
    } else if (cursor + span - 1 > tracks) {
      row += 1;
      cursor = 1;
    }
    items.push({ row, start: cursor, span });
    cursor += span;
  }
  return { tracks, items };
}

function rowsOf(items: Placed[]): Placed[][] {
  const rows: Placed[][] = [];
  for (const item of items) (rows[item.row - 1] ??= []).push(item);
  return rows;
}

describe('which layout a count gets', () => {
  it('follows the table', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 16, 20, 32].map(stripTier)).toEqual([
      'single', 'threes', 'threes', 'four', 'threes', 'threes', 'fours', 'fours', 'threes',
      'fours', 'fours', 'fours', 'fours', 'fours', 'fours', 'fours',
    ]);
  });

  it('never throws on a count it should not be asked about', () => {
    expect(stripTier(0)).toBe('single');
    expect(stripRows(0, 'desktop')).toEqual([]);
  });
});

describe('the rows a strip forms (the decided table)', () => {
  const table: Array<[number, number[], number[], number[]]> = [
    // count, desktop, tablet, phone
    [1, [1], [1], [1]],
    [2, [2], [2], [2]],
    [3, [3], [3], [2, 1]],
    [4, [4], [2, 2], [2, 2]],
    // Only four is 2 by 2 on a tablet; every other count is three per row.
    [5, [3, 2], [3, 2], [2, 2, 1]],
    [6, [3, 3], [3, 3], [2, 2, 2]],
    [7, [4, 3], [3, 3, 1], [2, 2, 2, 1]],
    [8, [4, 4], [3, 3, 2], [2, 2, 2, 2]],
    [9, [3, 3, 3], [3, 3, 3], [2, 2, 2, 2, 1]],
    [10, [4, 4, 2], [3, 3, 3, 1], [2, 2, 2, 2, 2]],
    [11, [4, 4, 3], [3, 3, 3, 2], [2, 2, 2, 2, 2, 1]],
    [12, [4, 4, 4], [3, 3, 3, 3], [2, 2, 2, 2, 2, 2]],
    [13, [4, 4, 4, 1], [3, 3, 3, 3, 1], [2, 2, 2, 2, 2, 2, 1]],
  ];

  it.each(table)('%i cards', (count, desktop, tablet, phone) => {
    expect(stripRows(count, 'desktop')).toEqual(desktop);
    expect(stripRows(count, 'tablet')).toEqual(tablet);
    expect(stripRows(count, 'phone')).toEqual(phone);
  });
});

describe('the classes lay the cards out the way the table says', () => {
  const widths: Width[] = ['phone', 'tablet', 'desktop'];

  it('every count from 2 to 40 forms the table\'s rows at every width, every row centred', () => {
    for (let count = 2; count <= 40; count++) {
      for (const width of widths) {
        const { tracks, items } = place(count, width);
        const rows = rowsOf(items);
        expect(rows.map((r) => r.length), `${count} cards, ${width}`).toEqual(stripRows(count, width));
        for (const row of rows) {
          const left = row[0].start - 1;
          const last = row[row.length - 1];
          const right = tracks - (last.start + last.span - 1);
          expect(left, `${count} cards, ${width}: row is not centred`).toBe(right);
          // Cards in a row touch: no gap, no overlap.
          for (let i = 1; i < row.length; i++) expect(row[i].start).toBe(row[i - 1].start + row[i - 1].span);
        }
      }
    }
  });

  it('a strip of four on a desktop is the same geometry as the old four-column grid', () => {
    const layout = stripLayout(4);
    // Eight tracks, each card two of them, no card moved: with one gap value a
    // two-track card is exactly as wide as a card in a four-track grid.
    expect(layout.containerClass).toBe('mt-5 grid grid-cols-4 gap-4 sm:gap-5 lg:grid-cols-8');
    expect([0, 1, 2, 3].map(layout.itemClass)).toEqual(['col-span-2', 'col-span-2', 'col-span-2', 'col-span-2']);
    expect(place(4, 'desktop').items.map((i) => i.start)).toEqual([1, 3, 5, 7]);
  });

  it('four cards on a tablet are 2 by 2, not three and an orphan', () => {
    expect(rowsOf(place(4, 'tablet').items).map((r) => r.length)).toEqual([2, 2]);
  });

  it('four is the ONLY count that is 2 across on a tablet: six stay 3 by 2 and nine 3 by 3', () => {
    for (let count = 2; count <= 40; count++) {
      const rows = rowsOf(place(count, 'tablet').items).map((r) => r.length);
      if (count === 4) expect(rows).toEqual([2, 2]);
      else if (count > 2) expect(Math.max(...rows), `${count} cards`).toBe(3);
    }
    expect(rowsOf(place(6, 'tablet').items).map((r) => r.length)).toEqual([3, 3]);
    expect(rowsOf(place(9, 'tablet').items).map((r) => r.length)).toEqual([3, 3, 3]);
    // A strip of nine is three rows on a tablet, as it was before UX-310, not five.
    expect(stripRows(9, 'tablet')).toHaveLength(3);
  });

  it('a card that starts a short row at one width and not at the next goes back to auto-placement', () => {
    // Eight cards: 2 across on a phone, 3 + 3 + 2 on a tablet (the seventh
    // starts the centred last row), 4 + 4 on a desktop (the seventh is an
    // ordinary third card again).
    const eight = stripLayout(8);
    expect(eight.containerClass).toBe('mt-5 grid grid-cols-4 gap-4 sm:gap-5 md:grid-cols-6 lg:grid-cols-8');
    expect(eight.itemClass(6)).toBe('col-span-2 md:col-start-2 lg:col-start-auto');
    expect(place(8, 'desktop').items.map((i) => i.start)).toEqual([1, 3, 5, 7, 1, 3, 5, 7]);
    // Seven cards: the seventh is alone on a phone and on a tablet, the fifth
    // starts the desktop's row of three.
    const seven = stripLayout(7);
    expect(seven.itemClass(6)).toBe('col-span-2 col-start-2 md:col-start-3 lg:col-start-auto');
    expect(seven.itemClass(4)).toBe('col-span-2 lg:col-start-2');
  });

  it('keeps the gap the strip always had', () => {
    for (const count of [2, 4, 5, 8]) {
      expect(stripLayout(count).containerClass).toContain('mt-5 grid grid-cols-4 gap-4 sm:gap-5');
    }
  });

  it('a lone card is not a grid item: centred, about 70% on a phone, half the column from the tablet', () => {
    const layout = stripLayout(1);
    expect(layout.containerClass).toBe('mt-5 flex justify-center');
    expect(layout.itemClass(0)).toBe('w-[70%] max-w-[19rem] md:w-[max(50%,22rem)] md:max-w-full');
  });
});

describe('a larger card looks larger, and asks for its larger image only where it is larger', () => {
  it('the title and the price step up with the card', () => {
    expect(stripLayout(1).accent.title).toContain('md:text-lg');
    expect(stripLayout(1).accent.price).toContain('md:text-xl');
    expect(stripLayout(3).accent.title).toContain('xl:text-base');
    // Five, six and nine are the same three-per-row card as two or three.
    expect(stripLayout(6).accent).toEqual(stripLayout(3).accent);
    expect(stripLayout(6).accent.title).not.toContain('md:');
    // Four is larger on the tablet's 2 by 2 and the card it always was on a desktop.
    expect(stripLayout(4).accent.title).toContain('md:text-base');
    expect(stripLayout(4).accent.title).toContain('lg:text-sm');
    expect(stripLayout(4).accent.price).toContain('lg:text-base');
  });

  it('seven, eight and ten or more never make the card larger, so they add nothing to it', () => {
    for (const count of [7, 8, 10, 11, 12, 13, 16, 20, 32]) {
      expect(stripLayout(count).accent, `${count} cards`).toEqual({ body: '', title: '', price: '', meta: '' });
      expect(stripLayout(count).largeImageMedia, `${count} cards`).toBeNull();
      expect(stripLayout(count, 'blog').largeImageMedia, `${count} cards, blog`).toBeNull();
    }
  });

  it('every title size change carries its own line height (text-base would otherwise bring 1.6 with it)', () => {
    for (const count of [1, 2, 4, 5]) {
      const title = stripLayout(count).accent.title.split(' ');
      for (const cls of title.filter((c) => /:text-/.test(c))) {
        expect(title, `${count} cards: ${cls}`).toContain(`${cls.split(':')[0]}:leading-snug`);
      }
    }
  });

  it('the media query is where the layout makes the card larger than before', () => {
    expect(stripLayout(1).largeImageMedia).toBe('(min-width: 768px)');
    expect(stripLayout(2).largeImageMedia).toBe('(min-width: 1024px)');
    // Three per row on a tablet is the card at the size it always was.
    expect(stripLayout(6).largeImageMedia).toBe('(min-width: 1024px)');
    // Four across on a desktop keeps the default image; only the tablet's 2 by 2 asks for more.
    expect(stripLayout(4).largeImageMedia).toBe('(min-width: 768px) and (max-width: 1023.98px)');
  });

  it('in the blog column three cards are smaller than their default image until 1,344px', () => {
    // The blog column is the viewport less 472px from 1024px (measured: 552px
    // at 1024, 808 at 1280, 968 at 1440). The image box of a three-per-row
    // card is (column - 40) / 3 - 2.
    const box = (viewport: number) => (viewport - 472 - 40) / 3 - 2;
    expect(box(1024)).toBeLessThan(275);
    expect(box(1280)).toBeLessThan(275);
    expect(box(1343)).toBeLessThanOrEqual(275);
    expect(box(1344)).toBeGreaterThan(275);
    for (const count of [2, 3, 5, 6, 9]) {
      expect(stripLayout(count, 'blog').largeImageMedia, `${count} cards`).toBe('(min-width: 1344px)');
    }
  });

  it('the column changes when a card asks for its larger image and nothing else', () => {
    for (let count = 1; count <= 40; count++) {
      const full = stripLayout(count);
      const blog = stripLayout(count, 'blog');
      expect(blog.tier).toBe(full.tier);
      expect(blog.containerClass).toBe(full.containerClass);
      expect(blog.accent).toEqual(full.accent);
      for (let i = 0; i < count; i++) expect(blog.itemClass(i)).toBe(full.itemClass(i));
      // A lone card and the tablet's 2 by 2 are as large in the blog column as anywhere.
      if (full.tier !== 'threes') expect(blog.largeImageMedia).toBe(full.largeImageMedia);
    }
    expect(stripLayout(3)).toMatchObject({ largeImageMedia: stripLayout(3, 'full').largeImageMedia });
  });

  it('no layout asks a phone for a larger image', () => {
    for (let count = 1; count <= 40; count++) {
      for (const column of ['full', 'blog'] as const) {
        const media = stripLayout(count, column).largeImageMedia;
        if (media !== null) expect(media).toMatch(/^\(min-width: (768|1024|1344)px\)/);
      }
    }
  });
});

describe('structure', () => {
  const source = readFileSync(join(__dirname, 'strip-layout.ts'), 'utf8');

  it('every class it can return is spelled whole in the source (Tailwind only generates what it can find)', () => {
    const seen = new Set<string>();
    for (let count = 1; count <= 40; count++) {
      const layout = stripLayout(count);
      const all = [layout.containerClass, ...Object.values(layout.accent)];
      for (let i = 0; i < count; i++) all.push(layout.itemClass(i));
      for (const cls of all.join(' ').split(/\s+/).filter(Boolean)) seen.add(cls);
    }
    expect(seen.size).toBeGreaterThan(20);
    for (const cls of seen) {
      const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      expect(new RegExp(`(^|['\\s])${escaped}(['\\s]|$)`, 'm').test(source), cls).toBe(true);
    }
  });

  it('is pure: no imports at all', () => {
    expect(source).not.toMatch(/^import /m);
  });
});

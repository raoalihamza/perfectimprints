import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LARGE_CARD_GEIGER_PX, LARGE_CARD_SANITY_PX, largerCardImage } from './card-image';

/**
 * UX-310: the larger image a strip card may ask for. The card's DEFAULT
 * request is not this module's business (ProductCard.test.tsx pins it); these
 * tests hold what "larger" means for each host and that it can never invent
 * pixels or be asked for by anything but the strip grid.
 */

const GEIGER = 'https://imgsirv.geiger.com/master/101003/web/101003_1.jpg?format=webp&thumbnail=275&w=275&h=275';
const SANITY = 'https://cdn.sanity.io/images/ii96lcy9/production/70d92123a574f68d93e1d96bc24c7ca9ae6f3fa5-1500x1500.jpg';

describe('Geiger images', () => {
  it('asks for 550, the largest size every measured master holds', () => {
    expect(LARGE_CARD_GEIGER_PX).toBe(550);
    expect(largerCardImage(GEIGER)).toBe(
      'https://imgsirv.geiger.com/master/101003/web/101003_1.jpg?format=webp&thumbnail=550&w=550&h=550',
    );
  });

  it('returns null when the URL is already that large, or has no size to raise', () => {
    expect(largerCardImage(GEIGER.replace(/275/g, '550'))).toBeNull();
    expect(largerCardImage(GEIGER.replace(/275/g, '1200'))).toBeNull();
    expect(largerCardImage('https://imgsirv.geiger.com/master/101003/web/101003_1.jpg')).toBeNull();
  });

  it('is not fooled by a look-alike host', () => {
    expect(largerCardImage(GEIGER.replace('imgsirv.geiger.com', 'imgsirv.geiger.com.evil.test'))).toBeNull();
    expect(largerCardImage(`https://evil.test/?u=${GEIGER}`)).toBeNull();
    expect(largerCardImage(GEIGER.replace('https://', 'http://'))).toBeNull();
  });
});

describe("Patrick's own products (Sanity images)", () => {
  it('asks for 800 and keeps every other parameter, auto=format included', () => {
    expect(LARGE_CARD_SANITY_PX).toBe(800);
    expect(largerCardImage(`${SANITY}?w=400&fit=max&auto=format`)).toBe(`${SANITY}?w=800&fit=max&auto=format`);
  });

  it('never names more pixels than the asset has (IMG-110 guard 2)', () => {
    const small = SANITY.replace('1500x1500', '640x640');
    expect(largerCardImage(`${small}?w=400&fit=max&auto=format`)).toBe(`${small}?w=640&fit=max&auto=format`);
    const tiny = SANITY.replace('1500x1500', '390x750');
    expect(largerCardImage(`${tiny}?w=400&fit=max&auto=format`)).toBeNull();
  });

  it('leaves a URL without fit=max alone: the CDN would fabricate an upscale (IMG-110 guard 1)', () => {
    expect(largerCardImage(`${SANITY}?w=400&auto=format`)).toBeNull();
    expect(largerCardImage(`${SANITY}?w=400&h=400&fit=crop`)).toBeNull();
  });

  it('leaves a URL with no width alone: it already resolves to the original', () => {
    expect(largerCardImage(`${SANITY}?fit=max`)).toBeNull();
  });
});

describe('everything else', () => {
  it('returns null for another host, an unparseable value, or nothing', () => {
    expect(largerCardImage('https://example.com/a.jpg?w=275')).toBeNull();
    expect(largerCardImage('/placeholder-product.svg')).toBeNull();
    expect(largerCardImage('not a url')).toBeNull();
    expect(largerCardImage('')).toBeNull();
    expect(largerCardImage(null)).toBeNull();
    expect(largerCardImage(undefined)).toBeNull();
  });

  it('never returns the URL it was given', () => {
    for (const url of [GEIGER, `${SANITY}?w=400&fit=max&auto=format`, GEIGER.replace(/275/g, '550')]) {
      expect(largerCardImage(url)).not.toBe(url);
    }
  });
});

describe('structure: only the strip grid asks for a larger image', () => {
  const ROOT = join(__dirname, '..', '..');
  const SKIP = new Set(['node_modules', '.next', '.git', 'tmp', 'public', 'data']);

  function sources(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name)) continue;
      const full = join(dir, name);
      if (statSync(full).isDirectory()) sources(full, out);
      else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(full);
    }
    return out;
  }

  const files = ['app', 'components', 'lib', 'sanity'].flatMap((d) => sources(join(ROOT, d)));
  const rel = (f: string) => f.slice(ROOT.length + 1).replace(/\\/g, '/');
  const using = (needle: RegExp) =>
    files.filter((f) => needle.test(readFileSync(f, 'utf8'))).map(rel).sort();

  it('largerCardImage is called by StripCardGrid and nothing else', () => {
    expect(using(/largerCardImage\(/)).toEqual(['components/products/StripCardGrid.tsx', 'lib/products/card-image.ts']);
  });

  it('the largeImage option is passed by StripCardGrid and nothing else', () => {
    expect(using(/\blargeImage=/)).toEqual(['components/products/StripCardGrid.tsx']);
  });

  it('the strip layout is used by StripCardGrid and nothing else', () => {
    expect(using(/\bstripLayout\(/)).toEqual(['components/products/StripCardGrid.tsx', 'lib/products/strip-layout.ts']);
  });

  it('no other grid hands ProductCard a class, an accent or a larger image', () => {
    const callers = files.filter((f) => /<ProductCard\b/.test(readFileSync(f, 'utf8'))).map(rel).sort();
    expect(callers).toContain('components/category/ProductGrid.tsx');
    expect(callers).toContain('components/home/NewProductsRail.tsx');
    for (const file of callers.filter((f) => f !== 'components/products/StripCardGrid.tsx')) {
      const src = readFileSync(join(ROOT, file), 'utf8');
      for (const call of src.match(/<ProductCard\b[^>]*>/g) ?? []) {
        expect(call, file).not.toMatch(/\b(className|accent|largeImage)=/);
      }
    }
  });

  it('the card component itself names no larger size', () => {
    const card = readFileSync(join(ROOT, 'components/category/ProductCard.tsx'), 'utf8');
    expect(card).not.toMatch(/card-image/);
    expect(card).not.toMatch(/\b(550|800)\b/);
    expect(card).toContain('const IMAGE_W = 275;');
    expect(card).toContain('const imageSrc = product.imageUrl;');
  });
});

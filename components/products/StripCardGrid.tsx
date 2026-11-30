import { ProductCard } from '@/components/category/ProductCard';
import { largerCardImage } from '@/lib/products/card-image';
import type { StripCard } from '@/lib/products/strip-cards';
import { stripLayout, type StripColumn } from '@/lib/products/strip-layout';
import { ManualStripCard } from './ManualStripCard';

/**
 * The card grid every product strip renders (SNIP-150): the blog body, the
 * page-builder ProductStrip (which the landing-page template also uses) and
 * the video strip all hand it the cards `resolveStripCards` decided. Product
 * cards go through the shared ProductCard (so pricing, affiliate / internal
 * URLs and badges are exactly what every other grid shows); manual cards
 * through ManualStripCard. Renders nothing for an empty list so callers can
 * keep their own "no cards, no section" guard.
 *
 * UX-310 (2026-11-29): the grid is sized to what is in it. One card is a
 * centred featured card; two or three are larger than four and centred; five,
 * six and nine sit three to a row; and a short last row is centred instead of
 * hanging to the left. The whole table, and why it is a grid and not a flex
 * row, is lib/products/strip-layout.ts. Three things to keep true here:
 *
 *  - THE COUNT IS `cards.length`, the cards this component is about to render.
 *    The resolver has already dropped every hidden, deleted and unresolvable
 *    entry, so a strip stored with four entries of which one is gone is laid
 *    out as three, with no gap.
 *  - A LARGER CARD ASKS FOR A LARGER IMAGE HERE AND NOWHERE ELSE. The card's
 *    own default request (275px Geiger, 400px for one of Patrick's products)
 *    is what all 22,180 category pages render and is not changed; this
 *    component passes the larger copy as an option, with the media query at
 *    which the layout actually makes the card larger
 *    (lib/products/card-image.ts). Do not move that into ProductCard.
 *  - `column` IS ABOUT THE IMAGE AND NOTHING ELSE. The blog body passes
 *    `blog` because its column shares the row with the sidebar from 1024px,
 *    so three cards there are smaller than their default image until 1,344px
 *    and must not fetch the larger one before that. The rows, the placement
 *    and the text sizes are the same in every column.
 *
 * Still a server component with no state, no hooks and no data of its own, so
 * every embedding route keeps its rendering mode.
 */
export function StripCardGrid({
  cards,
  column = 'full',
}: {
  cards: readonly StripCard[];
  column?: StripColumn;
}) {
  if (cards.length === 0) return null;
  const layout = stripLayout(cards.length, column);
  const media = layout.largeImageMedia;
  return (
    <div className={layout.containerClass}>
      {cards.map((card, index) => {
        if (card.kind !== 'product') {
          return (
            <ManualStripCard
              key={card.key}
              card={card}
              className={layout.itemClass(index)}
              accent={layout.accent}
            />
          );
        }
        // No media query means this layout never makes the card larger than
        // its default image, so there is no larger copy to offer.
        const larger = media ? largerCardImage(card.product.imageUrl) : null;
        return (
          <ProductCard
            key={card.key}
            product={card.product}
            className={layout.itemClass(index)}
            accent={layout.accent}
            largeImage={larger && media ? { src: larger, media } : null}
          />
        );
      })}
    </div>
  );
}

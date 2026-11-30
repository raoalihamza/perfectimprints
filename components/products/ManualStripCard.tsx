import { urlForRenderImage } from '@/lib/sanity/client';
import type { ManualStripCardData } from '@/lib/products/strip-cards';
import type { StripCardAccent } from '@/lib/products/strip-layout';

/** The card's own class, or that plus a strip's extra classes. */
function withExtra(base: string, extra: string | undefined): string {
  return extra ? `${base} ${extra}` : base;
}

/**
 * The manual title/image/url fallback card a product strip renders for an
 * entry with no catalog match and no reference (SNIP-150). This is the exact
 * markup the blog body, page-builder ProductStrip and video strip each carried
 * inline before the shared resolver landed, moved here once so the three
 * renderers cannot drift. Its data comes pre-decided from
 * `resolveStripCards` (affiliate rewrite, internal/external, title fallback);
 * this component only lays it out.
 *
 * UX-310: `className` places the card in the strip's grid and `accent` scales
 * its title with the card, the same two options ProductCard takes from the
 * same layout (lib/products/strip-layout.ts). Its image was already requested
 * at 550px, which is as large as any strip lays a card out, so it asks for
 * nothing more.
 */
export function ManualStripCard({
  card,
  className,
  accent,
}: {
  card: ManualStripCardData;
  className?: string;
  accent?: StripCardAccent;
}) {
  const { title, image, href, isExternal } = card;
  const imageSrc = image?.asset
    ? urlForRenderImage(image).width(550).height(550).fit('crop').url()
    : null;
  const cardInner = (
    <>
      <div className="relative aspect-square overflow-hidden bg-bg-soft">
        {imageSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageSrc}
            alt={image?.alt || title}
            loading="lazy"
            className="h-full w-full object-contain p-3 transition-transform duration-200 group-hover:scale-105"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-text-muted">
            No image
          </div>
        )}
      </div>
      <div className={withExtra('flex flex-1 flex-col gap-2 p-4', accent?.body)}>
        <h3
          className={withExtra(
            'line-clamp-2 min-h-[2.6em] text-sm font-medium leading-snug text-text-primary group-hover:text-brand-red',
            accent?.title,
          )}
        >
          {title}
        </h3>
      </div>
    </>
  );
  const cardClassName = withExtra(
    'group flex flex-col overflow-hidden rounded border border-border bg-brand-white transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red focus-visible:ring-offset-2',
    className,
  );
  if (!href) {
    return <div className={cardClassName}>{cardInner}</div>;
  }
  return (
    <a
      href={href}
      target={isExternal ? '_blank' : undefined}
      rel={isExternal ? 'noopener noreferrer sponsored' : undefined}
      className={cardClassName}
    >
      {cardInner}
    </a>
  );
}

'use client';

import { useState } from 'react';

interface ProductImageProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  priority?: boolean;
  /**
   * Responsive width hint passed to the browser. Hot-linked Geiger images have no
   * srcset, so this is advisory, but it keeps the markup correct if a srcset is
   * ever added and documents the card's rendered footprint (~1 col mobile → 4 col
   * desktop, see the grid in ProductGrid).
   */
  sizes?: string;
  className?: string;
  /**
   * UX-310: a larger copy of the same picture, and the media query at which
   * the card is laid out wide enough to want it. Passed ONLY by a product
   * strip (StripCardGrid, through ProductCard); every other grid passes
   * neither, and the markup is then exactly the single `<img>` it always was.
   * Chosen by breakpoint, not by screen density, on purpose: a phone, where a
   * strip card is the same size as every other card on the site, keeps the
   * same 275px request.
   */
  largeSrc?: string;
  largeMedia?: string;
}

const PLACEHOLDER_SRC = '/placeholder-product.svg';

// Default footprint of a product card image across the responsive grid
// (1 col < 640px, 2 col < 768px, 3 col < 1024px, 4 col above).
const DEFAULT_SIZES =
  '(max-width: 640px) 92vw, (max-width: 768px) 46vw, (max-width: 1024px) 30vw, 275px';

export function ProductImage({
  src,
  alt,
  width,
  height,
  priority = false,
  sizes = DEFAULT_SIZES,
  className,
  largeSrc,
  largeMedia,
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);
  const finalSrc = failed ? PLACEHOLDER_SRC : src;

  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={finalSrc}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      // The first row of cards is the likely LCP candidate on category pages —
      // load it eagerly with high fetch priority; everything below the fold stays
      // lazy so it never competes with the LCP image for bandwidth.
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      className={className}
      onError={() => {
        if (!failed) setFailed(true);
      }}
    />
  );

  // UX-310: the larger copy rides in a <source>, so the <img> above keeps the
  // default request as its own `src` (the fallback, and what every width
  // outside `largeMedia` loads). `contents` takes the <picture> box out of the
  // layout, so the image sizes against the card's square exactly as a bare
  // <img> does. Once the image has failed, the placeholder is rendered alone:
  // a <source> left in place would keep overriding it.
  if (largeSrc && largeMedia && !failed) {
    return (
      <picture className="contents">
        <source media={largeMedia} srcSet={largeSrc} />
        {image}
      </picture>
    );
  }
  return image;
}

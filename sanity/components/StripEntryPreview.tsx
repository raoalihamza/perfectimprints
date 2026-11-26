/**
 * The row of a Geiger product in a product-strip list shows its NAME (UX-301).
 *
 * This is the preview component of the shared `blogProduct` entry type, so it
 * draws that entry's row everywhere the type is listed: the blog body's
 * product block, the page-builder product strip, landing-page related
 * products, video related products and product-page related products. It
 * looks the entry's SKU up in the build-time product list (the list the
 * picker above it searches, loaded once per Studio tab) and hands the Studio's
 * own preview a better title and subtitle. Everything else about the row, its
 * picture, its menu, drag to reorder, is the default preview, rendered through
 * `renderDefault`.
 *
 * When there is nothing better to show, it renders the default preview with
 * the props it was given, untouched: an entry with no SKU (a manual card), the
 * moment before the list has loaded, a list that could not be loaded, a SKU
 * the list does not hold. So the worst case is exactly the row as it was.
 *
 * DISPLAY ONLY: a preview component receives no `onChange` and this file takes
 * nothing from the form API that could write. The stored entry is unchanged.
 *
 * Studio-only: plain React, no @sanity/ui.
 */
import { useEffect, useState } from 'react';
import type { PreviewProps } from 'sanity';
import { findInProductList, loadProductList, peekProductList, type ProductList } from './product-list';
import { skuFromPreview, stripRowLabel } from './strip-row-label';

export function BlogProductPreview(props: PreviewProps) {
  const sku = skuFromPreview(props as PreviewProps & { sku?: unknown });
  // Already loaded (by the picker, or by an earlier row): the name is there on
  // the first paint, with no flash of the number.
  const [list, setList] = useState<ProductList | null>(() => peekProductList());

  useEffect(() => {
    if (!sku || list) return;
    let alive = true;
    void loadProductList().then((result) => {
      if (alive && result) setList(result);
    });
    return () => {
      alive = false;
    };
  }, [sku, list]);

  const label = sku ? stripRowLabel(sku, findInProductList(list, sku)) : null;
  if (!label) return props.renderDefault(props);
  return props.renderDefault({ ...props, title: label.title, subtitle: label.subtitle });
}

export default BlogProductPreview;

import { LaImage } from "../api";

/** Label shown for an image in lists: filename, else the file part of its source. */
export function imageDisplayName(im: LaImage): string {
  return im.filename || im.image_source.split("/").pop() || `image-${im.id}`;
}

export type ImageSearchEntry = {
  im: LaImage;
  /** Position in the full image list, kept so filtering never breaks navigation. */
  index: number;
  name: string;
};

export function buildImageSearchEntries(images: LaImage[]): ImageSearchEntry[] {
  return images.map((im, index) => ({ im, index, name: imageDisplayName(im) }));
}

/**
 * Matches on name, image id, or the frame number shown in the list. Any one of them
 * is enough, so `12` finds both image id 12 and frame 12.
 */
export function filterImageSearchEntries(
  entries: ImageSearchEntry[],
  query: string,
): ImageSearchEntry[] {
  const q = query.trim().replace(/^#/, "").toLowerCase();
  if (!q) return entries;
  return entries.filter(
    (e) =>
      e.name.toLowerCase().includes(q) ||
      String(e.im.id).includes(q) ||
      String(e.index + 1) === q,
  );
}

/**
 * Next (dir = 1) or previous (dir = -1) full-list index among the filtered `visible`
 * indices (ascending). Returns `from` when there is nothing further that way.
 */
export function stepVisibleIndex(visible: number[], from: number, dir: 1 | -1): number {
  if (dir > 0) return visible.find((i) => i > from) ?? from;
  for (let k = visible.length - 1; k >= 0; k--) if (visible[k] < from) return visible[k];
  return from;
}

/**
 * Progress-bar model: over the filtered list when a filter is active, else the full list.
 * `toIndex` maps a slider value back to a full-list index.
 */
export function filteredProgress(visible: number[], total: number, idx: number, filterActive: boolean) {
  if (!filterActive) {
    return {
      pos: idx + 1,
      count: total,
      max: Math.max(0, total - 1),
      value: idx,
      pct: total ? Math.round(((idx + 1) / total) * 100) : 0,
      toIndex: (v: number) => v,
    };
  }
  const at = visible.indexOf(idx);
  const value = at >= 0 ? at : Math.max(0, visible.findIndex((i) => i > idx));
  return {
    pos: at >= 0 ? at + 1 : null,
    count: visible.length,
    max: Math.max(0, visible.length - 1),
    value,
    pct: visible.length && at >= 0 ? Math.round(((at + 1) / visible.length) * 100) : 0,
    toIndex: (v: number) => visible[v] ?? idx,
  };
}

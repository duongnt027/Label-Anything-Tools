import { api, Box } from "../api";
import { getBoxTrackId } from "./boxTrack";

export type BoxesCache = Map<number, Box[]>;

/**
 * Mutation counter per image. A fetch that started before a mutation carries a stale
 * list, so it must not overwrite the entry the mutation produced.
 */
const mutationGenerations = new WeakMap<BoxesCache, Map<number, number>>();

function generationOf(cache: BoxesCache, imageId: number): number {
  return mutationGenerations.get(cache)?.get(imageId) ?? 0;
}

function bumpGeneration(cache: BoxesCache, imageId: number): void {
  let gens = mutationGenerations.get(cache);
  if (!gens) {
    gens = new Map();
    mutationGenerations.set(cache, gens);
  }
  gens.set(imageId, (gens.get(imageId) ?? 0) + 1);
}

async function fetchInto(cache: BoxesCache, imageId: number, url: string): Promise<Box[]> {
  const hit = cache.get(imageId);
  if (hit) return hit;
  const gen = generationOf(cache, imageId);
  const boxes = await api<Box[]>(url);
  if (generationOf(cache, imageId) === gen) cache.set(imageId, boxes);
  return boxes;
}

export function fetchJobImageBoxes(
  jobId: string | number,
  imageId: number,
  cache: BoxesCache,
): Promise<Box[]> {
  return fetchInto(cache, imageId, `/api/jobs/${jobId}/images/${imageId}/boxes`);
}

export function fetchImageBoxes(imageId: number, cache: BoxesCache): Promise<Box[]> {
  return fetchInto(cache, imageId, `/api/images/${imageId}/boxes`);
}

export function prefetchJobImageBoxes(
  jobId: string | number,
  imageId: number,
  cache: BoxesCache,
): void {
  if (cache.has(imageId)) return;
  void fetchJobImageBoxes(jobId, imageId, cache).catch(() => {});
}

export function prefetchImageBoxes(imageId: number, cache: BoxesCache): void {
  if (cache.has(imageId)) return;
  void fetchImageBoxes(imageId, cache).catch(() => {});
}

export function invalidateBoxesCache(cache: BoxesCache, imageIds: Iterable<number>): void {
  for (const id of imageIds) {
    cache.delete(id);
    bumpGeneration(cache, id);
  }
}

export function appendBoxToCache(cache: BoxesCache, imageId: number, box: Box): void {
  const cur = cache.get(imageId);
  bumpGeneration(cache, imageId);
  // Without an existing entry we only know about this one box, not the whole image.
  // Seeding the cache with it would hide every other box until the next invalidation.
  if (!cur) return;
  if (cur.some((b) => b.id === box.id)) return;
  cache.set(imageId, [...cur, box]);
}

export function stripTrackFromCache(cache: BoxesCache, trackId: string, imageIds: Iterable<number>): void {
  for (const id of imageIds) {
    const list = cache.get(id);
    if (!list?.length) continue;
    const filtered = list.filter((b) => getBoxTrackId(b.details) !== trackId);
    if (filtered.length !== list.length) {
      bumpGeneration(cache, id);
      cache.set(id, filtered);
    }
  }
}

export async function fetchJobImageBoxesFresh(
  jobId: string | number,
  imageId: number,
  cache: BoxesCache,
): Promise<Box[]> {
  invalidateBoxesCache(cache, [imageId]);
  return fetchJobImageBoxes(jobId, imageId, cache);
}

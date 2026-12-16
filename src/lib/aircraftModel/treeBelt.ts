import type { Degrees } from '@/types/units';

/** The kind of woodland that grows at a latitude; each is one of X-Plane's forests. */
export type TreeBelt = 'taiga' | 'mixed' | 'broadleaf' | 'mediterranean' | 'tropical';
export const TREE_BELTS: readonly TreeBelt[] = [
  'taiga',
  'mixed',
  'broadleaf',
  'mediterranean',
  'tropical',
];
/**
 * The woodland to draw round the apron at a latitude. Latitude alone: a first cut that keeps
 * palms out of Norway and firs out of Singapore, and knows nothing of deserts or mountains.
 */
export function treeBeltAt(latitude: Degrees): TreeBelt {
  const fromEquator = Math.abs(latitude);
  if (fromEquator >= 58) return 'taiga';
  if (fromEquator >= 47) return 'mixed';
  if (fromEquator >= 36) return 'broadleaf';
  if (fromEquator >= 24) return 'mediterranean';
  return 'tropical';
}

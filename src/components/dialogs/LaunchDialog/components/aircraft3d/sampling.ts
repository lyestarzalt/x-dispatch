/**
 * Points that fill the unit square evenly however many are taken (the R2 sequence), for spreading
 * a few samples over a pixel or over the face of a lamp.
 */
const PLASTIC = 1.324717957244746;
const STEP_U = 1 / PLASTIC;
const STEP_V = 1 / (PLASTIC * PLASTIC);

export function inUnitSquare(sample: number): [number, number] {
  return [(0.5 + sample * STEP_U) % 1, (0.5 + sample * STEP_V) % 1];
}

/** An offset within one pixel, centred: each component in [-0.5, 0.5). */
export function withinPixel(sample: number): [number, number] {
  const [u, v] = inUnitSquare(sample);
  return [u - 0.5, v - 0.5];
}

/** A point on a disc of this radius, evenly spread over its area. */
export function onDisc(sample: number, radius: number): [number, number] {
  const [u, v] = inUnitSquare(sample);
  const distance = radius * Math.sqrt(u);
  const angle = 2 * Math.PI * v;
  return [distance * Math.cos(angle), distance * Math.sin(angle)];
}

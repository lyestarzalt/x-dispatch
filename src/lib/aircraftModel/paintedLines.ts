import type { Meters } from '@/types/units';

/** Paint lies this far over the concrete, under the polygon offset that keeps it on top. */
const PAINT_LIFT: Meters = 0.02;

/**
 * The strip of a painted line's texture (a `.lin`, see `parsePaintedLine`): `left` to `right`
 * as shares of the texture's width, and the ground the whole texture covers across the line
 * and along it.
 */
export interface PaintStrip {
  left: number;
  right: number;
  covers: [Meters, Meters];
}

/**
 * Painted lines as flat ribbons on the ground, two triangles a stretch, faced up: each as wide
 * as its strip covers, the strip across it and the texture repeating along it from its start,
 * as X-Plane lays a line. Corners are mitred, so a bend keeps the line's width.
 */
export function paintRibbons(lines: { points: [Meters, Meters][]; strip: PaintStrip }[]): {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
} {
  const positions: number[] = [];
  const uvs: number[] = [];
  for (const { points, strip } of lines) {
    if (points.length < 2) continue;
    const half = ((strip.right - strip.left) * strip.covers[0]) / 2;
    // Each point's two edges: its side (the left of the way the line runs) out by half the width.
    const edges = points.map((point, i) => {
      const before = points[Math.max(0, i - 1)] as [Meters, Meters];
      const after = points[Math.min(points.length - 1, i + 1)] as [Meters, Meters];
      const dx = after[0] - before[0];
      const dz = after[1] - before[1];
      const length = Math.hypot(dx, dz) || 1;
      const side: [number, number] = [dz / length, -dx / length];
      let reach = half;
      if (i > 0 && i < points.length - 1) {
        // The mitre: along the bisector, longer by how sharply the line turns.
        const inLength = Math.hypot(point[0] - before[0], point[1] - before[1]) || 1;
        const inSide: [number, number] = [
          (point[1] - before[1]) / inLength,
          -(point[0] - before[0]) / inLength,
        ];
        const cos = side[0] * inSide[0] + side[1] * inSide[1];
        reach = half / Math.max(0.25, cos);
      }
      return {
        left: [point[0] + side[0] * reach, point[1] + side[1] * reach] as const,
        right: [point[0] - side[0] * reach, point[1] - side[1] * reach] as const,
      };
    });
    let along = 0;
    for (let i = 0; i + 1 < points.length; i++) {
      const a = edges[i] as (typeof edges)[number];
      const b = edges[i + 1] as (typeof edges)[number];
      const from = points[i] as [Meters, Meters];
      const to = points[i + 1] as [Meters, Meters];
      const v0 = along / strip.covers[1];
      along += Math.hypot(to[0] - from[0], to[1] - from[1]);
      const v1 = along / strip.covers[1];
      const corner = (edge: readonly [number, number], u: number, v: number) => {
        positions.push(edge[0], PAINT_LIFT, edge[1]);
        uvs.push(u, v);
      };
      // Counter-clockwise seen from above (y up, so x then -z), to face the sky.
      corner(a.left, strip.left, v0);
      corner(a.right, strip.right, v0);
      corner(b.right, strip.right, v1);
      corner(a.left, strip.left, v0);
      corner(b.right, strip.right, v1);
      corner(b.left, strip.left, v1);
    }
  }
  const normals = new Float32Array(positions.length);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  return { positions: new Float32Array(positions), normals, uvs: new Float32Array(uvs) };
}

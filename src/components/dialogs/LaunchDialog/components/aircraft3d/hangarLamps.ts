import type { HangarLight } from '@/types/aircraftModel';

/**
 * The hangar's lamps hang in rows along the hall. Each lamp that casts a shadow costs a shadow
 * map on every pixel, and a material has room for only a few, so neighbours in a row are joined
 * two by two: one light midway between them with the output of both.
 */
export interface PairedLamp extends HangarLight {
  /** The lamps this light stands for. */
  lamps: HangarLight[];
}

export function pairLamps(lamps: HangarLight[]): PairedLamp[] {
  const rows = new Map<number, HangarLight[]>();
  for (const lamp of lamps) {
    const row = Math.round(lamp.position[0]);
    rows.set(row, [...(rows.get(row) ?? []), lamp]);
  }
  const paired: PairedLamp[] = [];
  for (const row of rows.values()) {
    row.sort((a, b) => a.position[2] - b.position[2]);
    for (let i = 0; i < row.length; i += 2) {
      const first = row[i];
      const second = row[i + 1];
      if (!first) continue;
      if (!second) {
        paired.push({ ...first, lamps: [first] });
        continue;
      }
      paired.push({
        ...first,
        lamps: [first, second],
        position: [
          (first.position[0] + second.position[0]) / 2,
          (first.position[1] + second.position[1]) / 2,
          (first.position[2] + second.position[2]) / 2,
        ],
        intensity: first.intensity + second.intensity,
      });
    }
  }
  return paired;
}

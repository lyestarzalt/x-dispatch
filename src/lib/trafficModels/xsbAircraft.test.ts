import { describe, expect, it } from 'vitest';
import { parseXsbAircraft } from './xsbAircraft';

// Lines as the Bluebell Airbus package's index has them.
const INDEX = `EXPORT_NAME __Bluebell_Airbus

OBJ8_AIRCRAFT A320_BAW
OBJ8 SOLID YES __Bluebell_Airbus/A320/A320_BAW.obj
VERT_OFFSET 3.5
AIRLINE A320 BAW

OBJ8_AIRCRAFT A306_UPS
OBJ8 SOLID YES __Bluebell_Airbus:A306:A306_UPS.obj A306_UPS.png A306_LIT.png
VERT_OFFSET 4.61
ICAO A306
AIRLINE A306 UPS
LIVERY A306 UPS OLD

OBJ8_AIRCRAFT BROKEN
VERT_OFFSET 1
ICAO B738
`;

describe('parseXsbAircraft', () => {
  const parsed = parseXsbAircraft(INDEX);

  it('reads the export name other packages reach the files by', () => {
    expect(parsed.exportName).toBe('__Bluebell_Airbus');
  });

  it('reads a model with its object, height above the ground and airline', () => {
    expect(parsed.aircraft[0]).toEqual({
      id: 'A320_BAW',
      object: { exportName: '__Bluebell_Airbus', path: 'A320/A320_BAW.obj' },
      texture: null,
      vertOffsetM: 3.5,
      matches: [{ type: 'A320', airline: 'BAW' }],
    });
  });

  it('reads a path parted by colons, a texture of its own and every match line', () => {
    expect(parsed.aircraft[1]).toMatchObject({
      object: { exportName: '__Bluebell_Airbus', path: 'A306/A306_UPS.obj' },
      texture: 'A306_UPS.png',
      matches: [
        { type: 'A306', airline: null },
        { type: 'A306', airline: 'UPS' },
        { type: 'A306', airline: 'UPS' },
      ],
    });
  });

  it('leaves out a model that names no object', () => {
    expect(parsed.aircraft.map((entry) => entry.id)).toEqual(['A320_BAW', 'A306_UPS']);
  });
});

import { describe, expect, it } from 'vitest';
import { mapPlanEdit } from './mapEdit';

// EGLL to LFPG by way of the DVR and ABB VORs.
const DVR = { latitude: 51.1625, longitude: 1.3592 };
const ABB = { latitude: 50.1351, longitude: 1.8547 };
const enroute = [DVR, ABB];

describe('mapPlanEdit', () => {
  it('adds a navaid by its ident', () => {
    const edit = mapPlanEdit(
      { latitude: 50.9989, longitude: 1.9233 },
      { kind: 'vor', label: 'BNE 113.80', ident: 'BNE' },
      enroute
    );
    expect(edit).toEqual({ token: 'BNE', removeIndex: null, airport: null });
  });

  it('adds open map by its coordinates', () => {
    const edit = mapPlanEdit({ latitude: 50.5, longitude: 1.25 }, null, enroute);
    expect(edit.token).toBe('50.5000/1.2500');
    expect(edit.removeIndex).toBeNull();
  });

  it('offers to remove an enroute waypoint, not to add it again', () => {
    const edit = mapPlanEdit(ABB, { kind: 'waypoint', label: 'ABB', inPlan: true }, enroute);
    expect(edit).toEqual({ token: null, removeIndex: 1, airport: null });
  });

  it('removes a waypoint clicked through the navaid layer', () => {
    const edit = mapPlanEdit(DVR, { kind: 'vor', label: 'DVR 114.95', ident: 'DVR' }, enroute);
    expect(edit).toEqual({ token: null, removeIndex: 0, airport: null });
  });

  it('leaves a plan waypoint the route text does not name alone', () => {
    // A fix of the arrival procedure: drawn with the plan, not part of the enroute text.
    const edit = mapPlanEdit(
      { latitude: 49.6, longitude: 2.2 },
      { kind: 'waypoint', label: 'MOPAR', inPlan: true },
      enroute
    );
    expect(edit).toEqual({ token: null, removeIndex: null, airport: null });
  });

  it('makes an airport an end of the plan, never a route point', () => {
    const point = { latitude: 50.9621, longitude: 1.9548 };
    const edit = mapPlanEdit(
      point,
      { kind: 'airport', label: 'LFAC', ident: 'LFAC', name: 'Calais-Dunkerque' },
      enroute
    );
    expect(edit).toEqual({
      token: null,
      removeIndex: null,
      airport: { icao: 'LFAC', name: 'Calais-Dunkerque', ...point },
    });
  });
});

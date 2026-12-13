import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/ofp-v2.json';
import { slimOfp } from './ofp';
import { draftFromOfp } from './planDraft';

const ofp = slimOfp(fixture);
const noNames = () => undefined;

describe('draftFromOfp', () => {
  // OTHH 34R to KJFK 31L, no SID, STAR PARCH4 from ENE, NAT J written out as coordinates.
  it('opens the planner on the OFP: ends, runways, cruise, alternate and filed procedures', () => {
    const draft = draftFromOfp(ofp, (icao) => (icao === 'OTHH' ? 'Hamad Intl' : undefined));
    expect(draft).not.toBeNull();
    expect(draft!.departure).toEqual({
      icao: 'OTHH',
      name: 'Hamad Intl',
      latitude: 25.274444,
      longitude: 51.608333,
      runway: '34R',
    });
    expect(draft!.arrival).toMatchObject({ icao: 'KJFK', runway: '31L' });
    expect(draft!.alternate).toMatchObject({
      icao: 'KPHL',
      latitude: 39.872083,
      longitude: -75.240664,
    });
    expect(draft!.cruiseAltitudeFt).toBe(34000);
    expect(draft!.filed).toEqual({ star: { name: 'PARCH4', transition: 'ENE' } });
  });

  it('takes the route with the oceanic track as coordinates, the STAR left to its picker', () => {
    const draft = draftFromOfp(ofp, noNames)!;
    expect(draft.routeText).toBe(
      'PATOM L934 DAVUS L602 TASMI DCT GADSI DCT ODALI UL852 NEGEM DCT ARGES DCT TEGRI DCT ' +
        'BEGLA DCT DITIS DCT SOPGA DCT VARIK DCT KATCE DCT RAVLO Y70 OTBED L60 PENIL M144 ' +
        'BAGSO DCT DUB DCT LIMRI DCT 53N020W 5430N03000W 55N040W 5330N05000W DCT PELTU N592A ' +
        'TOPPS DCT ENE'
    );
  });

  it('drops the SID name, the airports and the outer DCT a route may carry', () => {
    const general = {
      ...ofp.general,
      sid_ident: 'DAR1A',
      sid_trans: 'PATOM',
      route_navigraph: 'OTHH DAR1A PATOM L934 DAVUS DCT ENE PARCH4 KJFK',
    };
    const draft = draftFromOfp({ ...ofp, general }, noNames)!;
    expect(draft.routeText).toBe('PATOM L934 DAVUS DCT ENE');
    expect(draft.filed.sid).toEqual({ name: 'DAR1A', transition: 'PATOM' });
  });

  it('falls back to the filed route when the OFP has no Navigraph route', () => {
    const general = { ...ofp.general, route_navigraph: '', route: 'DCT PATOM L934 DAVUS' };
    expect(draftFromOfp({ ...ofp, general }, noNames)!.routeText).toBe('PATOM L934 DAVUS');
  });

  it('is null when an airport has no position', () => {
    const origin = { ...ofp.origin, pos_lat: '' };
    expect(draftFromOfp({ ...ofp, origin }, noNames)).toBeNull();
  });
});

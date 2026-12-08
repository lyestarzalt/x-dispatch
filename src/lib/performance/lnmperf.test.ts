import { describe, expect, it } from 'vitest';
import { parseLnmperf, writeLnmperf } from './lnmperf';
import type { AircraftPerformance } from './types';

/** A narrow-body jet profile in pounds, in the shape the format's schema fixes. */
const JET_LBS = `<?xml version="1.0" encoding="UTF-8"?>
<LittleNavmap xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="https://www.littlenavmap.org/schema/lnmperf.xsd">
  <AircraftPerf>
    <Header>
      <CreationDate>2024-03-02T10:15:00</CreationDate>
      <FileVersion>1.0</FileVersion>
      <ProgramName>Other program</ProgramName>
      <ProgramVersion>3.0.1</ProgramVersion>
      <Documentation>https://www.littlenavmap.org/lnmperf.html</Documentation>
    </Header>
    <Options>
      <Name>Boeing 737-800 &amp; winglets</Name>
      <AircraftType>b738</AircraftType>
      <Description>Line 1
Line 2</Description>
      <FuelAsVolume>0</FuelAsVolume>
      <JetFuel>1</JetFuel>
    </Options>
    <Perf>
      <ContingencyFuelPercent>5.0</ContingencyFuelPercent>
      <ExtraFuelLbsGal>500.0</ExtraFuelLbsGal>
      <MinRunwayLengthFt>6000.0</MinRunwayLengthFt>
      <ReserveFuelLbsGal>6000.0</ReserveFuelLbsGal>
      <RunwayType>HARD</RunwayType>
      <TaxiFuelLbsGal>600.0</TaxiFuelLbsGal>
      <UsableFuelLbsGal>46000.0</UsableFuelLbsGal>
      <Alternate>
        <FuelFlowLbsGalPerHour>0.0</FuelFlowLbsGalPerHour>
        <SpeedKtsTAS>0.0</SpeedKtsTAS>
      </Alternate>
      <Climb>
        <FuelFlowLbsGalPerHour>9000.0</FuelFlowLbsGalPerHour>
        <SpeedKtsTAS>290.0</SpeedKtsTAS>
        <VertSpeedFtPerMin>2300.0</VertSpeedFtPerMin>
      </Climb>
      <Cruise>
        <FuelFlowLbsGalPerHour>5300.0</FuelFlowLbsGalPerHour>
        <SpeedKtsTAS>452.0</SpeedKtsTAS>
      </Cruise>
      <Descent>
        <FuelFlowLbsGalPerHour>2200.0</FuelFlowLbsGalPerHour>
        <SpeedKtsTAS>290.0</SpeedKtsTAS>
        <VertSpeedFtPerMin>-2000.0</VertSpeedFtPerMin>
      </Descent>
    </Perf>
  </AircraftPerf>
</LittleNavmap>
`;

/** A piston single in US gallons of avgas. */
const PISTON_GAL = JET_LBS.replace(
  '<FuelAsVolume>0</FuelAsVolume>',
  '<FuelAsVolume>1</FuelAsVolume>'
)
  .replace('<JetFuel>1</JetFuel>', '<JetFuel>0</JetFuel>')
  .replace(
    '<UsableFuelLbsGal>46000.0</UsableFuelLbsGal>',
    '<UsableFuelLbsGal>53.0</UsableFuelLbsGal>'
  )
  .replace(
    '<ReserveFuelLbsGal>6000.0</ReserveFuelLbsGal>',
    '<ReserveFuelLbsGal>8.0</ReserveFuelLbsGal>'
  )
  .replace('<TaxiFuelLbsGal>600.0</TaxiFuelLbsGal>', '<TaxiFuelLbsGal>1.0</TaxiFuelLbsGal>')
  .replace('<ExtraFuelLbsGal>500.0</ExtraFuelLbsGal>', '<ExtraFuelLbsGal>0.0</ExtraFuelLbsGal>')
  .replace(
    '<Cruise>\n        <FuelFlowLbsGalPerHour>5300.0</FuelFlowLbsGalPerHour>',
    '<Cruise>\n        <FuelFlowLbsGalPerHour>8.5</FuelFlowLbsGalPerHour>'
  );

describe('parseLnmperf', () => {
  it('reads a jet profile given in pounds', () => {
    const result = parseLnmperf(JET_LBS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const p = result.profile;
    expect(p.name).toBe('Boeing 737-800 & winglets');
    expect(p.aircraftType).toBe('B738');
    expect(p.description).toBe('Line 1\nLine 2');
    expect(p.fuelType).toBe('jet');
    expect(p.fuelAsVolume).toBe(false);
    expect(p.usableFuelLbs).toBe(46000);
    expect(p.reserveFuelLbs).toBe(6000);
    expect(p.taxiFuelLbs).toBe(600);
    expect(p.extraFuelLbs).toBe(500);
    expect(p.contingencyPercent).toBe(5);
    expect(p.minRunwayLengthFt).toBe(6000);
    expect(p.runwayType).toBe('HARD');
    expect(p.climb).toEqual({ speedKt: 290, fuelFlowLbsPerHour: 9000, verticalSpeedFpm: 2300 });
    expect(p.cruise).toEqual({ speedKt: 452, fuelFlowLbsPerHour: 5300 });
    // The file writes the descent rate negative; the model keeps the magnitude.
    expect(p.descent).toEqual({ speedKt: 290, fuelFlowLbsPerHour: 2200, verticalSpeedFpm: 2000 });
    expect(p.alternate).toEqual({ speedKt: 0, fuelFlowLbsPerHour: 0 });
  });

  it('turns gallons of avgas into pounds at 6.0 lb per gallon', () => {
    const result = parseLnmperf(PISTON_GAL);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.profile.fuelAsVolume).toBe(true);
    expect(result.profile.fuelType).toBe('avgas');
    expect(result.profile.usableFuelLbs).toBeCloseTo(318, 6);
    expect(result.profile.reserveFuelLbs).toBeCloseTo(48, 6);
    expect(result.profile.cruise.fuelFlowLbsPerHour).toBeCloseTo(51, 6);
  });

  it('rejects a file that is not a performance file', () => {
    expect(parseLnmperf('<LittleNavmap><Flightplan/></LittleNavmap>')).toEqual({
      ok: false,
      error: 'notLnmperf',
    });
    expect(parseLnmperf('')).toEqual({ ok: false, error: 'notLnmperf' });
  });

  it('names the field a file is missing or cannot read', () => {
    expect(parseLnmperf(JET_LBS.replace(/<AircraftType>.*<\/AircraftType>/, ''))).toEqual({
      ok: false,
      error: 'missingField',
      field: 'AircraftType',
    });
    expect(
      parseLnmperf(
        JET_LBS.replace('<SpeedKtsTAS>452.0</SpeedKtsTAS>', '<SpeedKtsTAS>fast</SpeedKtsTAS>')
      )
    ).toEqual({ ok: false, error: 'badNumber', field: 'Cruise/SpeedKtsTAS' });
  });
});

describe('writeLnmperf', () => {
  const header = {
    programName: 'X-Dispatch',
    programVersion: '2.24.0',
    now: new Date(2026, 11, 8, 9, 5, 3),
  };

  it('writes a document the reader turns back into the same profile', () => {
    for (const source of [JET_LBS, PISTON_GAL]) {
      const parsed = parseLnmperf(source);
      if (!parsed.ok) throw new Error(parsed.error);
      const again = parseLnmperf(writeLnmperf(parsed.profile, header));
      if (!again.ok) throw new Error(again.error);
      const close = (a: AircraftPerformance, b: AircraftPerformance) => {
        const flat = (p: AircraftPerformance) =>
          JSON.stringify(p, (_, v) => (typeof v === 'number' ? Math.round(v * 1000) : v));
        expect(flat(a)).toBe(flat(b));
      };
      close(again.profile, parsed.profile);
    }
  });

  it('keeps the file in gallons when it came in gallons, with the descent rate negative', () => {
    const parsed = parseLnmperf(PISTON_GAL);
    if (!parsed.ok) throw new Error(parsed.error);
    const xml = writeLnmperf(parsed.profile, header);
    expect(xml).toContain('<FuelAsVolume>1</FuelAsVolume>');
    expect(xml).toContain('<JetFuel>0</JetFuel>');
    expect(xml).toContain('<UsableFuelLbsGal>53.0</UsableFuelLbsGal>');
    expect(xml).toContain('<VertSpeedFtPerMin>-2000.0</VertSpeedFtPerMin>');
    expect(xml).toContain('<CreationDate>2026-12-08T09:05:03</CreationDate>');
    expect(xml).toContain('<ProgramName>X-Dispatch</ProgramName>');
    expect(xml).toContain('<Name>Boeing 737-800 &amp; winglets</Name>');
  });
});

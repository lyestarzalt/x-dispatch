/**
 * The `.lnmperf` aircraft performance file: one XML document, `LittleNavmap/AircraftPerf`
 * with `Header`, `Options` and `Perf` sections. Fuel figures are pounds or US gallons as
 * `Options/FuelAsVolume` says; the model keeps pounds and converts on the way in and out.
 * The schema has no attributes and no repeated elements, so the reader walks a path of
 * element names into the first match at each level.
 */
import { escapeHtml, unescapeXml } from '@/lib/utils/escape';
import { LBS_PER_GAL_AVGAS, LBS_PER_GAL_JET_A } from '@/lib/utils/units/constants';
import type { Feet, FeetPerMinute, Knots, Pounds, PoundsPerHour } from '@/types/units';
import type { AircraftPerformance, FuelType, RunwayType } from './types';

export type LnmperfError = 'notLnmperf' | 'missingField' | 'badNumber';

export type LnmperfParse =
  { ok: true; profile: AircraftPerformance } | { ok: false; error: LnmperfError; field?: string };

const RUNWAY_TYPES: readonly RunwayType[] = ['SOFT', 'HARD', 'WATER', 'WATERLAND'];
const FORMAT_DOCUMENTATION = 'https://www.littlenavmap.org/lnmperf.html';

function lbsPerGallon(fuelType: FuelType): number {
  return fuelType === 'jet' ? LBS_PER_GAL_JET_A : LBS_PER_GAL_AVGAS;
}

/** The inner text of the first `<name>` element inside `xml`, or null when there is none. */
function element(xml: string, name: string): string | null {
  // The root carries namespace attributes; every other element is bare.
  const open = new RegExp(`<${name}(?:\\s[^>]*)?>`).exec(xml);
  if (!open) return null;
  const start = open.index + open[0].length;
  const close = xml.indexOf(`</${name}>`, start);
  return close < 0 ? null : xml.slice(start, close);
}

function elementAt(xml: string, path: string[]): string | null {
  let scope: string | null = xml;
  for (const name of path) {
    scope = element(scope, name);
    if (scope === null) return null;
  }
  return scope;
}

class MissingField extends Error {
  constructor(
    readonly field: string,
    readonly error: LnmperfError
  ) {
    super(field);
  }
}

function text(xml: string, path: string[]): string {
  const value = elementAt(xml, path);
  if (value === null) throw new MissingField(path.join('/'), 'missingField');
  return unescapeXml(value.trim());
}

function optionalText(xml: string, path: string[]): string {
  const value = elementAt(xml, path);
  return value === null ? '' : unescapeXml(value.trim());
}

function number(xml: string, path: string[]): number {
  const raw = text(xml, path);
  const value = Number(raw);
  if (raw === '' || !Number.isFinite(value)) throw new MissingField(path.join('/'), 'badNumber');
  return value;
}

function bool(xml: string, path: string[]): boolean {
  const raw = text(xml, path).toLowerCase();
  return raw === '1' || raw === 'true';
}

export function parseLnmperf(xml: string): LnmperfParse {
  const perf = elementAt(xml, ['LittleNavmap', 'AircraftPerf']);
  if (perf === null) return { ok: false, error: 'notLnmperf' };
  try {
    const options = text(perf, ['Options']);
    const figures = text(perf, ['Perf']);
    const fuelType: FuelType = bool(options, ['JetFuel']) ? 'jet' : 'avgas';
    const fuelAsVolume = bool(options, ['FuelAsVolume']);
    const toLbs = fuelAsVolume ? lbsPerGallon(fuelType) : 1;
    const fuel = (path: string[]) => (number(figures, path) * toLbs) as Pounds;
    const flow = (stage: string) =>
      (number(figures, [stage, 'FuelFlowLbsGalPerHour']) * toLbs) as PoundsPerHour;
    const speed = (stage: string) => number(figures, [stage, 'SpeedKtsTAS']) as Knots;
    const rate = (stage: string) =>
      Math.abs(number(figures, [stage, 'VertSpeedFtPerMin'])) as FeetPerMinute;
    const runwayRaw = text(figures, ['RunwayType']).toUpperCase() as RunwayType;
    const runwayType = RUNWAY_TYPES.includes(runwayRaw) ? runwayRaw : 'HARD';
    return {
      ok: true,
      profile: {
        name: optionalText(options, ['Name']),
        aircraftType: text(options, ['AircraftType']).toUpperCase(),
        description: optionalText(options, ['Description']),
        fuelType,
        fuelAsVolume,
        usableFuelLbs: fuel(['UsableFuelLbsGal']),
        reserveFuelLbs: fuel(['ReserveFuelLbsGal']),
        taxiFuelLbs: fuel(['TaxiFuelLbsGal']),
        extraFuelLbs: fuel(['ExtraFuelLbsGal']),
        contingencyPercent: number(figures, ['ContingencyFuelPercent']),
        minRunwayLengthFt: number(figures, ['MinRunwayLengthFt']) as Feet,
        runwayType,
        climb: {
          speedKt: speed('Climb'),
          fuelFlowLbsPerHour: flow('Climb'),
          verticalSpeedFpm: rate('Climb'),
        },
        cruise: { speedKt: speed('Cruise'), fuelFlowLbsPerHour: flow('Cruise') },
        descent: {
          speedKt: speed('Descent'),
          fuelFlowLbsPerHour: flow('Descent'),
          verticalSpeedFpm: rate('Descent'),
        },
        alternate: { speedKt: speed('Alternate'), fuelFlowLbsPerHour: flow('Alternate') },
      },
    };
  } catch (e) {
    if (e instanceof MissingField) return { ok: false, error: e.error, field: e.field };
    throw e;
  }
}

export interface LnmperfHeader {
  programName: string;
  programVersion: string;
  /** Written as the creation date, local time without zone, as the format does. */
  now: Date;
}

/** `2026-12-08T11:24:19`: the format's own creation-date shape. */
function stamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` +
    `T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
  );
}

function decimal(value: number): string {
  return Number.isInteger(value) ? `${value}.0` : String(Math.round(value * 1000) / 1000);
}

/** The profile as a `.lnmperf` document, in gallons again when the profile came from one. */
export function writeLnmperf(profile: AircraftPerformance, header: LnmperfHeader): string {
  const perGal = profile.fuelAsVolume ? lbsPerGallon(profile.fuelType) : 1;
  const fuel = (lbs: number) => decimal(lbs / perGal);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<LittleNavmap xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="https://www.littlenavmap.org/schema/lnmperf.xsd">',
    '  <AircraftPerf>',
    '    <Header>',
    `      <CreationDate>${stamp(header.now)}</CreationDate>`,
    '      <FileVersion>1.0</FileVersion>',
    `      <ProgramName>${escapeHtml(header.programName)}</ProgramName>`,
    `      <ProgramVersion>${escapeHtml(header.programVersion)}</ProgramVersion>`,
    `      <Documentation>${FORMAT_DOCUMENTATION}</Documentation>`,
    '    </Header>',
    '    <Options>',
    `      <Name>${escapeHtml(profile.name)}</Name>`,
    `      <AircraftType>${escapeHtml(profile.aircraftType)}</AircraftType>`,
    `      <Description>${escapeHtml(profile.description)}</Description>`,
    `      <FuelAsVolume>${profile.fuelAsVolume ? 1 : 0}</FuelAsVolume>`,
    `      <JetFuel>${profile.fuelType === 'jet' ? 1 : 0}</JetFuel>`,
    '    </Options>',
    '    <Perf>',
    `      <ContingencyFuelPercent>${decimal(profile.contingencyPercent)}</ContingencyFuelPercent>`,
    `      <ExtraFuelLbsGal>${fuel(profile.extraFuelLbs)}</ExtraFuelLbsGal>`,
    `      <MinRunwayLengthFt>${decimal(profile.minRunwayLengthFt)}</MinRunwayLengthFt>`,
    `      <ReserveFuelLbsGal>${fuel(profile.reserveFuelLbs)}</ReserveFuelLbsGal>`,
    `      <RunwayType>${profile.runwayType}</RunwayType>`,
    `      <TaxiFuelLbsGal>${fuel(profile.taxiFuelLbs)}</TaxiFuelLbsGal>`,
    `      <UsableFuelLbsGal>${fuel(profile.usableFuelLbs)}</UsableFuelLbsGal>`,
    '      <Alternate>',
    `        <FuelFlowLbsGalPerHour>${fuel(profile.alternate.fuelFlowLbsPerHour)}</FuelFlowLbsGalPerHour>`,
    `        <SpeedKtsTAS>${decimal(profile.alternate.speedKt)}</SpeedKtsTAS>`,
    '      </Alternate>',
    '      <Climb>',
    `        <FuelFlowLbsGalPerHour>${fuel(profile.climb.fuelFlowLbsPerHour)}</FuelFlowLbsGalPerHour>`,
    `        <SpeedKtsTAS>${decimal(profile.climb.speedKt)}</SpeedKtsTAS>`,
    `        <VertSpeedFtPerMin>${decimal(profile.climb.verticalSpeedFpm)}</VertSpeedFtPerMin>`,
    '      </Climb>',
    '      <Cruise>',
    `        <FuelFlowLbsGalPerHour>${fuel(profile.cruise.fuelFlowLbsPerHour)}</FuelFlowLbsGalPerHour>`,
    `        <SpeedKtsTAS>${decimal(profile.cruise.speedKt)}</SpeedKtsTAS>`,
    '      </Cruise>',
    '      <Descent>',
    `        <FuelFlowLbsGalPerHour>${fuel(profile.descent.fuelFlowLbsPerHour)}</FuelFlowLbsGalPerHour>`,
    `        <SpeedKtsTAS>${decimal(profile.descent.speedKt)}</SpeedKtsTAS>`,
    `        <VertSpeedFtPerMin>${decimal(-profile.descent.verticalSpeedFpm)}</VertSpeedFtPerMin>`,
    '      </Descent>',
    '    </Perf>',
    '  </AircraftPerf>',
    '</LittleNavmap>',
  ];
  return lines.join('\n') + '\n';
}

/**
 * Countries and continents of scenery packs. apt.dat names a country as its ISO 3166-1
 * three-letter code, usually followed by a name the author typed. Reading that row and the
 * one name per code are `airports/countryNames.ts`, shared with the map's airport filter;
 * this file adds the continent of each code.
 */
import { COUNTRY_NAMES, countryCode } from '@/lib/xplaneServices/dataService/airports/countryNames';
import type { SceneryEntry } from '../core/types';

export type Continent =
  'africa' | 'antarctica' | 'asia' | 'europe' | 'northAmerica' | 'oceania' | 'southAmerica';

/** In the order the filter lists them. */
export const CONTINENTS: Continent[] = [
  'africa',
  'antarctica',
  'asia',
  'europe',
  'northAmerica',
  'oceania',
  'southAmerica',
];

const CODES: Record<Continent, string> = {
  africa:
    'DZA AGO BEN BWA BFA BDI CPV CMR CAF TCD COM COG COD CIV DJI EGY GNQ ERI SWZ ETH GAB GMB GHA GIN GNB KEN LSO LBR LBY MDG MWI MLI MRT MUS MYT MAR MOZ NAM NER NGA REU RWA SHN STP SEN SYC SLE SOM ZAF SSD SDN TZA TGO TUN UGA ESH ZMB ZWE IOT',
  antarctica: 'ATA BVT ATF HMD SGS',
  asia: 'AFG ARM AZE BHR BGD BTN BRN KHM CHN GEO HKG IND IDN IRN IRQ ISR JPN JOR KAZ KWT KGZ LAO LBN MAC MYS MDV MNG MMR NPL PRK OMN PAK PSE PHL QAT SAU SGP KOR LKA SYR TWN TJK THA TLS TUR TKM ARE UZB VNM YEM CCK CXR',
  europe:
    'ALA ALB AND AUT BLR BEL BIH BGR HRV CYP CZE DNK EST FRO FIN FRA DEU GIB GRC GGY VAT HUN ISL IRL IMN ITA JEY LVA LIE LTU LUX MLT MDA MCO MNE NLD MKD NOR POL PRT ROU RUS SMR SRB SVK SVN ESP SJM SWE CHE UKR GBR XKX',
  northAmerica:
    'AIA ATG ABW BHS BRB BLZ BMU BES VGB CAN CYM CRI CUB CUW DMA DOM SLV GRL GRD GLP GTM HTI HND JAM MTQ MEX MSR NIC PAN PRI BLM KNA LCA MAF SPM VCT SXM TTO TCA USA VIR',
  oceania:
    'ASM AUS COK FJI PYF GUM KIR MHL FSM NRU NCL NZL NIU NFK MNP PLW PNG PCN WSM SLB TKL TON TUV UMI VUT WLF',
  southAmerica: 'ARG BOL BRA CHL COL ECU FLK GUF GUY PRY PER SUR URY VEN',
};

const CONTINENT_BY_CODE = new Map<string, Continent>(
  CONTINENTS.flatMap((continent) =>
    CODES[continent].split(' ').map((code): [string, Continent] => [code, continent])
  )
);

/**
 * What a country is grouped by: its three-letter code when the text names a known country
 * (`FRA France`, `FRA`, `France`), else the text as written.
 */
export function countryKey(raw: string): string {
  return countryCode(raw) ?? raw.trim();
}

/** The continent of a country as apt.dat writes it; null when it names no known country. */
export function continentOf(raw: string): Continent | null {
  return CONTINENT_BY_CODE.get(countryKey(raw)) ?? null;
}

export interface CountryOption {
  /** `countryKey` of the country. */
  key: string;
  /** The country's one name, as the map's airport filter shows it; the text as written when unknown. */
  name: string;
  continent: Continent | null;
}

/** One option per country out of every spelling given, sorted by name. */
export function countryOptions(rawNames: Iterable<string>): CountryOption[] {
  const byKey = new Map<string, CountryOption>();
  for (const raw of rawNames) {
    const key = countryKey(raw);
    if (!key || byKey.has(key)) continue;
    byKey.set(key, {
      key,
      name: COUNTRY_NAMES[key] ?? key,
      continent: CONTINENT_BY_CODE.get(key) ?? null,
    });
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The countries a pack's airports are in, as keys. */
export function packCountryKeys(entry: SceneryEntry): string[] {
  return [...new Set((entry.classification.airportCountries ?? []).map(countryKey))];
}

/** The continents a pack's airports are on. */
export function packContinents(entry: SceneryEntry): Continent[] {
  const continents = new Set<Continent>();
  for (const raw of entry.classification.airportCountries ?? []) {
    const continent = continentOf(raw);
    if (continent) continents.add(continent);
  }
  return [...continents];
}

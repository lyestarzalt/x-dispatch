/**
 * The airport identifiers an apt.dat declares, for finding packs that cover the
 * same airport. Reads the file as a stream: ortho and regional packs can carry a
 * large apt.dat, and only the header rows matter.
 */
import * as fs from 'fs';
import * as readline from 'readline';

/** Row codes that open an airport: land, seaplane base, heliport. */
const AIRPORT_ROWS = new Set(['1', '16', '17']);

/**
 * Identifiers in file order, de-duplicated. A `1302 icao_code` row replaces the
 * identifier of the airport it belongs to, which is how packs publish a real ICAO
 * for an airport whose header still carries a local code.
 */
export async function readAptIdents(aptPath: string): Promise<string[]> {
  return (await readAptSummary(aptPath)).idents;
}

/** What one apt.dat says about its airports: their identifiers and the countries they are in. */
export interface AptSummary {
  idents: string[];
  /**
   * The other names its airports go by, none of them in `idents`: a header ID
   * an `icao_code` replaced, and each `faa_code` and `local_code`. The app shows
   * an airport under X-Plane's code, which can be any of these (GitHub #523).
   */
  aliases: string[];
  /** Countries as written (`FRA France`), the one with the most airports first. */
  countries: string[];
}

/** Identifiers as `readAptIdents` gives them, plus each airport's `1302 country` value. */
export async function readAptSummary(aptPath: string): Promise<AptSummary> {
  const idents: string[] = [];
  const aliases = new Set<string>();
  const countryCounts = new Map<string, number>();
  let current = -1;
  const stream = fs.createReadStream(aptPath, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const space = line.indexOf(' ');
      const code = space === -1 ? line : line.slice(0, space);
      if (AIRPORT_ROWS.has(code)) {
        const parts = line.split(/\s+/);
        const ident = parts[4];
        if (!ident) continue;
        idents.push(ident.toUpperCase());
        current = idents.length - 1;
      } else if (code === '1302' && current >= 0) {
        const parts = line.split(/\s+/);
        if (parts[1] === 'icao_code' && parts[2]) {
          aliases.add(idents[current]!);
          idents[current] = parts[2].toUpperCase();
        }
        if ((parts[1] === 'faa_code' || parts[1] === 'local_code') && parts[2]) {
          aliases.add(parts[2].toUpperCase());
        }
        if (parts[1] === 'country' && parts[2]) {
          const country = parts.slice(2).join(' ');
          countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1);
        }
      } else if (code === '99') {
        break;
      }
    }
  } finally {
    lines.close();
    stream.destroy();
  }
  const countries = [...countryCounts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const named = new Set(idents);
  return {
    idents: [...named],
    aliases: [...aliases].filter((alias) => !named.has(alias)),
    countries,
  };
}

/**
 * Every settings page follows one pattern (CLAUDE.md, "Settings dialog
 * sections"). This reads the page sources and the locale files and fails on
 * anything that would break it: a hand-made heading, a boxed row, a raw note,
 * a description that wraps to a second line in some language, a Title Case
 * heading.
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const SECTIONS = path.resolve(__dirname, 'sections');
const LOCALES = path.resolve(__dirname, '../../../i18n/locales');

function pageFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(file);
    // Edit dialogs are dialogs, not settings pages.
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('Dialog.tsx') ? [file] : [];
  });
}

const pages = pageFiles(SECTIONS).map((file) => ({
  name: path.relative(SECTIONS, file),
  src: fs.readFileSync(file, 'utf8'),
}));

type Locale = Record<string, unknown>;
const locales: Record<string, Locale> = Object.fromEntries(
  fs
    .readdirSync(LOCALES)
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(LOCALES, f), 'utf8'))])
);

function lookup(locale: Locale, key: string): string | undefined {
  const value = key.split('.').reduce<unknown>((node, part) => {
    return node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
  }, locale);
  return typeof value === 'string' ? value : undefined;
}

function flatKeys(node: unknown, prefix = ''): string[] {
  if (!node || typeof node !== 'object') return [prefix];
  return Object.entries(node).flatMap(([k, v]) => flatKeys(v, prefix ? `${prefix}.${k}` : k));
}
const EN_KEYS = flatKeys(locales.en);

/**
 * Width of a string in em of its own font size. Roboto averages about 0.45 em
 * a letter; this errs wide so a pass here is one line on screen. CJK is 1 em.
 */
function textWidthEm(text: string): number {
  let width = 0;
  for (const ch of text.replace(/\{\{\w+\}\}/g, '0000')) {
    const code = ch.codePointAt(0)!;
    if (ch === ' ') width += 0.25;
    else if (
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xff00 && code <= 0xffef)
    )
      width += 1;
    else if (/[A-ZА-ЯЁ]/.test(ch)) width += 0.65;
    else width += 0.5;
  }
  return width;
}

/**
 * Room for one line, in em, at the dialog's width (max-w-4xl less the
 * sidebar and padding: 39rem, so 44.6 em of 14 px text). Rows give some of
 * it to their control.
 */
const BUDGET_EM = {
  SettingsHeader: 44,
  SettingsSectionBlock: 44,
  SettingsToggleRow: 40,
  SettingsRow: 30,
  SettingsChoiceRow: 24,
  SettingsSliderRow: 24,
  /** text-xs: 52 em of 12 px text. */
  SettingsNote: 50,
} as const;
type Kind = keyof typeof BUDGET_EM;

/** The `{...}` expression starting at `open`, braces balanced. */
function braced(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

/** A JSX opening tag from `start` to its closing `>`, skipping `>` inside `{...}`. */
function openingTag(src: string, start: number): string {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    else if (src[i] === '>' && depth === 0) return src.slice(start, i + 1);
  }
  return src.slice(start);
}

/** Keys an expression can show: literal keys, and template keys matched against en. */
function keysIn(expr: string): string[] {
  const literal = [...expr.matchAll(/'((?:settings|tablet|common|units)\.[\w.]+)'/g)].map(
    (m) => m[1]!
  );
  // Only a template with literal text after its last `${}` (`...${field}Description`):
  // `settings.units.${kind}` alone would match every key in the namespace.
  const templated = [...expr.matchAll(/`((?:settings)\.[^`]*\}\w+)`/g)].flatMap((m) => {
    const pattern = new RegExp(`^${m[1]!.replace(/\$\{[^}]+\}/g, '[\\w]+')}$`);
    return EN_KEYS.filter((key) => pattern.test(key));
  });
  return [...literal, ...templated];
}

interface Use {
  page: string;
  kind: Kind;
  key: string;
}

/** Every translated description and note, with the primitive that shows it. */
function descriptionUses(): Use[] {
  const uses: Use[] = [];
  for (const { name, src } of pages) {
    for (const tag of src.matchAll(
      /<(SettingsHeader|SettingsSectionBlock|SettingsToggleRow|SettingsRow|SettingsChoiceRow|SettingsSliderRow)\b/g
    )) {
      const kind = tag[1] as Kind;
      const attrs = openingTag(src, tag.index!);
      const at = attrs.search(/\bdescription=\{/);
      if (at === -1) continue;
      const expr = braced(src, tag.index! + at + 'description='.length);
      for (const key of keysIn(expr)) uses.push({ page: name, kind, key });
    }
    for (const note of src.matchAll(/<SettingsNote\b([^>]*)>([\s\S]*?)<\/SettingsNote>/g)) {
      // A truncated note may run long on purpose (a list of addresses).
      if (/truncate/.test(note[1]!)) continue;
      for (const key of keysIn(note[2]!)) uses.push({ page: name, kind: 'SettingsNote', key });
    }
  }
  return uses;
}

/** Title props of headings and rows, en only: the case rule is about English. */
function titleKeys(): { page: string; key: string }[] {
  const out: { page: string; key: string }[] = [];
  for (const { name, src } of pages) {
    for (const tag of src.matchAll(
      /<(SettingsSectionBlock|SettingsToggleRow|SettingsRow|SettingsChoiceRow|SettingsSliderRow)\b/g
    )) {
      const at = openingTag(src, tag.index!).search(/\btitle=\{/);
      if (at === -1) continue;
      for (const key of keysIn(braced(src, tag.index! + at + 'title='.length))) {
        out.push({ page: name, key });
      }
    }
  }
  return out;
}

/** Names that keep their capitals inside a sentence-case heading. */
const PROPER = [
  'X-Plane',
  'X-Dispatch',
  'SimBrief',
  'Flight Strip',
  'VATSIM',
  'IVAO',
  'FAA',
  'US',
  'AI',
  'ATC',
  'ID',
  'Discord',
  'Navigraph',
  'Windows',
  'Dock',
  'Steam',
  'METAR',
  'AIRAC',
  'MapLibre',
];

function sentenceCaseProblem(text: string): string | null {
  let rest = text;
  for (const name of PROPER) rest = rest.split(name).join('x');
  const words = rest.split(/\s+/).filter(Boolean).slice(1);
  const bad = words.find((w) => /^[A-Z][a-z]/.test(w));
  return bad ? `"${text}" has "${bad}" capitalised` : null;
}

describe('settings pages: structure', () => {
  const RULES: [RegExp, string][] = [
    [/xp-section-heading/, 'draws a heading by hand: use SettingsSectionBlock'],
    [/<h[2-6]\b/, 'draws a heading by hand: use SettingsSectionBlock'],
    [/<Separator\b/, 'adds a Separator: the block heading already draws the line'],
    [/rounded-lg border p-4/, 'boxes a row: rows are flat, use SettingsRow'],
    [/<p className="text-muted-foreground text-xs">/, 'writes a note by hand: use SettingsNote'],
    [/from '@\/components\/ui\/card'/, 'imports Card: settings pages are flat'],
  ];
  for (const { name, src } of pages) {
    it(name, () => {
      const problems = RULES.filter(([re]) => re.test(src)).map(([, why]) => why);
      expect(problems).toEqual([]);
    });
  }
});

describe('settings pages: descriptions', () => {
  const uses = descriptionUses();

  it('finds the descriptions it checks', () => {
    expect(uses.length).toBeGreaterThan(80);
  });

  it('fit on one line in every language', () => {
    const tooLong: string[] = [];
    for (const { page, kind, key } of uses) {
      for (const [lang, locale] of Object.entries(locales)) {
        const text = lookup(locale, key);
        if (text === undefined) continue;
        const em = textWidthEm(text);
        if (em > BUDGET_EM[kind]) {
          tooLong.push(`${page} ${kind} ${key} [${lang}] ${em.toFixed(1)}/${BUDGET_EM[kind]} em`);
        }
      }
    }
    expect(tooLong).toEqual([]);
  });

  it('end with a full stop', () => {
    const open: string[] = [];
    for (const { page, key } of uses) {
      for (const [lang, locale] of Object.entries(locales)) {
        const text = lookup(locale, key);
        if (text !== undefined && !/[.。!]$/.test(text.trim()))
          open.push(`${page} ${key} [${lang}]`);
      }
    }
    expect(open).toEqual([]);
  });
});

describe('settings pages: titles', () => {
  it('tab labels are sentence case', () => {
    const tabs = locales.en!.settings as { tabs: Record<string, string> };
    const problems = Object.values(tabs.tabs).map(sentenceCaseProblem).filter(Boolean);
    expect(problems).toEqual([]);
  });

  it('headings and row titles are sentence case, without a full stop', () => {
    const problems = titleKeys().flatMap(({ page, key }) => {
      const text = lookup(locales.en!, key);
      if (text === undefined) return [];
      const issue =
        sentenceCaseProblem(text) ?? (/\.$/.test(text) ? `"${text}" ends with .` : null);
      return issue ? [`${page} ${key}: ${issue}`] : [];
    });
    expect(problems).toEqual([]);
  });
});

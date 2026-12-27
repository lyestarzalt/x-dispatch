/**
 * The settings search only finds what `searchIndex.ts` lists. This reads the
 * section sources and fails when a row or block heading is missing from the
 * list, sits under the wrong page, or names a key that no longer exists.
 */
import fs from 'fs';
import type { TFunction } from 'i18next';
import path from 'path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/locales/en.json';
import { searchDocuments } from '@/lib/search/textSearch';
import {
  SEARCH_EXCLUDED_TITLES,
  SETTINGS_SEARCH_ENTRIES,
  SETTINGS_SEARCH_KEYWORDS,
  type SettingsSearchEntry,
  isPageEntry,
  prepareSettingsSearch,
} from './searchIndex';
import { SETTINGS_TABS } from './tabs';

const SECTIONS = path.resolve(__dirname, 'sections');

function pageFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageFiles(file);
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('Dialog.tsx') ? [file] : [];
  });
}

const pages = pageFiles(SECTIONS).map((file) => ({
  component: path.basename(file, '.tsx'),
  src: fs.readFileSync(file, 'utf8'),
}));

/** The page a file draws on: its own header, or the page that renders it. */
function tabOf(page: { component: string; src: string }): string | undefined {
  const own = page.src.match(/<SettingsHeader\s+tab="([\w-]+)"/);
  if (own) return own[1];
  const parent = pages.find((other) => other.src.includes(`<${page.component}`));
  return parent ? tabOf(parent) : undefined;
}

function lookup(key: string): string | undefined {
  const value = key.split('.').reduce<unknown>((node, part) => {
    return node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
  }, en);
  return typeof value === 'string' ? value : undefined;
}

/** Every `title={t('key')}` on a row or block primitive, with its page. */
function titlesInSections(): { component: string; tab: string | undefined; title: string }[] {
  const found: { component: string; tab: string | undefined; title: string }[] = [];
  for (const page of pages) {
    const tags = page.src.matchAll(
      /<(?:SettingsSectionBlock|SettingsToggleRow|SettingsRow|SettingsChoiceRow|SettingsSliderRow)\b[^>]*?\btitle=\{t\('([\w.]+)'\)\}/g
    );
    for (const tag of tags) {
      found.push({ component: page.component, tab: tabOf(page), title: tag[1]! });
    }
  }
  return found;
}

const byTitle = new Map(SETTINGS_SEARCH_ENTRIES.map((entry) => [entry.title, entry]));

describe('settings search index', () => {
  it('lists every row and block heading under its page', () => {
    const titles = titlesInSections();
    expect(titles.length).toBeGreaterThan(100);
    const problems = titles
      .filter(({ title }) => !SEARCH_EXCLUDED_TITLES.includes(title))
      .filter(({ title, tab }) => byTitle.get(title)?.tab !== tab)
      .map(({ component, tab, title }) => `${component}: ${title} belongs on "${tab}"`);
    expect(problems).toEqual([]);
  });

  it('has one entry per page', () => {
    const pagesListed = SETTINGS_SEARCH_ENTRIES.filter(isPageEntry).map((entry) => entry.tab);
    expect(pagesListed).toEqual(SETTINGS_TABS.map((tab) => tab.id));
  });

  it('names only keys that exist', () => {
    const missing = SETTINGS_SEARCH_ENTRIES.flatMap((entry) =>
      [entry.title, entry.description].filter((key) => key !== undefined && !lookup(key))
    );
    expect(missing).toEqual([]);
  });

  it('lists no title twice', () => {
    expect(byTitle.size).toBe(SETTINGS_SEARCH_ENTRIES.length);
  });

  it('lists nothing the sections no longer show', () => {
    const source = pages.map((page) => page.src).join('\n');
    const stale = SETTINGS_SEARCH_ENTRIES.filter((entry) => !isPageEntry(entry))
      .filter((entry) => {
        if (source.includes(`'${entry.title}'`)) return false;
        // Rows built from a list (`settings.units.${kind}`): the prefix must still be in use.
        const prefix = entry.title.slice(0, entry.title.lastIndexOf('.') + 1);
        return !source.includes(`\`${prefix}\${`);
      })
      .map((entry) => entry.title);
    expect(stale).toEqual([]);
  });
});

describe('searching the settings in English', () => {
  const documents = prepareSettingsSearch(((key: string) => lookup(key) ?? '') as TFunction);
  const first = (query: string): SettingsSearchEntry | undefined =>
    searchDocuments(documents, query, 5)[0];

  it('finds a row by its title', () => {
    expect(first('coordinates')?.title).toBe('settings.units.coordinates');
    expect(first('language')?.title).toBe('settings.appearance.language');
  });

  it('finds a page by its name before its rows', () => {
    expect(first('units')?.title).toBe('settings.tabs.units');
  });

  it('narrows by page name and row together', () => {
    expect(first('planner taxi')?.title).toBe('settings.planner.taxi');
  });

  it('finds a row by a word of its description', () => {
    expect(searchDocuments(documents, 'port', 20).map((e) => e.title)).toContain(
      'settings.launcher.webApiPort'
    );
  });

  it('finds a row by another word for it', () => {
    expect(first('font')?.title).toBe('settings.appearance.fontSize');
    expect(first('telemetry')?.tab).toBe('support');
    expect(first('ipad')?.tab).toBe('tablet');
  });

  it('puts a word on screen before another word for something else', () => {
    expect(first('fuel')?.title).toBe('settings.planner.fuel');
  });

  it('keeps other words only for titles that are listed', () => {
    const titles = new Set(SETTINGS_SEARCH_ENTRIES.map((entry) => entry.title));
    expect(Object.keys(SETTINGS_SEARCH_KEYWORDS).filter((key) => !titles.has(key))).toEqual([]);
  });
});

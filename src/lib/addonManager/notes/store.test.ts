import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AddonNotesStore, cleanNote, isWebLink, noteKey } from './store';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xd-notes-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const NOTE = { note: 'Bought in the 2026 sale', link: 'https://example.org/lfmn', version: '2.1' };

describe('cleanNote', () => {
  it('trims and keeps a valid note', () => {
    expect(cleanNote({ note: '  hello ', link: '', version: ' 1.2 ' })).toEqual({
      note: 'hello',
      link: '',
      version: '1.2',
    });
  });

  it('refuses a link that is not a web address', () => {
    expect(cleanNote({ note: '', link: 'file:///etc/passwd', version: '' })).toBeNull();
    expect(cleanNote({ note: '', link: 'javascript:alert(1)', version: '' })).toBeNull();
    expect(isWebLink('https://forums.x-plane.org/files/file/1/')).toBe(true);
  });

  it('refuses text past its limit and input of the wrong kind', () => {
    expect(cleanNote({ note: 'x'.repeat(2001), link: '', version: '' })).toBeNull();
    expect(cleanNote({ note: 5 })).toBeNull();
    expect(cleanNote('note')).toBeNull();
  });
});

describe('AddonNotesStore', () => {
  it('keeps notes apart for each X-Plane folder', () => {
    const first = new AddonNotesStore(dir, '/xp-a');
    const second = new AddonNotesStore(dir, '/xp-b');
    first.set(noteKey('scenery', 'LFMN'), NOTE);
    expect(first.read()).toEqual({ 'scenery:LFMN': NOTE });
    expect(second.read()).toEqual({});
  });

  it('removes a note once every field is empty', () => {
    const store = new AddonNotesStore(dir, '/xp');
    store.set('plugins:AviTab', NOTE);
    store.set('plugins:AviTab', { note: '', link: '', version: '' });
    expect(store.read()).toEqual({});
  });

  it('carries a note over to the new name of a renamed folder', () => {
    const store = new AddonNotesStore(dir, '/xp');
    store.set('scenery:LFMN old', NOTE);
    store.rename('scenery:LFMN old', 'scenery:LFMN');
    expect(store.read()).toEqual({ 'scenery:LFMN': NOTE });
  });

  it('reads an unreadable file as no notes', () => {
    fs.writeFileSync(path.join(dir, 'addon_notes.json'), '{ not json');
    expect(new AddonNotesStore(dir, '/xp').read()).toEqual({});
  });
});

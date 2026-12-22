import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coverMap, isMapSeen, onMapSeenChange } from './mapSeen';

/** A document whose `hidden` the test sets, with real visibilitychange events. */
class FakeDocument extends EventTarget {
  hidden = false;
  show(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

describe('mapSeen', () => {
  let doc: FakeDocument;
  const releases: (() => void)[] = [];
  const cover = () => {
    const release = coverMap();
    releases.push(release);
    return release;
  };

  beforeEach(() => {
    doc = new FakeDocument();
    vi.stubGlobal('document', doc);
  });

  afterEach(() => {
    // Module state outlives a test: give back every cover so the next starts uncovered.
    for (const release of releases.splice(0)) release();
    vi.unstubAllGlobals();
  });

  it('sees the map while the window is shown and nothing covers it', () => {
    expect(isMapSeen()).toBe(true);
  });

  it('does not see it behind a full-screen dialog, and sees it again once it closes', () => {
    const release = cover();
    expect(isMapSeen()).toBe(false);
    release();
    expect(isMapSeen()).toBe(true);
  });

  it('keeps it covered until the last of two dialogs closes, whichever closes first', () => {
    const launcher = cover();
    const logbook = cover();
    launcher();
    expect(isMapSeen()).toBe(false);
    logbook();
    expect(isMapSeen()).toBe(true);
  });

  it('counts a release made twice once, so a second dialog stays covering', () => {
    const launcher = cover();
    cover();
    launcher();
    launcher();
    expect(isMapSeen()).toBe(false);
  });

  it('does not see it while the window is hidden behind X-Plane, covered or not', () => {
    doc.show(true);
    expect(isMapSeen()).toBe(false);
    const release = cover();
    release();
    expect(isMapSeen()).toBe(false);
    doc.show(false);
    expect(isMapSeen()).toBe(true);
  });

  it('tells listeners when the first dialog covers and the last uncovers, not in between', () => {
    const changes: boolean[] = [];
    const stop = onMapSeenChange(() => changes.push(isMapSeen()));
    const a = cover();
    const b = cover();
    a();
    b();
    stop();
    expect(changes).toEqual([false, true]);
  });

  it('tells listeners when the window is hidden or shown', () => {
    const changes: boolean[] = [];
    const stop = onMapSeenChange(() => changes.push(isMapSeen()));
    doc.show(true);
    doc.show(false);
    stop();
    expect(changes).toEqual([false, true]);
  });

  it('stops telling a listener once it is removed, for covers and for the window', () => {
    const listener = vi.fn();
    onMapSeenChange(listener)();
    cover()();
    doc.show(true);
    expect(listener).not.toHaveBeenCalled();
  });

  it('lets a listener remove itself while being told without skipping the others', () => {
    const second = vi.fn();
    const stop = onMapSeenChange(() => stop());
    const stopSecond = onMapSeenChange(second);
    cover();
    stopSecond();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('sees the map where there is no document at all (main-process tests)', () => {
    vi.stubGlobal('document', undefined);
    expect(isMapSeen()).toBe(true);
    expect(() => onMapSeenChange(() => undefined)()).not.toThrow();
  });
});

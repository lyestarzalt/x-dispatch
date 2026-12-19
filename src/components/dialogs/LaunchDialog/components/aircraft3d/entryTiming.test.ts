import { describe, expect, it } from 'vitest';
import { createEntryTimeline } from './entryTiming';

describe('createEntryTimeline', () => {
  it('marks each step once, by the time since the entry began', () => {
    let clock = 100;
    const timeline = createEntryTimeline(() => clock);
    timeline.start();
    clock = 450;
    timeline.mark('aircraftFiles', { tookMs: 350, readMs: 300 });
    clock = 900;
    timeline.mark('aircraftFiles');
    timeline.mark('aircraftBuilt', { tookMs: 400 });
    expect(timeline.read()).toEqual([
      { step: 'aircraftFiles', atMs: 350, tookMs: 350, readMs: 300 },
      { step: 'aircraftBuilt', atMs: 800, tookMs: 400 },
    ]);
  });

  it('notes the first frame, and after it only the frames that held the window up', () => {
    let clock = 0;
    const timeline = createEntryTimeline(() => clock);
    timeline.start();
    clock = 10;
    timeline.frame(8);
    clock = 30;
    timeline.frame(12);
    clock = 400;
    timeline.frame(350);
    expect(timeline.read()).toEqual([
      { step: 'firstFrame', atMs: 10, tookMs: 8 },
      { step: 'slowFrame', atMs: 400, tookMs: 350 },
    ]);
  });

  it('starts over with nothing', () => {
    const timeline = createEntryTimeline(() => 0);
    timeline.mark('hallLit');
    timeline.start();
    expect(timeline.read()).toEqual([]);
  });
});

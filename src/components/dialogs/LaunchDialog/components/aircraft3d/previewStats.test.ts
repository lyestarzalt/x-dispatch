import { describe, expect, it } from 'vitest';
import { createPreviewStats, medianFrameMs, noteFrame } from './previewStats';

describe('previewStats', () => {
  it('gives the middle frame time of a movement, pauses left out', () => {
    const stats = createPreviewStats();
    for (let i = 0; i < 40; i++) noteFrame(stats, 1 / 60, 1e6);
    for (let i = 0; i < 10; i++) noteFrame(stats, 1 / 20, 1e6);
    noteFrame(stats, 3, 1e6);
    noteFrame(stats, 0, 1e6);
    expect(stats.frameMs).toHaveLength(50);
    expect(medianFrameMs(stats)).toBeCloseTo(16.67, 1);
  });

  it('says nothing from a handful of frames', () => {
    const stats = createPreviewStats();
    for (let i = 0; i < 10; i++) noteFrame(stats, 1 / 60, 1e6);
    expect(medianFrameMs(stats)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { traceEstimate, traceTimeLeft, tracedPictureSize } from './traceSupport';

describe('traceTimeLeft', () => {
  it('says nothing until enough of the stage is done', () => {
    expect(traceTimeLeft({ done: 0, at: 0 }, { done: 0.01, at: 30_000 })).toBeNull();
  });

  it('times the rest from the pace between the two readings', () => {
    // A quarter done in one minute after the first reading: three quarters take three more.
    expect(traceTimeLeft({ done: 0, at: 10_000 }, { done: 0.25, at: 70_000 })).toBeCloseTo(180_000);
  });

  it('leaves out the wait before the first reading', () => {
    expect(traceTimeLeft({ done: 0.5, at: 100_000 }, { done: 0.75, at: 110_000 })).toBeCloseTo(
      10_000
    );
  });

  it('has nothing left once the stage is done', () => {
    expect(traceTimeLeft({ done: 0, at: 0 }, { done: 1, at: 60_000 })).toBe(0);
  });
});

describe('tracedPictureSize', () => {
  it('gives the long side its size and keeps the shape of the view', () => {
    expect(tracedPictureSize({ width: 2064, height: 1502 }, 'small')).toEqual({
      width: 1280,
      height: 931,
    });
    expect(tracedPictureSize({ width: 900, height: 1800 }, 'large')).toEqual({
      width: 1280,
      height: 2560,
    });
  });
});

describe('traceEstimate', () => {
  it('is the rays to follow at the pace last measured', () => {
    // 1000 by 500 pixels at 64 rays each is 32 million rays: 32 s at a million a second.
    expect(traceEstimate({ width: 1000, height: 500 }, 'draft', 1000)).toBe(32_000);
  });

  it('takes eight times as long at best as a draft', () => {
    const picture = { width: 1920, height: 1080 };
    expect(traceEstimate(picture, 'best', 2000)).toBe(8 * traceEstimate(picture, 'draft', 2000));
  });
});

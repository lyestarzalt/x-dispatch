import { describe, expect, it } from 'vitest';
import { traceTimeLeft } from './traceSupport';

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

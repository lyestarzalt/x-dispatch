import { describe, expect, it } from 'vitest';
import {
  clampStripBounds,
  draggedStripBounds,
  parseStripDragPhase,
  passedDragThreshold,
} from './windowDrag';

// A 1920x1080 screen with a 40 px taskbar at the bottom.
const WORK_AREA = { x: 0, y: 0, width: 1920, height: 1040 };
const STRIP = { x: 400, y: 500, width: 1000, height: 120 };

describe('clampStripBounds', () => {
  it('leaves a strip that is on screen where it is', () => {
    expect(clampStripBounds(STRIP, WORK_AREA)).toEqual(STRIP);
  });

  it('stops at the top edge (GitHub #467)', () => {
    expect(clampStripBounds({ ...STRIP, y: -110 }, WORK_AREA).y).toBe(0);
  });

  it('stops with its bottom on the bottom of the work area', () => {
    expect(clampStripBounds({ ...STRIP, y: 1030 }, WORK_AREA).y).toBe(920);
  });

  it('can be stowed past a side edge, with a part left to grab', () => {
    expect(clampStripBounds({ ...STRIP, x: -990 }, WORK_AREA).x).toBe(-920);
    expect(clampStripBounds({ ...STRIP, x: 1915 }, WORK_AREA).x).toBe(1840);
  });

  it('works on a second screen placed left of and above the first', () => {
    const second = { x: -1280, y: -200, width: 1280, height: 720 };
    expect(clampStripBounds({ ...STRIP, x: -1100, y: -400 }, second)).toEqual({
      ...STRIP,
      x: -1100,
      y: -200,
    });
  });

  it('keeps the top in reach when the strip is taller than the work area', () => {
    expect(clampStripBounds({ ...STRIP, height: 2000, y: -300 }, WORK_AREA).y).toBe(0);
  });
});

describe('draggedStripBounds', () => {
  it('follows the cursor from where the drag began', () => {
    expect(draggedStripBounds(STRIP, { x: 900, y: 550 }, { x: 950, y: 520 }, WORK_AREA)).toEqual({
      x: 450,
      y: 470,
      width: 1000,
      height: 120,
    });
  });

  it('keeps the size the drag began with and stops at the screen edge', () => {
    const moved = draggedStripBounds(STRIP, { x: 900, y: 550 }, { x: 900, y: -400 }, WORK_AREA);
    expect(moved).toEqual({ ...STRIP, y: 0 });
  });
});

describe('passedDragThreshold', () => {
  it('takes a press that barely moves for a click', () => {
    expect(passedDragThreshold({ x: 10, y: 10 }, { x: 12, y: 11 })).toBe(false);
  });

  it('takes a press that travels for a drag', () => {
    expect(passedDragThreshold({ x: 10, y: 10 }, { x: 14, y: 10 })).toBe(true);
  });
});

describe('parseStripDragPhase', () => {
  it('accepts the three phases and nothing else', () => {
    expect(parseStripDragPhase('start')).toBe('start');
    expect(parseStripDragPhase('move')).toBe('move');
    expect(parseStripDragPhase('end')).toBe('end');
    expect(parseStripDragPhase('drop')).toBeNull();
    expect(parseStripDragPhase({ phase: 'start' })).toBeNull();
  });
});

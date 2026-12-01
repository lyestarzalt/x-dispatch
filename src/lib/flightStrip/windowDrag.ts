/**
 * Moving the detached Flight Strip window by hand. The window has no title bar and the
 * strip is dragged from the page: a native drag region owns the cursor and every click
 * on it, so the pointer could not show a grab hand and the buttons could not double as
 * handles (GitHub #465). Main follows the cursor from where the drag began and keeps the
 * window where it can be reached again (GitHub #467).
 */
import { clamp } from '@/lib/utils/math';

export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/** Pointer travel, in pixels, before a press on the strip becomes a drag and not a click. */
export const DRAG_THRESHOLD_PX = 4;

/** What stays on screen sideways, so a strip stowed past an edge can still be grabbed. */
const MIN_VISIBLE_PX = 80;

/**
 * The window bounds kept in reach of `workArea` (the screen without the taskbar or menu
 * bar): fully inside top to bottom, and at least a grabbable part of it side to side.
 */
export function clampStripBounds(bounds: ScreenRect, workArea: ScreenRect): ScreenRect {
  const visible = Math.min(MIN_VISIBLE_PX, bounds.width);
  return {
    ...bounds,
    x: clamp(bounds.x, workArea.x - bounds.width + visible, workArea.x + workArea.width - visible),
    // A strip taller than the screen keeps its top, where the buttons are, in reach.
    y: clamp(
      bounds.y,
      workArea.y,
      Math.max(workArea.y, workArea.y + workArea.height - bounds.height)
    ),
  };
}

/**
 * Where the window is while the cursor is at `cursor`, for a drag that began with the
 * window at `start` and the cursor at `startCursor`. The size is the one the drag began
 * with: reading it back on every move lets rounding at fractional display scaling grow
 * the window a pixel at a time.
 */
export function draggedStripBounds(
  start: ScreenRect,
  startCursor: ScreenPoint,
  cursor: ScreenPoint,
  workArea: ScreenRect
): ScreenRect {
  return clampStripBounds(
    {
      x: Math.round(start.x + cursor.x - startCursor.x),
      y: Math.round(start.y + cursor.y - startCursor.y),
      width: start.width,
      height: start.height,
    },
    workArea
  );
}

export type StripDragPhase = 'start' | 'move' | 'end';

/** IPC input is untrusted. */
export function parseStripDragPhase(input: unknown): StripDragPhase | null {
  return input === 'start' || input === 'move' || input === 'end' ? input : null;
}

/** Whether the pointer has travelled far enough from where it was pressed to be dragging. */
export function passedDragThreshold(from: ScreenPoint, to: ScreenPoint): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD_PX;
}

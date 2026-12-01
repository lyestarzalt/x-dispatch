import { useEffect, useRef, useState } from 'react';
import { type ScreenPoint, passedDragThreshold } from '@/lib/flightStrip/windowDrag';
import { sendFlightStripDrag } from '@/queries/useFlightStripWindow';

/** Put on anything inside the strip window that takes its own drags (the taxi map). */
export const NO_WINDOW_DRAG_ATTR = 'data-no-window-drag';

/**
 * Drags the detached strip window from anywhere on the strip, its buttons included: a
 * press that travels moves the window, a press that stays put is still a click
 * (GitHub #465). Spread `handlers` on the element that covers the window.
 */
export function useFlightStripWindowDrag(enabled: boolean) {
  const [dragging, setDragging] = useState(false);
  const pressRef = useRef<ScreenPoint | null>(null);
  const draggingRef = useRef(false);
  const swallowClickRef = useRef(false);

  const finish = () => {
    pressRef.current = null;
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    sendFlightStripDrag('end');
    // The click that ends a drag belongs to the drag, not to the button under it.
    swallowClickRef.current = true;
    setTimeout(() => {
      swallowClickRef.current = false;
    }, 0);
  };

  // Locking mid-drag, or the window going away, ends the drag.
  useEffect(() => {
    if (!enabled) finish();
    return finish;
  }, [enabled]);

  const handlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest(`[${NO_WINDOW_DRAG_ATTR}]`)) return;
      pressRef.current = { x: e.screenX, y: e.screenY };
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const press = pressRef.current;
      if (!press) return;
      // Released outside the window before the drag began: no pointerup ever came.
      if (e.buttons === 0) return finish();
      if (!draggingRef.current) {
        if (!passedDragThreshold(press, { x: e.screenX, y: e.screenY })) return;
        draggingRef.current = true;
        setDragging(true);
        // Captured, the pointer keeps reporting when it outruns the window.
        e.currentTarget.setPointerCapture(e.pointerId);
        sendFlightStripDrag('start');
      }
      sendFlightStripDrag('move');
    },
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
    onClickCapture: (e: React.MouseEvent<HTMLElement>) => {
      if (!swallowClickRef.current) return;
      swallowClickRef.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  return { dragging, handlers };
}

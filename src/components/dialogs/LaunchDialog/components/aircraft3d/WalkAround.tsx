import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Mesh, type Object3D, Vector3 } from 'three';
import { clamp } from '@/lib/utils/math';
import type { Hertz, Meters, Radians, Seconds } from '@/types/units';
import { WALKER, type WalkSpace, createWalkSpace, nearestFreePlace, walkStep } from './walkSpace';

/** How far the view turns for each pixel the pointer is dragged. */
const TURN_PER_PIXEL: Radians = 0.0028;
/** As far up or down as a neck comfortably goes. */
const STEEPEST_LOOK: Radians = 1.4;
/** Steps a second at a walking pace, and how far the eyes rise and fall with each. */
const STEP_RATE: Hertz = 1.9;
const HEAD_BOB: Meters = 0.022;
/** How quickly the eyes follow the body down into a crouch and back up. */
const CROUCH_RATE = 9;
/** A frame after a pause is not walked as one long stride. */
const LONGEST_STRIDE_S: Seconds = 0.05;
const YAW_FIRST = 'YXZ';

/** The keys by position on the keyboard, so they sit under the same fingers on any layout. */
const KEYS = {
  ahead: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  brisk: ['ShiftLeft', 'ShiftRight'],
  crouch: ['KeyC', 'ControlLeft'],
};
const HANDLED = new Set(Object.values(KEYS).flat());

function typingInto(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  );
}

/** The floor plan of a hall with these objects standing in it (see `createWalkSpace`). */
function walkSpaceAround(objects: Object3D[], halfWidth: Meters, halfDepth: Meters): WalkSpace {
  const space = createWalkSpace(halfWidth, halfDepth);
  const corners = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (const object of objects) {
    object.updateWorldMatrix(true, true);
    object.traverseVisible((part) => {
      if (!(part instanceof Mesh)) return;
      const position = part.geometry.getAttribute('position');
      const index = part.geometry.getIndex();
      if (!position) return;
      const count = index ? index.count : position.count;
      for (let i = 0; i + 2 < count; i += 3) {
        corners.forEach((corner, k) =>
          corner
            .fromBufferAttribute(position, index ? index.getX(i + k) : i + k)
            .applyMatrix4(part.matrixWorld)
        );
        const [a, b, c] = corners;
        space.add(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
    });
  }
  return space;
}

interface WalkAroundProps {
  /** What stands in the hall and cannot be walked through. */
  obstacles: Object3D[];
  /** How far from the middle of the hall a person can go: across, and front to back. */
  halfWidth: Meters;
  halfDepth: Meters;
  /** Called on every frame in which the view moved. */
  onMoved: () => void;
  /** The walker stands still and the keys do nothing, as while a picture is being traced. */
  locked?: boolean;
}

/**
 * The camera as a person on the hangar floor: eyes at standing height, walking at a walking
 * pace with the keys, looking round by dragging. The aircraft is solid, so it is walked round,
 * or under where a wing or a tail is high enough, and bending down gets under more of it.
 */
export function WalkAround({
  obstacles,
  halfWidth,
  halfDepth,
  onMoved,
  locked = false,
}: WalkAroundProps) {
  const getState = useThree((state) => state.get);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  const space = useMemo(
    () => walkSpaceAround(obstacles, halfWidth, halfDepth),
    [obstacles, halfWidth, halfDepth]
  );
  const walker = useRef({
    x: 0,
    z: 0,
    heading: 0,
    pitch: 0,
    eye: WALKER.eyeHeight,
    stride: 0,
    turned: true,
  });
  const held = useRef(new Set<string>());
  const stood = useRef(locked);
  useEffect(() => {
    stood.current = locked;
    if (locked) held.current.clear();
  }, [locked]);

  // Starts where the camera stood, on the floor, facing the aircraft.
  useEffect(() => {
    const { camera } = getState();
    const standing = (x: Meters, z: Meters) => space.blocked(x, z, WALKER.headroom);
    const place = nearestFreePlace(
      {
        x: clamp(camera.position.x, -halfWidth + 1, halfWidth - 1),
        z: clamp(camera.position.z, -halfDepth + 1, halfDepth - 1),
      },
      standing,
      Math.max(halfWidth, halfDepth)
    );
    const turnedBefore = camera.rotation.order;
    Object.assign(walker.current, {
      ...place,
      heading: Math.atan2(place.x, place.z),
      pitch: 0,
      eye: WALKER.eyeHeight,
      turned: true,
    });
    invalidate();
    return () => {
      camera.rotation.order = turnedBefore;
    };
  }, [getState, space, halfWidth, halfDepth, invalidate]);

  useEffect(() => {
    const keys = held.current;
    const onKey = (event: KeyboardEvent) => {
      if (!HANDLED.has(event.code) || typingInto(event.target)) return;
      event.preventDefault();
      if (stood.current) return;
      if (event.type === 'keydown') keys.add(event.code);
      else keys.delete(event.code);
      invalidate();
    };
    const letGo = () => keys.clear();
    let dragging = false;
    const onDown = (event: PointerEvent) => {
      dragging = true;
      canvas.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (!dragging) return;
      const now = walker.current;
      now.heading -= event.movementX * TURN_PER_PIXEL;
      now.pitch = clamp(
        now.pitch - event.movementY * TURN_PER_PIXEL,
        -STEEPEST_LOOK,
        STEEPEST_LOOK
      );
      now.turned = true;
      invalidate();
    };
    const onUp = (event: PointerEvent) => {
      dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', letGo);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    return () => {
      keys.clear();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', letGo);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    };
  }, [canvas, invalidate]);

  useFrame(({ camera }, elapsedS) => {
    const now = walker.current;
    const keys = held.current;
    const pressed = (codes: string[]) => codes.some((code) => keys.has(code));
    const deltaS = Math.min(elapsedS, LONGEST_STRIDE_S);
    const ahead = Number(pressed(KEYS.ahead)) - Number(pressed(KEYS.back));
    const aside = Number(pressed(KEYS.right)) - Number(pressed(KEYS.left));

    // Bent double while asked to, and for as long as there is no room to stand back up.
    const crouched = pressed(KEYS.crouch) || space.blocked(now.x, now.z, WALKER.headroom);
    const headroom = crouched ? WALKER.crouchedHeadroom : WALKER.headroom;
    const pace = pressed(KEYS.brisk) && !crouched ? WALKER.briskPace : WALKER.pace;
    const next = walkStep(now, now.heading, ahead, aside, pace * deltaS, (x, z) =>
      space.blocked(x, z, headroom)
    );
    const walked = Math.hypot(next.x - now.x, next.z - now.z);
    now.x = next.x;
    now.z = next.z;
    now.stride += (walked / WALKER.pace) * STEP_RATE * Math.PI * 2;

    const eyeWanted = crouched ? WALKER.crouchedEyeHeight : WALKER.eyeHeight;
    const eyeBefore = now.eye;
    now.eye += (eyeWanted - now.eye) * Math.min(1, CROUCH_RATE * deltaS);
    if (Math.abs(eyeWanted - now.eye) < 0.002) now.eye = eyeWanted;

    const settling = now.eye !== eyeBefore;
    if (walked === 0 && !settling && !now.turned) return;
    now.turned = false;
    camera.rotation.order = YAW_FIRST;
    camera.rotation.set(now.pitch, now.heading, 0);
    camera.position.set(now.x, now.eye + Math.sin(now.stride) * HEAD_BOB, now.z);
    onMoved();
    if (walked > 0 || settling || ahead !== 0 || aside !== 0) invalidate();
  });

  return null;
}

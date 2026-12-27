import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Mesh, type Object3D, PerspectiveCamera, Vector3 } from 'three';
import { clamp } from '@/lib/utils/math';
import type { Degrees, Hertz, Meters, Radians, Seconds } from '@/types/units';
import {
  WALKER,
  WALK_KEY_CODES,
  type WalkApron,
  type WalkSpace,
  createWalkSpace,
  keyTurn,
  nearestFreePlace,
  offGround,
  walkStep,
} from './walkSpace';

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
/**
 * How far the wheel zooms on foot, by the angle the view takes in from top to bottom: out to a
 * 16 mm lens on a full frame and in to a 200 mm one.
 */
const ZOOM: { widest: Degrees; narrowest: Degrees } = { widest: 74, narrowest: 6.9 };
/** One notch of a mouse wheel (100 units) takes in about a tenth less or more. */
const ZOOM_PER_WHEEL_UNIT = 0.001;

/** The keys by position on the keyboard, so they sit under the same fingers on any layout. */
const [AHEAD, LEFT, BACK, RIGHT] = WALK_KEY_CODES.move;
const KEYS = {
  ahead: [AHEAD, 'ArrowUp'],
  back: [BACK, 'ArrowDown'],
  left: [LEFT, 'ArrowLeft'],
  right: [RIGHT, 'ArrowRight'],
  // The view turned on the spot, for going round the aircraft without the mouse.
  turnLeft: [WALK_KEY_CODES.turnLeft],
  turnRight: [WALK_KEY_CODES.turnRight],
  brisk: ['ShiftLeft', 'ShiftRight'],
  crouch: [WALK_KEY_CODES.crouch, 'ControlLeft'],
  // Seated only: the head goes up and down as well.
  up: [WALK_KEY_CODES.up],
  down: [WALK_KEY_CODES.down],
};
/** Lights the hand torch or puts it out. */
const TORCH_KEY = WALK_KEY_CODES.torch;
const HANDLED = new Set<string>(Object.values(KEYS).flat());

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
  /** The apron beyond the door, when there is one to walk out onto. */
  apron?: WalkApron;
  /** Called on every frame in which the view moved. */
  onMoved: () => void;
  /** Called when the walker steps out of the hall, or back in. */
  onOutside?: (outside: boolean) => void;
  /** Called when the walker presses the key of the hand torch. */
  onTorch?: () => void;
  /**
   * The camera is the pilot's head instead of a person on the floor: it starts at this eye point
   * facing `heading`, moves freely with the keys as X-Plane's inside view does, with nothing in
   * its way, and stays within `reach` of where it began.
   */
  seat?: { eye: [Meters, Meters, Meters]; heading: Radians; reach: Meters };
  /** The walker stands still and the keys do nothing, as while a picture is being traced. */
  locked?: boolean;
}

/**
 * The camera as a person on the hangar floor: eyes at standing height, walking at a walking
 * pace with the keys, looking round by dragging or with the two turn keys. The aircraft is solid, so it is walked round,
 * or under where a wing or a tail is high enough, and bending down gets under more of it.
 */
export function WalkAround({
  obstacles,
  halfWidth,
  halfDepth,
  apron,
  onMoved,
  onOutside,
  onTorch,
  seat,
  locked = false,
}: WalkAroundProps) {
  const getState = useThree((state) => state.get);
  const canvas = useThree((state) => state.gl.domElement);
  const invalidate = useThree((state) => state.invalidate);
  // The plan covers the apron too when there is one; the door's state is not part of it.
  const planHalfWidth = Math.max(halfWidth, apron?.halfWidth ?? 0);
  const planHalfDepth = halfDepth + (apron?.reach ?? 0);
  const plan = useMemo(
    () => walkSpaceAround(obstacles, planHalfWidth, planHalfDepth),
    [obstacles, planHalfWidth, planHalfDepth]
  );
  const space = useMemo<Pick<WalkSpace, 'blocked'>>(() => {
    const ground = { halfWidth, halfDepth, apron };
    return {
      blocked: (x, z, headroom) => offGround(ground, x, z) || plan.blocked(x, z, headroom),
    };
  }, [plan, halfWidth, halfDepth, apron]);
  const wasOutside = useRef(false);
  useEffect(
    () => () => {
      if (wasOutside.current) onOutside?.(false);
      wasOutside.current = false;
    },
    [onOutside]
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
  /** The lens the walk began with, which a drag is tuned for and which is put back after. */
  const started = useRef<Degrees>(0);
  const held = useRef(new Set<string>());
  const stood = useRef(locked);
  const torchKey = useRef(onTorch);
  useEffect(() => {
    torchKey.current = onTorch;
  }, [onTorch]);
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
    if (camera instanceof PerspectiveCamera) started.current = camera.fov;
    Object.assign(
      walker.current,
      seat
        ? { x: seat.eye[0], z: seat.eye[2], eye: seat.eye[1], heading: seat.heading }
        : { ...place, heading: Math.atan2(place.x, place.z), eye: WALKER.eyeHeight },
      { pitch: 0, turned: true }
    );
    invalidate();
    return () => {
      if (camera instanceof PerspectiveCamera && camera.fov !== started.current) {
        camera.fov = started.current;
        camera.updateProjectionMatrix();
      }
      camera.rotation.order = turnedBefore;
    };
  }, [getState, space, halfWidth, halfDepth, seat, invalidate]);

  useEffect(() => {
    const keys = held.current;
    const onKey = (event: KeyboardEvent) => {
      // A shortcut of the app or the system (Cmd+Z, Alt+Tab) is not a step or a turn. A key
      // let go of is always noted, so none stays held after its shortcut.
      if (event.type === 'keydown' && (event.metaKey || event.altKey)) return;
      if (event.code === TORCH_KEY && !typingInto(event.target)) {
        event.preventDefault();
        if (event.type === 'keydown' && !event.repeat && !stood.current) torchKey.current?.();
        return;
      }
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
      // Zoomed in, the same drag turns the view less, so what is looked at moves as far.
      const { camera } = getState();
      const perPixel =
        TURN_PER_PIXEL *
        (camera instanceof PerspectiveCamera ? Math.min(1, camera.fov / started.current) : 1);
      now.heading -= event.movementX * perPixel;
      now.pitch = clamp(now.pitch - event.movementY * perPixel, -STEEPEST_LOOK, STEEPEST_LOOK);
      now.turned = true;
      invalidate();
    };
    const onUp = (event: PointerEvent) => {
      dragging = false;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    };
    const onWheel = (event: WheelEvent) => {
      const { camera } = getState();
      if (!(camera instanceof PerspectiveCamera)) return;
      event.preventDefault();
      camera.fov = clamp(
        camera.fov * Math.exp(event.deltaY * ZOOM_PER_WHEEL_UNIT),
        ZOOM.narrowest,
        ZOOM.widest
      );
      camera.updateProjectionMatrix();
      walker.current.turned = true;
      invalidate();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', letGo);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    return () => {
      keys.clear();
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', letGo);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    };
  }, [canvas, invalidate, getState]);

  useFrame(({ camera }, elapsedS) => {
    const now = walker.current;
    const keys = held.current;
    const pressed = (codes: string[]) => codes.some((code) => keys.has(code));
    const deltaS = Math.min(elapsedS, LONGEST_STRIDE_S);
    const ahead = Number(pressed(KEYS.ahead)) - Number(pressed(KEYS.back));
    const aside = Number(pressed(KEYS.right)) - Number(pressed(KEYS.left));
    const turn = Number(pressed(KEYS.turnRight)) - Number(pressed(KEYS.turnLeft));
    if (turn !== 0) {
      const zoom = camera instanceof PerspectiveCamera ? camera.fov / started.current : 1;
      now.heading = keyTurn(now.heading, turn, deltaS, zoom, pressed(KEYS.brisk));
      now.turned = true;
    }

    if (seat) {
      // A head moved about the cabin: level with the keys, up and down with two more.
      const [eyeX, eyeY, eyeZ] = seat.eye;
      const rise = Number(pressed(KEYS.up)) - Number(pressed(KEYS.down));
      const pace = pressed(KEYS.brisk) ? WALKER.briskPace : WALKER.pace;
      const next = walkStep(
        now,
        now.heading,
        ahead,
        aside,
        pace * deltaS,
        (x, z) => Math.hypot(x - eyeX, z - eyeZ) > seat.reach
      );
      const eye = clamp(now.eye + rise * pace * deltaS, eyeY - seat.reach, eyeY + seat.reach);
      const moved = next.x !== now.x || next.z !== now.z || eye !== now.eye;
      if (!moved && !now.turned) return;
      Object.assign(now, { x: next.x, z: next.z, eye, turned: false });
      camera.rotation.order = YAW_FIRST;
      camera.rotation.set(now.pitch, now.heading, 0);
      camera.position.set(now.x, now.eye, now.z);
      onMoved();
      if (moved || turn !== 0) invalidate();
      return;
    }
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
    const isOutside = now.z < -halfDepth;
    if (isOutside !== wasOutside.current) {
      wasOutside.current = isOutside;
      onOutside?.(isOutside);
    }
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
    if (walked > 0 || settling || ahead !== 0 || aside !== 0 || turn !== 0) invalidate();
  });

  return null;
}

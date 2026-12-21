import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Html, Hud } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import {
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { cn } from '@/lib/utils/helpers';
import type { Degrees, Meters } from '@/types/units';
import {
  BALANCE_COLORS,
  type BalanceMarks,
  buildBalanceMarks,
  glowMaterial,
  measureInsideRoom,
} from './balanceMarks';

/** The x-ray is drawn after the effect chain (1) and after a picture is handed over (2). */
const XRAY_PRIORITY = 3;
/** The marks after the x-ray, on a fresh depth, so the skin never hides what is inside it. */
const MARKS_PRIORITY = 4;
/** Labels are sorted out once every label has been put in its place for the frame. */
const LABEL_SORT_PRIORITY = 5;
/** How much of the finished picture the veil hides, so the x-ray reads over any light. */
const VEIL_OPACITY = 0.88;
/** Labels stay under the preview's own cards and menus. */
const LABEL_Z: [number, number] = [5, 0];

/** One label: what is loaded there and how much. */
export interface BalanceLabel {
  name: string;
  value: string;
}

/** The labels' text, formatted in the user's units by the preview. */
export interface BalanceLabels {
  /** Each station's load, or null for an empty one. */
  stations: (BalanceLabel | null)[];
  /** Each tank's fuel, or null for an empty one. */
  tanks: (BalanceLabel | null)[];
  cg: { heading: string; value: string; detail: string };
}

interface BalanceOverlayProps {
  marks: BalanceMarks;
  labels: BalanceLabels;
  /** The aircraft as drawn: its parts are drawn again as an x-ray, moving with them. */
  skin: Object3D;
  /** What the aircraft is parked in: the marks are placed in its space. */
  subject: Object3D;
  pitch: Degrees;
  /** Where the floor is in the aircraft's space. */
  floorY: Meters;
  /** Nose to tail. */
  length: Meters;
}

/** Covers the picture: drawn straight in clip space, so it needs no camera. */
function createVeil(): Mesh {
  const veil = new Mesh(
    new PlaneGeometry(2, 2),
    new ShaderMaterial({
      uniforms: {
        color: { value: new Color(BALANCE_COLORS.veil) },
        opacity: { value: VEIL_OPACITY },
      },
      vertexShader: /* glsl */ `void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform float opacity;
        void main() {
          gl_FragColor = vec4(color, opacity);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
  );
  veil.frustumCulled = false;
  veil.renderOrder = -1;
  return veil;
}

/**
 * Weight and balance over the 3D preview: the aircraft as an x-ray, the load at each station and
 * tank, and the centre of gravity between its limits. It is a layer drawn over the finished
 * picture in screen colours, so it takes no part in the light, the exposure or a saved picture.
 */
export function BalanceOverlay({ skin, subject, pitch, length, ...rest }: BalanceOverlayProps) {
  const { balance } = rest.marks;
  // The room inside the skin at each station: measured once, with the aircraft at rest.
  const rooms = useMemo(() => {
    skin.updateWorldMatrix(true, true);
    return measureInsideRoom(skin, subject, balance, pitch, length);
  }, [skin, subject, balance, pitch, length]);
  return (
    <>
      <Hud renderPriority={XRAY_PRIORITY}>
        <XRay skin={skin} />
      </Hud>
      <Hud renderPriority={MARKS_PRIORITY}>
        <Marks {...rest} subject={subject} pitch={pitch} length={length} rooms={rooms} />
      </Hud>
    </>
  );
}

/**
 * The veil, then the aircraft's own geometry as glass: its parts first write only their depth,
 * so the glow that follows lights the nearest surface alone. Without that, every part behind it
 * (cabin, engines, ducts) would add its own glow, and an airliner's would sum to a solid white.
 */
function XRay({ skin }: { skin: Object3D }) {
  const veil = useMemo(() => createVeil(), []);
  useEffect(
    () => () => {
      veil.geometry.dispose();
      (veil.material as ShaderMaterial).dispose();
    },
    [veil]
  );
  const xray = useMemo(() => {
    const glow = glowMaterial(BALANCE_COLORS.skin, 0.05, 0.9);
    // Set a hair behind, so the glow's own surface passes the depth test it wrote.
    const depth = new MeshBasicMaterial({
      colorWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const pairs: [Mesh, Mesh, Object3D][] = [];
    skin.traverse((part) => {
      if (!(part instanceof Mesh)) return;
      const front = new Mesh(part.geometry, depth);
      const lit = new Mesh(part.geometry, glow);
      for (const copy of [front, lit]) copy.matrixAutoUpdate = false;
      pairs.push([front, lit, part]);
    });
    // Moving parts move: each copy is put where its part now is, frame by frame.
    const follow = () => {
      for (const [front, lit, part] of pairs) {
        for (const copy of [front, lit]) {
          copy.matrix.copy(part.matrixWorld);
          copy.matrixWorld.copy(part.matrixWorld);
          copy.visible = part.visible;
        }
      }
    };
    return {
      copies: pairs.flatMap(([front, lit]) => [front, lit]),
      follow,
      dispose: () => {
        glow.dispose();
        depth.dispose();
      },
    };
  }, [skin]);
  useEffect(() => xray.dispose, [xray]);
  useFrame(xray.follow);
  return (
    <>
      <primitive object={veil} />
      {xray.copies.map((copy) => (
        <primitive key={copy.uuid} object={copy} />
      ))}
    </>
  );
}

const LABEL_CLASS =
  'bg-popover/85 border-border pointer-events-none flex items-baseline gap-1.5 rounded-sm border px-1.5 py-0.5 whitespace-nowrap select-none';

/** Labels that would lie over one already shown fade out, and back once there is room. */
const LABEL_FADE = 'transition-opacity duration-150';

function LoadLabel({
  label,
  tone,
  ref,
}: {
  label: BalanceLabel;
  tone: string;
  ref: (element: HTMLDivElement | null) => void;
}) {
  return (
    <div ref={ref} className={cn(LABEL_CLASS, LABEL_FADE, '-translate-y-full')}>
      <span className="text-muted-foreground text-2xs">{label.name}</span>
      <span className={cn('font-mono text-xs', tone)}>{label.value}</span>
    </div>
  );
}

function Marks({
  marks,
  labels,
  subject,
  pitch,
  floorY,
  length,
  rooms,
}: Omit<BalanceOverlayProps, 'skin'> & { rooms: ReturnType<typeof measureInsideRoom> }) {
  const invalidate = useThree((state) => state.invalidate);
  // The marks are placed in the parked aircraft's space, which does not move.
  const built = useMemo(() => {
    const made = buildBalanceMarks(marks, pitch, { floorY, length, rooms });
    subject.updateWorldMatrix(true, false);
    made.group.matrixAutoUpdate = false;
    made.group.matrix.copy(subject.matrixWorld);
    made.group.updateMatrixWorld(true);
    return made;
  }, [marks, pitch, floorY, length, rooms, subject]);
  useEffect(() => built.dispose, [built]);
  useLayoutEffect(invalidate, [built, invalidate]);

  // Where labels would cover one another (a nose-on view lines every station up), the first in
  // this order is shown: the centre of gravity, then the heaviest loads, then the fuel.
  // The labels' elements, as React hands them over: kept for the frame loop, never read in render.
  const [shown] = useState(() => new Map<string, HTMLDivElement>());
  const order = useMemo(
    () => [
      'cg',
      ...marks.stations
        .map(({ load }, i) => ({ load, key: `station-${i}` }))
        .sort((a, b) => b.load - a.load)
        .map(({ key }) => key),
      ...marks.balance.tanks.map((_, i) => `tank-${i}`),
    ],
    [marks]
  );
  const keep = (key: string) => (element: HTMLDivElement | null) => {
    if (element) shown.set(key, element);
    else shown.delete(key);
  };
  useFrame(() => {
    const taken: DOMRect[] = [];
    for (const key of order) {
      const element = shown.get(key);
      if (!element) continue;
      const box = element.getBoundingClientRect();
      // Behind the camera, a label is not laid out at all.
      if (box.width === 0) continue;
      const covers = taken.some(
        (other) =>
          box.left < other.right &&
          box.right > other.left &&
          box.top < other.bottom &&
          box.bottom > other.top
      );
      element.style.opacity = covers ? '0' : '1';
      if (!covers) taken.push(box);
    }
  }, LABEL_SORT_PRIORITY);

  const place = (local: [Meters, Meters, Meters]) => {
    subject.updateWorldMatrix(true, false);
    return subject.localToWorld(new Vector3(...local));
  };

  return (
    <>
      <primitive object={built.group} />
      {built.labels.stations.map((at, i) => {
        const label = labels.stations[i];
        const cargo = marks.balance.stations[i]?.kind === 'cargo';
        return (
          label && (
            <Html key={`station-${i}`} position={place(at)} zIndexRange={LABEL_Z} center>
              <LoadLabel
                ref={keep(`station-${i}`)}
                label={label}
                tone={cargo ? 'text-warning' : 'text-success'}
              />
            </Html>
          )
        );
      })}
      {built.labels.tanks.map((at, i) => {
        const label = labels.tanks[i];
        return (
          label && (
            <Html key={`tank-${i}`} position={place(at)} zIndexRange={LABEL_Z} center>
              <LoadLabel ref={keep(`tank-${i}`)} label={label} tone="text-primary" />
            </Html>
          )
        );
      })}
      <Html position={place(built.labels.cg)} zIndexRange={LABEL_Z}>
        <div
          ref={keep('cg')}
          className={cn(
            LABEL_CLASS,
            LABEL_FADE,
            'translate-x-3 -translate-y-1/2 flex-col items-start gap-0'
          )}
        >
          <span className="text-muted-foreground text-2xs tracking-wider uppercase">
            {labels.cg.heading}
          </span>
          <span
            className={cn(
              'font-mono text-sm',
              marks.withinLimits ? 'text-foreground' : 'text-destructive'
            )}
          >
            {labels.cg.value}
          </span>
          <span className={cn('text-xs', marks.withinLimits ? 'text-success' : 'text-destructive')}>
            {labels.cg.detail}
          </span>
        </div>
      </Html>
    </>
  );
}

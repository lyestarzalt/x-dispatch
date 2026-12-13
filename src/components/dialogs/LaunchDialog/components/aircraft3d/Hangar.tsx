import { memo, useEffect, useMemo, useRef } from 'react';
import { Environment, Lightformer, useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import {
  CanvasTexture,
  type Group,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
  Vector2,
} from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import type { Meters } from '@/types/units';
import wallArm from '../../../../../../assets/hangar/factory_wall_arm.jpg';
import wallColor from '../../../../../../assets/hangar/factory_wall_diff.jpg';
import wallNormal from '../../../../../../assets/hangar/factory_wall_nor_gl.jpg';
import floorArm from '../../../../../../assets/hangar/hangar_concrete_floor_arm.jpg';
import floorColor from '../../../../../../assets/hangar/hangar_concrete_floor_diff.jpg';
import floorNormal from '../../../../../../assets/hangar/hangar_concrete_floor_nor_gl.jpg';

// The lookup tables three.js needs to shade rectangular lights.
RectAreaLightUniformsLib.init();

/** Ground covered by one repeat of the floor scan (shot at 2 m, laid larger so the repeat does not show). */
const FLOOR_TILE_M: Meters = 5;
/** Wall covered by one repeat of the cladding scan. */
const WALL_TILE_M: Meters = 3;
/** Rows of roof lights across the hangar. */
const LIGHT_ROWS = 5;
const BACKGROUND = '#0b0d10';
/** Paint over the cladding scan, and how deep its ribs read. */
const WALL_PAINT = '#d3d8dd';
/**
 * Light the walls get from the floor and from each other. The roof lights face down and a
 * real-time scene has no bounce, so without it the walls stay in the dark.
 */
const WALL_BOUNCE = '#3d4043';
const CLADDING_DEPTH = new Vector2(0.7, 0.7);
const STEEL = '#2b3037';
const DOOR = { width: 0.95, height: 2.1 } as const satisfies Record<string, Meters>;
const CONE = { radius: 0.14, height: 0.5 } as const satisfies Record<string, Meters>;
const EXIT_SIGN: [number, number, number] = [0.2, 2.2, 0.6];
/** The lit face of a roof fixture, in scene-linear units above 1 so it glows. */
const LAMP: [number, number, number] = [6, 5.8, 5.4];
const LAMP_COLOR = '#f7f9ff';
/** Radiance of a roof light. With the fixture sized to the roof height this lights any hangar alike. */
const LAMP_RADIANCE = 80;
/**
 * Rectangular lights are the costliest thing in the scene, so three of them stand in for the five
 * fixtures: the middle row and one each side, each carrying its neighbour's share.
 */
const LIT_ROWS = 3;
/**
 * How bright each surface is in the reflection map, in scene-linear units: what the lit hangar
 * gives back, read off the rendered frame, so the aircraft mirrors the room it stands in.
 */
const REFLECTED = {
  floor: '#b3b3b3',
  wall: '#d2d5d8',
  roof: '#565b62',
  steel: '#1b1e22',
  lamp: 10,
};
const ENVIRONMENT_GAIN = 1.9;
/** Where the reflection map is taken from, as a share of the hangar's height: about the fuselage. */
const CAPTURE_HEIGHT = 0.2;
/** The scene properties the background colour and the fog attach to (react-three-fiber). */
const SCENE_SLOT = { background: 'background', fog: 'fog' } as const;

export interface HangarSize {
  /** Across the wings. */
  width: Meters;
  /** Nose to tail. */
  depth: Meters;
  height: Meters;
}

/** A hangar that fits an aircraft whose longer side (span or length) is `reach`. */
export function hangarSizeFor(reach: Meters, aircraftHeight: Meters): HangarSize {
  return {
    width: reach * 4,
    depth: reach * 4.2,
    height: Math.max(aircraftHeight * 1.9, reach * 0.42),
  };
}

/** How each scan is regraded: the cladding is green with moss, the concrete brown with dust. */
const CLADDING_GRADE = 'grayscale(1) brightness(1.35) contrast(0.75)';
const CONCRETE_GRADE = 'grayscale(0.85) brightness(1.25) contrast(0.9)';

/** Keeps a scan's streaks, rivets and joints and regrades its colour. */
function regraded(source: Texture, grade: string): CanvasTexture {
  const image = source.image as HTMLImageElement;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (context) {
    context.filter = grade;
    context.drawImage(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * Light that never reaches a corner: darker where a wall meets the floor and under the roof. Laid
 * over each wall, it stands in for the bounced light a real-time scene does not compute.
 */
function wallShade(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, 'rgba(0,0,0,0.3)');
    gradient.addColorStop(0.2, 'rgba(0,0,0,0.05)');
    gradient.addColorStop(0.65, 'rgba(0,0,0,0.05)');
    gradient.addColorStop(0.92, 'rgba(0,0,0,0.2)');
    gradient.addColorStop(1, 'rgba(0,0,0,0.4)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 4, 256);
  }
  return new CanvasTexture(canvas);
}

function tiled(texture: Texture, repeatX: number, repeatY: number, srgb: boolean): Texture {
  const copy = texture.clone();
  copy.wrapS = copy.wrapT = RepeatWrapping;
  copy.repeat.set(repeatX, repeatY);
  copy.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  copy.anisotropy = 16;
  copy.needsUpdate = true;
  return copy;
}

/**
 * A maintenance hangar built around the origin, floor at y = 0: steel frame, clad walls, rows of
 * roof lights and a sealed concrete floor. The roof lights are real rectangular
 * lights, so the floor, the walls and the paint all show the same long highlights. The roof is
 * hidden while the camera is above it.
 */
export const Hangar = memo(function Hangar({ width, depth, height }: HangarSize) {
  const scans = useTexture({ floorColor, floorNormal, floorArm, wallColor, wallNormal, wallArm });
  const textures = useMemo(() => {
    const cladding = regraded(scans.wallColor, CLADDING_GRADE);
    const concrete = regraded(scans.floorColor, CONCRETE_GRADE);
    const shade = wallShade();
    const wall = (length: Meters) => {
      const x = length / WALL_TILE_M;
      const y = height / WALL_TILE_M;
      return {
        map: tiled(cladding, x, y, true),
        normalMap: tiled(scans.wallNormal, x, y, false),
        arm: tiled(scans.wallArm, x, y, false),
      };
    };
    const fx = width / FLOOR_TILE_M;
    const fz = depth / FLOOR_TILE_M;
    return {
      cladding,
      concrete,
      shade,
      floor: {
        map: tiled(concrete, fx, fz, true),
        normalMap: tiled(scans.floorNormal, fx, fz, false),
        arm: tiled(scans.floorArm, fx, fz, false),
      },
      side: wall(depth),
      end: wall(width),
    };
  }, [scans, width, depth, height]);
  useEffect(
    () => () => {
      textures.cladding.dispose();
      textures.concrete.dispose();
      textures.shade.dispose();
      for (const set of [textures.floor, textures.side, textures.end]) {
        Object.values(set).forEach((t) => t.dispose());
      }
    },
    [textures]
  );

  const bays = Math.max(4, Math.round(depth / Math.max(6, height * 0.9)));
  const bayDepth = depth / bays;
  const frames = Array.from({ length: bays + 1 }, (_, i) => -depth / 2 + i * bayDepth);
  const column = Math.max(0.3, height * 0.035);
  const truss = Math.max(0.5, height * 0.07);
  const lightRows = Array.from(
    { length: LIGHT_ROWS },
    (_, i) => (i / (LIGHT_ROWS - 1) - 0.5) * width * 0.6
  );
  const litRows = Array.from(
    { length: LIT_ROWS },
    (_, i) => (i / (LIT_ROWS - 1) - 0.5) * width * 0.45
  );
  const lampY = height - truss * 1.25;
  const lampWidth = height * 0.03;
  const lampLength = depth * 0.9;

  // Seen from above the trusses the roof would hide the aircraft, so it is lifted off like a lid.
  const roof = useRef<Group>(null);
  const roofLine = height - truss * 2;
  useFrame(({ camera }) => {
    if (roof.current) roof.current.visible = camera.position.y < roofLine;
  });

  // One shading sheet just inside each wall: left, right, nose end, tail end.
  const shadedWalls: {
    key: string;
    position: [number, number, number];
    turn: number;
    length: Meters;
  }[] = [
    {
      key: 'left',
      position: [-(width / 2 - 0.02), height / 2, 0],
      turn: Math.PI / 2,
      length: depth,
    },
    {
      key: 'right',
      position: [width / 2 - 0.02, height / 2, 0],
      turn: -Math.PI / 2,
      length: depth,
    },
    { key: 'nose', position: [0, height / 2, -(depth / 2 - 0.02)], turn: 0, length: width },
    { key: 'tail', position: [0, height / 2, depth / 2 - 0.02], turn: Math.PI, length: width },
  ];

  return (
    <group>
      <color attach={SCENE_SLOT.background} args={[BACKGROUND]} />
      <fog attach={SCENE_SLOT.fog} args={[BACKGROUND, depth * 1.5, depth * 5]} />

      {/*
        What the aircraft mirrors: the hangar itself, drawn once into a reflection map at the
        brightness its surfaces have under the roof lights. Costs nothing per frame.
      */}
      <Environment resolution={512} frames={1} environmentIntensity={ENVIRONMENT_GAIN}>
        <color attach={SCENE_SLOT.background} args={[BACKGROUND]} />
        {/* The map is taken from the origin, so the hangar is lowered to put that at fuselage height. */}
        <group position-y={-height * CAPTURE_HEIGHT}>
          <mesh rotation-x={-Math.PI / 2}>
            <planeGeometry args={[width, depth]} />
            <meshBasicMaterial map={textures.floor.map} color={REFLECTED.floor} />
          </mesh>
          <mesh position-y={height} rotation-x={Math.PI / 2}>
            <planeGeometry args={[width, depth]} />
            <meshBasicMaterial color={REFLECTED.roof} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh
              key={`side${side}`}
              position={[(side * width) / 2, height / 2, 0]}
              rotation-y={(-side * Math.PI) / 2}
            >
              <planeGeometry args={[depth, height]} />
              <meshBasicMaterial map={textures.side.map} color={REFLECTED.wall} />
            </mesh>
          ))}
          {[-1, 1].map((end) => (
            <mesh
              key={`end${end}`}
              position={[0, height / 2, (end * depth) / 2]}
              rotation-y={end === 1 ? Math.PI : 0}
            >
              <planeGeometry args={[width, height]} />
              <meshBasicMaterial map={textures.end.map} color={REFLECTED.wall} />
            </mesh>
          ))}
          {shadedWalls.map((wall) => (
            <mesh key={wall.key} position={wall.position} rotation-y={wall.turn}>
              <planeGeometry args={[wall.length, height]} />
              <meshBasicMaterial map={textures.shade} transparent depthWrite={false} />
            </mesh>
          ))}
          {frames.map((z) => (
            <mesh key={z} position={[0, height - truss / 2, z]}>
              <boxGeometry args={[width, truss, column * 0.6]} />
              <meshBasicMaterial color={REFLECTED.steel} />
            </mesh>
          ))}
          {frames.flatMap((z) =>
            [-1, 1].map((side) => (
              <mesh
                key={`${z}:${side}`}
                position={[side * (width / 2 - column / 2), height / 2, z]}
              >
                <boxGeometry args={[column, height, column]} />
                <meshBasicMaterial color={REFLECTED.steel} />
              </mesh>
            ))
          )}
          {lightRows.map((x) => (
            <Lightformer
              key={x}
              form="rect"
              intensity={REFLECTED.lamp}
              color={LAMP_COLOR}
              position={[x, lampY, 0]}
              rotation-x={Math.PI / 2}
              scale={[lampWidth * 2.5, lampLength, 1]}
            />
          ))}
        </group>
      </Environment>

      <mesh rotation-x={-Math.PI / 2}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial
          map={textures.floor.map}
          normalMap={textures.floor.normalMap}
          roughnessMap={textures.floor.arm}
          color="#c9ced4"
          metalness={0}
        />
      </mesh>

      {/* Painted lead-in line under the fuselage and the safety lines along the walls. */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.004}>
        <planeGeometry args={[0.15, depth * 0.94]} />
        <meshStandardMaterial
          color="#b8921f"
          roughness={0.55}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          rotation-x={-Math.PI / 2}
          position={[side * (width / 2 - column * 3), 0.004, 0]}
        >
          <planeGeometry args={[0.12, depth * 0.94]} />
          <meshStandardMaterial
            color="#9c2a22"
            roughness={0.55}
            polygonOffset
            polygonOffsetFactor={-2}
          />
        </mesh>
      ))}

      {/* Clad walls: the two sides, then the two ends. */}
      {[-1, 1].map((side) => (
        <mesh
          key={`side${side}`}
          position={[(side * width) / 2, height / 2, 0]}
          rotation-y={(-side * Math.PI) / 2}
        >
          <planeGeometry args={[depth, height]} />
          <meshStandardMaterial
            map={textures.side.map}
            emissiveMap={textures.side.map}
            normalMap={textures.side.normalMap}
            roughnessMap={textures.side.arm}
            normalScale={CLADDING_DEPTH}
            color={WALL_PAINT}
            emissive={WALL_BOUNCE}
            metalness={0}
          />
        </mesh>
      ))}
      {[-1, 1].map((end) => (
        <mesh
          key={`end${end}`}
          position={[0, height / 2, (end * depth) / 2]}
          rotation-y={end === 1 ? Math.PI : 0}
        >
          <planeGeometry args={[width, height]} />
          <meshStandardMaterial
            map={textures.end.map}
            emissiveMap={textures.end.map}
            normalMap={textures.end.normalMap}
            roughnessMap={textures.end.arm}
            normalScale={CLADDING_DEPTH}
            color={WALL_PAINT}
            emissive={WALL_BOUNCE}
            metalness={0}
          />
        </mesh>
      ))}

      {shadedWalls.map((wall) => (
        <mesh key={wall.key} position={wall.position} rotation-y={wall.turn}>
          <planeGeometry args={[wall.length, height]} />
          <meshBasicMaterial map={textures.shade} transparent depthWrite={false} />
        </mesh>
      ))}

      {/* Things of a known size, so the eye can judge the aircraft: a door in each side wall, cones. */}
      {[-1, 1].map((side) => (
        <group
          key={`door${side}`}
          position={[side * (width / 2 - 0.03), 0, bayDepth / 2]}
          rotation-y={(-side * Math.PI) / 2}
        >
          <mesh position-y={DOOR.height / 2}>
            <planeGeometry args={[DOOR.width, DOOR.height]} />
            <meshStandardMaterial color="#2f5d8a" roughness={0.5} metalness={0.3} />
          </mesh>
          <mesh position={[0, DOOR.height + 0.25, 0.01]}>
            <planeGeometry args={[0.6, 0.2]} />
            <meshBasicMaterial color={EXIT_SIGN} toneMapped={false} />
          </mesh>
        </group>
      ))}
      {[-1, 1].flatMap((side) =>
        [-1, 1].map((end) => (
          <mesh
            key={`cone${side}:${end}`}
            position={[side * width * 0.16, CONE.height / 2, end * depth * 0.15]}
          >
            <coneGeometry args={[CONE.radius, CONE.height, 16]} />
            <meshStandardMaterial color="#e2571c" roughness={0.6} />
          </mesh>
        ))
      )}

      {/* Steel frame: a column each side at every bay. */}
      {frames.flatMap((z) =>
        [-1, 1].map((side) => (
          <mesh key={`${z}:${side}`} position={[side * (width / 2 - column / 2), height / 2, z]}>
            <boxGeometry args={[column, height, column]} />
            <meshStandardMaterial color={STEEL} roughness={0.45} metalness={0.7} />
          </mesh>
        ))
      )}

      {/* The roof: deck, a truss across at every bay, the light fixtures in their housings. */}
      <group ref={roof}>
        <mesh position-y={height} rotation-x={Math.PI / 2}>
          <planeGeometry args={[width, depth]} />
          <meshStandardMaterial color="#30343a" roughness={0.85} />
        </mesh>
        {frames.map((z) => (
          <group key={z} position-z={z}>
            <mesh position-y={height - truss / 2}>
              <boxGeometry args={[width, truss, column * 0.6]} />
              <meshStandardMaterial color={STEEL} roughness={0.45} metalness={0.7} />
            </mesh>
            <mesh position-y={height - truss * 1.6}>
              <boxGeometry args={[width, column * 0.35, column * 0.35]} />
              <meshStandardMaterial color={STEEL} roughness={0.45} metalness={0.7} />
            </mesh>
          </group>
        ))}
        {lightRows.map((x) => (
          <group key={x} position={[x, lampY, 0]}>
            <mesh position-y={lampWidth * 0.3}>
              <boxGeometry args={[lampWidth * 1.5, lampWidth * 0.5, lampLength * 1.005]} />
              <meshStandardMaterial color="#3a3f46" roughness={0.4} metalness={0.8} />
            </mesh>
            <mesh rotation-x={Math.PI / 2}>
              <planeGeometry args={[lampWidth, lampLength]} />
              <meshBasicMaterial color={LAMP} toneMapped={false} fog={false} />
            </mesh>
          </group>
        ))}
      </group>
      {/* The light those fixtures throw: rectangles of their own size, facing the floor. */}
      {litRows.map((x) => (
        <rectAreaLight
          key={x}
          position={[x, lampY - 0.02, 0]}
          rotation-x={-Math.PI / 2}
          width={lampWidth}
          height={lampLength}
          intensity={(LAMP_RADIANCE * LIGHT_ROWS) / LIT_ROWS}
          color={LAMP_COLOR}
        />
      ))}
    </group>
  );
});

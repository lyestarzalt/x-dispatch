import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Group,
  type Intersection,
  Line,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  OctahedronGeometry,
  PlaneGeometry,
  Raycaster,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { acfPoint } from '@/lib/aircraftModel/stance';
import type { AcfPoint, AircraftBalance, LoadPlace } from '@/types/aircraft';
import type { Degrees, Feet, Meters, Pounds } from '@/types/units';

/**
 * The balance view's colours: the app's own tokens (`index.css`, dark theme), as the view is
 * drawn over a dark veil whichever theme is on.
 */
export const BALANCE_COLORS = {
  /** `--info` */
  skin: '#55C7F3',
  /** `--success` */
  person: '#23C16B',
  /** `--warning` */
  cargo: '#FFB323',
  /** `--primary` */
  fuel: '#0FB5E8',
  /** `--foreground` */
  cg: '#FFFFFF',
  /** `--destructive` */
  outside: '#FF5247',
  /** `--background` */
  veil: '#06090D',
} as const;

/** What the view shows: each station's and tank's load, and the centre of gravity. */
export interface BalanceMarks {
  balance: AircraftBalance;
  /** Each payload station's load and maximum, in the order of `balance.stations`. */
  stations: { load: Pounds; max: Pounds }[];
  /** Each tank's fill, 0 to 1, in the order of `balance.tanks`; null for a tank that holds none. */
  tanks: (number | null)[];
  /** The loaded centre of gravity, aft of the reference point, and whether all is in limits. */
  cg: Feet;
  withinLimits: boolean;
}

/** How far the skin is from a point inside it; null where no skin was met. */
export interface InsideRoom {
  /** To the nearer side wall. */
  side: Meters | null;
  up: Meters | null;
  down: Meters | null;
}

/** The aircraft the marks are drawn in: its size, and the room inside it at each station. */
export interface BalanceFrame {
  /** Where the floor is in the aircraft's space. */
  floorY: Meters;
  /** Nose to tail. */
  length: Meters;
  /** The room about each station, in the order of `balance.stations` (see `measureInsideRoom`). */
  rooms: InsideRoom[];
}

/**
 * The marks are drawn to size on the Cessna 172 SP, 8.28 m nose to tail, and grow with a longer
 * aircraft, so a hold or a tank reads on an airliner as a seat does on the 172.
 */
const REFERENCE_LENGTH: Meters = 8.28;
/**
 * A station rated above this carries more than one row of seats, and is drawn as its stretch of
 * cabin: no single row in X-Plane's own aircraft is rated above 600 lb (King Air C90B, RV-10,
 * Lancair Evolution), and cabin stations start at 1,000 lb (Alia 250) and 1,200 lb (Citation X).
 */
const ROW_MAX: Pounds = 600;
/** How much of the measured room a cabin stretch or a hold fills, so its edges clear the skin. */
const ROOM_SHARE = 0.85;
/** A gap between two cabin stretches, as a share of each. */
const STRETCH_GAP = 0.04;

/** A seated person, life size: the body about the station's point, the head at eye height. */
const BODY_RADIUS: Meters = 0.13;
const BODY_LENGTH: Meters = 0.18;
const HEAD_RADIUS: Meters = 0.095;
const HEAD_ABOVE: Meters = 0.37;
const RING_RADIUS: Meters = 0.27;
const RING_WIDTH: Meters = 0.03;
const RING_BELOW: Meters = 0.24;
/** The rest at the 172's size (see `REFERENCE_LENGTH`). A cargo station's crate, about its point. */
const CRATE: [Meters, Meters, Meters] = [0.55, 0.38, 0.4];
/** A fuel tank's gauge, laid along the span at the tank's point. */
const GAUGE_LENGTH: Meters = 1.1;
const GAUGE_RADIUS: Meters = 0.09;
/** The band the centre of gravity must stay on, across the floor. */
const BAND_WIDTH: Meters = 1.6;
/** The pin stands this far above the floor. */
const PIN_HEIGHT: Meters = 1.6;
const PIN_SIZE: Meters = 0.1;
const EMPTY_DOT: Meters = 0.06;

/**
 * Glows at its edges and fills faintly face on, as an x-ray picture does; drawn over the picture
 * already made, so neither lit nor tone mapped.
 */
export function glowMaterial(color: string, fill: number, edge = 1): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      color: { value: new Color(color) },
      fill: { value: fill },
      edge: { value: edge },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = normalize(-viewPosition.xyz);
        gl_Position = projectionMatrix * viewPosition;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      uniform float fill;
      uniform float edge;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.2);
        gl_FragColor = vec4(color * (fill + edge * rim), clamp(fill + edge * rim, 0.0, 1.0));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
}

/** For lines. */
function lineMaterial(color: string, opacity = 1) {
  return new LineBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });
}

/** For flat shapes: rings, the band, a dot. */
function flatMaterial(color: string, opacity = 1) {
  return new MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    side: DoubleSide,
    depthWrite: opacity >= 1,
    toneMapped: false,
  });
}

/** Where the view's labels go, in the model's space. */
export interface BalanceLabelPlaces {
  stations: [Meters, Meters, Meters][];
  tanks: [Meters, Meters, Meters][];
  cg: [Meters, Meters, Meters];
}

/** Whether a station is drawn as a seated person, rather than as its stretch of cabin. */
function isSeat(station: LoadPlace, max: Pounds): boolean {
  return station.kind === 'person' && max <= ROW_MAX;
}

/**
 * The room inside the skin about each station: rays from the station's point to the side, up
 * and down, to the first skin they meet. The skin is met from inside, so both faces count.
 *
 * @param skin the aircraft as drawn, its world matrices up to date
 * @param space what the stations' points are given in (the parked aircraft)
 */
export function measureInsideRoom(
  skin: Object3D,
  space: Object3D,
  balance: AircraftBalance,
  pitch: Degrees,
  reach: Meters
): InsideRoom[] {
  const parts: Mesh[] = [];
  skin.traverse((part) => {
    if (part instanceof Mesh && part.visible) parts.push(part);
  });
  const both = new MeshBasicMaterial({ side: DoubleSide });
  const probe = new Mesh(undefined, both);
  const caster = new Raycaster();
  caster.far = reach;
  const hits: Intersection[] = [];
  const toWall = (from: Vector3, way: Vector3): Meters | null => {
    caster.set(from, way);
    let nearest: Meters | null = null;
    for (const part of parts) {
      probe.geometry = part.geometry;
      probe.matrixWorld.copy(part.matrixWorld);
      hits.length = 0;
      probe.raycast(caster, hits);
      for (const hit of hits)
        if (nearest === null || hit.distance < nearest) nearest = hit.distance;
    }
    return nearest;
  };
  space.updateWorldMatrix(true, false);
  const axis = (x: number, y: number) => new Vector3(x, y, 0).transformDirection(space.matrixWorld);
  const rooms = balance.stations.map((station) => {
    const from = space.localToWorld(new Vector3(...acfPoint(station.at, pitch)));
    const left = toWall(from, axis(-1, 0));
    const right = toWall(from, axis(1, 0));
    const side = left === null ? right : right === null ? left : Math.min(left, right);
    return { side, up: toWall(from, axis(0, 1)), down: toWall(from, axis(0, -1)) };
  });
  both.dispose();
  return rooms;
}

/**
 * The balance view's marks in the model's space: a figure at each seat, the stretch of cabin a
 * larger station stands for, a crate at each cargo station, a gauge at each tank, and the centre
 * of gravity standing on the band between its limits. Positions are the aircraft file's (see
 * `acfPoint`); a cabin stretch and a crate fill the room measured inside the skin.
 */
export function buildBalanceMarks(
  marks: BalanceMarks,
  pitch: Degrees,
  frame: BalanceFrame
): { group: Group; labels: BalanceLabelPlaces; dispose: () => void } {
  const group = new Group();
  const owned: (BufferGeometry | Material)[] = [];
  const keep = <T extends BufferGeometry | Material>(item: T): T => {
    owned.push(item);
    return item;
  };
  const at = (point: AcfPoint) => new Vector3(...acfPoint(point, pitch));
  const z = (aft: Feet) => acfPoint([0, 0, aft], pitch)[2];
  const { balance } = marks;
  const scale = Math.max(1, frame.length / REFERENCE_LENGTH);
  const labels: BalanceLabelPlaces = {
    stations: balance.stations.map(() => [0, 0, 0]),
    tanks: balance.tanks.map(() => [0, 0, 0]),
    cg: [0, 0, 0],
  };
  const shareOf = (i: number) => {
    const { load, max } = marks.stations[i] ?? { load: 0, max: 0 };
    return max > 0 ? Math.min(1, load / max) : 0;
  };
  const maxOf = (i: number) => marks.stations[i]?.max ?? 0;

  /** A wire box with a glowing fill risen to the load's share, centred on `centre`. */
  const filledBox = (
    centre: Vector3,
    [width, height, depth]: [Meters, Meters, Meters],
    color: string,
    share: number
  ) => {
    const box = new LineSegments(
      keep(new EdgesGeometry(keep(new BoxGeometry(width, height, depth)))),
      keep(lineMaterial(color))
    );
    box.position.copy(centre);
    group.add(box);
    if (share > 0) {
      const fill = new Mesh(
        keep(new BoxGeometry(width * 0.94, height * share, depth * 0.94)),
        keep(glowMaterial(color, 0.45, 0.8))
      );
      fill.position.copy(centre).add(new Vector3(0, (height * (share - 1)) / 2, 0));
      group.add(fill);
    }
    return centre
      .clone()
      .add(new Vector3(0, height / 2, 0))
      .toArray();
  };
  /**
   * The room about a station: its width, and how far below and above the station's point its
   * floor and ceiling are, kept clear of the skin. Where no skin was met, the drawn size about
   * the point.
   */
  const roomAt = (i: number, [width, height]: [Meters, Meters]): [Meters, Meters, Meters] => {
    const room = frame.rooms[i];
    const across = room?.side ? 2 * room.side * ROOM_SHARE : width;
    const down = room?.down ?? room?.up ?? height / 2;
    const up = room?.up ?? room?.down ?? height / 2;
    const margin = ((down + up) * (1 - ROOM_SHARE)) / 2;
    return [across, down - margin, up - margin];
  };

  // The holds first: the cabin above them stands on their tops.
  const holdTops: Meters[] = [];
  /** A hold's box: across and floor to ceiling as measured, as long as a crate at this size. */
  const holdBox = (i: number): { centre: Vector3; size: [Meters, Meters, Meters] } => {
    const station = balance.stations[i];
    const point = station ? at(station.at) : new Vector3();
    const [width, down, up] = roomAt(i, [CRATE[0] * scale, CRATE[1] * scale]);
    return {
      centre: point.clone().add(new Vector3(0, (up - down) / 2, 0)),
      size: [Math.min(width, CRATE[0] * scale), down + up, CRATE[2] * scale],
    };
  };
  balance.stations.forEach((station, i) => {
    if (station.kind !== 'cargo') return;
    const { centre, size } = holdBox(i);
    holdTops.push(centre.y + size[1] / 2);
    labels.stations[i] = filledBox(centre, size, BALANCE_COLORS.cargo, shareOf(i));
  });
  // People carried below the cabin floor, as in a lower-deck crew rest, ride in a hold of their own.
  const holdTop = holdTops.length > 0 ? Math.max(...holdTops) : -Infinity;
  const below = (i: number) => {
    const station = balance.stations[i];
    return station !== undefined && at(station.at).y < holdTop;
  };
  balance.stations.forEach((station, i) => {
    if (station.kind !== 'person' || isSeat(station, maxOf(i)) || !below(i)) return;
    const { centre, size } = holdBox(i);
    labels.stations[i] = filledBox(centre, size, BALANCE_COLORS.person, shareOf(i));
  });

  // The cabin's stretches, nose to tail: each reaches halfway to the next.
  const stretches = balance.stations
    .map((station, i) => ({ i, z: at(station.at).z, seat: isSeat(station, maxOf(i)) }))
    .filter(({ i, seat }) => !seat && balance.stations[i]?.kind === 'person' && !below(i))
    .sort((a, b) => a.z - b.z);
  const stretchLength = (k: number): Meters => {
    const here = stretches[k]?.z ?? 0;
    const before = stretches[k - 1]?.z;
    const after = stretches[k + 1]?.z;
    const ahead = before === undefined ? null : (here - before) / 2;
    const behind = after === undefined ? null : (after - here) / 2;
    const reach = ahead ?? behind ?? (CRATE[2] * scale) / 2;
    return ((ahead ?? reach) + (behind ?? reach)) * (1 - STRETCH_GAP);
  };
  stretches.forEach(({ i }, k) => {
    const station = balance.stations[i];
    if (!station) return;
    const centre = at(station.at);
    const [width, down, up] = roomAt(i, [CRATE[0] * scale, CRATE[1] * scale]);
    // The cabin floor is over the holds: a stretch reaching down into one stops at its top.
    const under = holdTops.filter((top) => top < centre.y);
    const bottom = Math.max(centre.y - down, ...under);
    const top = centre.y + up;
    labels.stations[i] = filledBox(
      new Vector3(centre.x, (bottom + top) / 2, centre.z),
      [width, top - bottom, stretchLength(k)],
      BALANCE_COLORS.person,
      shareOf(i)
    );
  });

  balance.stations.forEach((station, i) => {
    const share = shareOf(i);
    const centre = at(station.at);
    if (!isSeat(station, maxOf(i))) return;
    const body = keep(
      glowMaterial(BALANCE_COLORS.person, share > 0 ? 0.55 : 0.03, share > 0 ? 1 : 0.5)
    );
    const torso = new Mesh(keep(new CapsuleGeometry(BODY_RADIUS, BODY_LENGTH, 6, 16)), body);
    torso.position.copy(centre);
    const head = new Mesh(keep(new SphereGeometry(HEAD_RADIUS, 20, 14)), body);
    head.position.copy(centre).add(new Vector3(0, HEAD_ABOVE, 0));
    const below = centre.clone().add(new Vector3(0, -RING_BELOW, 0));
    const track = new Mesh(
      keep(new RingGeometry(RING_RADIUS - RING_WIDTH, RING_RADIUS, 48)),
      keep(flatMaterial(BALANCE_COLORS.person, 0.25))
    );
    track.rotation.x = -Math.PI / 2;
    track.position.copy(below);
    group.add(torso, head, track);
    if (share > 0) {
      // Filled clockwise from the nose, as a dial reads.
      const gauge = new Mesh(
        keep(
          new RingGeometry(
            RING_RADIUS - RING_WIDTH,
            RING_RADIUS,
            48,
            1,
            Math.PI / 2,
            -2 * Math.PI * share
          )
        ),
        keep(flatMaterial(BALANCE_COLORS.person))
      );
      gauge.rotation.x = -Math.PI / 2;
      gauge.position.copy(below).add(new Vector3(0, 0.002, 0));
      group.add(gauge);
    }
    labels.stations[i] = centre
      .clone()
      .add(new Vector3(0, HEAD_ABOVE + HEAD_RADIUS, 0))
      .toArray();
  });

  const gaugeLength = GAUGE_LENGTH * scale;
  const gaugeRadius = GAUGE_RADIUS * scale;
  balance.tanks.forEach((tank, i) => {
    const level = marks.tanks[i];
    if (level === null || level === undefined) return;
    const fill = Math.min(1, Math.max(0, level));
    const centre = at(tank);
    // Fuel fills a gauge from its inboard end, the side that feeds the engine.
    const outward = tank[0] === 0 ? 1 : Math.sign(tank[0]);
    const shell = new LineSegments(
      keep(
        new EdgesGeometry(keep(new CylinderGeometry(gaugeRadius, gaugeRadius, gaugeLength, 20, 1)))
      ),
      keep(lineMaterial(BALANCE_COLORS.fuel, 0.7))
    );
    shell.rotation.z = Math.PI / 2;
    shell.position.copy(centre);
    group.add(shell);
    if (fill > 0) {
      const liquid = new Mesh(
        keep(new CylinderGeometry(gaugeRadius * 0.9, gaugeRadius * 0.9, gaugeLength * fill, 20)),
        keep(glowMaterial(BALANCE_COLORS.fuel, 0.5, 0.8))
      );
      liquid.rotation.z = Math.PI / 2;
      liquid.position
        .copy(centre)
        .add(new Vector3((-outward * gaugeLength * (1 - fill)) / 2, 0, 0));
      group.add(liquid);
    }
    labels.tanks[i] = centre
      .clone()
      .add(new Vector3((outward * gaugeLength) / 2, 0, 0))
      .toArray();
  });

  // The band from the forward to the aft limit, the empty aircraft's point on it, and the pin.
  const color = marks.withinLimits ? BALANCE_COLORS.person : BALANCE_COLORS.outside;
  const floor = frame.floorY + 0.01;
  const forward = z(balance.cgForward);
  const aft = z(balance.cgAft);
  const bandWidth = BAND_WIDTH * scale;
  const band = new Mesh(
    keep(new PlaneGeometry(bandWidth, Math.abs(aft - forward))),
    keep(flatMaterial(color, 0.3))
  );
  band.rotation.x = -Math.PI / 2;
  band.position.set(0, floor, (forward + aft) / 2);
  group.add(band);
  for (const limit of [forward, aft]) {
    group.add(
      new Line(
        keep(
          new BufferGeometry().setFromPoints([
            new Vector3(-bandWidth / 2, floor, limit),
            new Vector3(bandWidth / 2, floor, limit),
          ])
        ),
        keep(lineMaterial(color))
      )
    );
  }
  const empty = new Mesh(
    keep(new CircleGeometry(EMPTY_DOT * scale, 24)),
    keep(flatMaterial(BALANCE_COLORS.cg, 0.5))
  );
  empty.rotation.x = -Math.PI / 2;
  empty.position.set(0, floor + 0.002, z(balance.emptyCg[2]));
  group.add(empty);
  const cgZ = z(marks.cg);
  const top = floor + PIN_HEIGHT * scale;
  group.add(
    new Line(
      keep(
        new BufferGeometry().setFromPoints([new Vector3(0, floor, cgZ), new Vector3(0, top, cgZ)])
      ),
      keep(lineMaterial(BALANCE_COLORS.cg, 0.8))
    )
  );
  const pinColor = marks.withinLimits ? BALANCE_COLORS.cg : BALANCE_COLORS.outside;
  const pinSize = PIN_SIZE * scale;
  const pin = new Mesh(
    keep(new OctahedronGeometry(pinSize)),
    keep(glowMaterial(pinColor, 0.85, 0.4))
  );
  pin.position.set(0, top, cgZ);
  const foot = new Mesh(
    keep(new RingGeometry(pinSize, pinSize * 1.4, 40)),
    keep(flatMaterial(pinColor))
  );
  foot.rotation.x = -Math.PI / 2;
  foot.position.set(0, floor + 0.004, cgZ);
  group.add(pin, foot);
  labels.cg = [0, top, cgZ];

  return { group, labels, dispose: () => owned.forEach((item) => item.dispose()) };
}

import type { Degrees, Meters, Millimeters, Seconds } from '@/types/units';
import type { Move, PartMove, ShotPlan, TourPoint } from './cinematicTour';

/**
 * One shot of an aircraft's own film. The subject is in the aircraft's model space, as its `.obj`
 * files place it (x out along the right wing, y up, z back from the nose, pitched as it rests),
 * measured on the model. `id` names the shot for the narration line spoken over it.
 */
export interface ScriptShot extends Omit<ShotPlan, 'subject'> {
  id: string;
  subject: { at: [Meters, Meters, Meters]; width: Meters; height: Meters };
}

/** A film written for one aircraft: its shots in order, before the closing orbit. */
export interface TourScript {
  /** The ends of the `.acf` paths the script is written for, from the aircraft's own folder. */
  acf: string[];
  shots: ScriptShot[];
  /**
   * The folder of its narration under `public/tour-voice`, one clip a shot named by the shot's
   * id, and `finale` for the closing orbit. Left out for a film not yet voiced.
   */
  voice?: string;
}

/** The silence after a line before the cut, so a shot never ends on a word. */
export const VOICE_AIR_S: Seconds = 0.8;

/** Where a film's line for this shot is, as the window asks for it. */
export function voiceUrl(voice: string, id: string): string {
  return `./tour-voice/${voice}/${id}.ogg`;
}

/** `HTMLMediaElement.HAVE_METADATA`: the window knows how long the file runs. */
const HAVE_METADATA = 1;

/**
 * Whether a line can be played: its file was read and the window knows how long it runs. Asked
 * when the wait runs out too: the window is busy building the aircraft while the lines load, so
 * the wait can end before a line that has long arrived is told it may play.
 */
export function linePlayable(
  line: Pick<HTMLMediaElement, 'readyState' | 'duration' | 'error'>
): boolean {
  return line.error === null && line.readyState >= HAVE_METADATA && Number.isFinite(line.duration);
}

/** How long a shot or the closing orbit lasts with its line spoken over it. */
export function spokenLength(planned: Seconds, line: Seconds | undefined): Seconds {
  return line === undefined ? planned : Math.max(planned, line + VOICE_AIR_S);
}

type Point = [Meters, Meters, Meters];
type Size = [Meters, Meters];

const push = (share: number): Move => ({ kind: 'push', share });
const arc = (turn: Degrees): Move => ({ kind: 'arc', turn });
const rise = (share: number): Move => ({ kind: 'rise', share });
const truck = (share: number): Move => ({ kind: 'truck', share, aimFollows: true });

interface Framing {
  focal: Millimeters;
  azimuth: Degrees;
  elevation: Degrees;
  move: Move;
  durationS: Seconds;
  fill?: number;
  third?: -1 | 0 | 1;
  parts?: PartMove[];
}

function shot(id: string, at: Point, [width, height]: Size, framing: Framing): ScriptShot {
  return {
    id,
    subject: { at, width, height },
    fill: 0.6,
    third: 0,
    ...framing,
  };
}

const out = (...controls: PartMove['control'][]): PartMove[] =>
  controls.map((control) => ({ control, from: 0, to: 1 }));

// The shots every film is made of, framed the same way on every aircraft.

/** The opening: low off the left of the nose, pushing in, the nose on the left third. */
const nose = (at: Point, size: Size): ScriptShot =>
  shot('nose', at, size, {
    focal: 32,
    azimuth: -35,
    elevation: 0,
    fill: 0.55,
    third: -1,
    move: push(0.14),
    durationS: 7,
  });

/** The windscreen on a long lens, turning a little across it. */
const windscreen = (at: Point, size: Size): ScriptShot =>
  shot('windscreen', at, size, {
    focal: 85,
    azimuth: 20,
    elevation: 8,
    move: arc(-8),
    durationS: 6,
  });

/** An engine, a propeller or an intake from nearly ahead, pushing in. */
const headOn = (id: string, at: Point, size: Size): ScriptShot =>
  shot(id, at, size, {
    focal: 40,
    azimuth: 25,
    elevation: 3,
    fill: 0.55,
    third: -1,
    move: push(0.18),
    durationS: 6,
  });

/** A wheel from low on the right and a little behind, pushing in. */
const gear = (id: string, at: Point, size: Size): ScriptShot =>
  shot(id, at, size, {
    focal: 28,
    azimuth: 100,
    elevation: 3,
    fill: 0.45,
    third: 1,
    move: push(0.15),
    durationS: 6,
  });

/** The right wing from behind and above, as its parts run out. */
const wing = (at: Point, size: Size, parts: PartMove[]): ScriptShot =>
  shot('wing', at, size, {
    focal: 35,
    azimuth: 140,
    elevation: 25,
    fill: 0.75,
    move: arc(-10),
    durationS: 8,
    parts,
  });

/** The fuselage's side, the camera tracking along it. */
const side = (at: Point, size: Size, from: 'left' | 'right', parts?: PartMove[]): ScriptShot =>
  shot(parts?.some((part) => part.control === 'doors') ? 'door' : 'side', at, size, {
    focal: 40,
    azimuth: from === 'left' ? -95 : 95,
    elevation: 4,
    fill: 0.85,
    move: truck(from === 'left' ? 0.25 : -0.25),
    durationS: 7,
    parts,
  });

/** The tail from behind on the right, the camera rising. */
const tail = (at: Point, size: Size): ScriptShot =>
  shot('tail', at, size, {
    focal: 50,
    azimuth: 150,
    elevation: 4,
    fill: 0.6,
    third: -1,
    move: rise(0.3),
    durationS: 7,
  });

/** A part close up from wherever it shows best, turning round it. */
const detail = (id: string, at: Point, size: Size, framing: Partial<Framing>): ScriptShot =>
  shot(id, at, size, {
    focal: 50,
    azimuth: 40,
    elevation: 12,
    move: arc(12),
    durationS: 6,
    ...framing,
  });

/** The 172's film; the low shot is its main gear, or the seaplane's floats. */
const c172Shots = (low: ScriptShot): ScriptShot[] => [
  nose([0, 0.1, 0], [3, 1.8]),
  windscreen([0, 0.5, 0.5], [1.4, 0.7]),
  headOn('propeller', [0, 0, -1.35], [2, 1.9]),
  low,
  wing([2.5, 0.75, 1.6], [3, 0.6], out('flaps')),
  side([0, 0.1, 1], [4, 1.8], 'left', out('doors')),
  tail([0, 0.5, 5.8], [2.6, 1.6]),
];

/** The R22's film; the low shot is its skids, or the Mariner's floats. */
const r22Shots = (low: ScriptShot): ScriptShot[] => [
  nose([0, 0.1, -1], [1.8, 1.6]),
  windscreen([0, 0.4, -0.6], [1.2, 0.8]),
  detail('rotor', [0, 1.5, 0], [1, 0.6], { azimuth: 50, elevation: 10 }),
  detail('engine', [0.3, -0.1, 1], [1.4, 1], {
    focal: 40,
    azimuth: 100,
    elevation: 5,
    move: push(0.15),
  }),
  low,
  detail('tail-rotor', [0.3, 0.6, 4.5], [1.4, 1.2], { azimuth: -100, elevation: 5 }),
  side([0, 0.2, 1.3], [6.6, 2.4], 'right'),
];

/**
 * Laminar's own fleet, each measured on its model. Model spaces differ: the A330's nose is at z 0
 * and its wheels on y −4.9, the 172's spinner at z −1.4 and its wheels on y −1.3.
 */
const SCRIPTS: TourScript[] = [
  {
    acf: [
      'Laminar Research/Airbus A330-300/A330.acf',
      'Laminar Research/Airbus A330-300/A330_AI.acf',
    ],
    voice: 'a330',
    shots: [
      nose([0, 0, 8], [18, 7]),
      windscreen([0, 1.3, 3], [4.5, 2.2]),
      shot('nose-gear', [0, -3.3, 6.5], [3, 3.2], {
        focal: 32,
        azimuth: 50,
        elevation: 2,
        fill: 0.45,
        third: 1,
        move: push(0.15),
        durationS: 5,
      }),
      headOn('intake', [9.3, -2, 22.3], [4.2, 3.6]),
      detail('reversers', [9.3, -2, 25.5], [7.5, 4], {
        azimuth: 75,
        elevation: 4,
        fill: 0.7,
        move: arc(10),
        durationS: 7,
        parts: out('reversers'),
      }),
      shot('bogie', [5.5, -3.5, 31], [4, 3], {
        focal: 28,
        azimuth: 110,
        elevation: 3,
        fill: 0.45,
        third: 1,
        move: push(0.15),
        durationS: 6,
      }),
      wing([16, -0.3, 34], [14, 4], out('slats', 'flaps')),
      detail('winglet', [28.5, 2.5, 39.5], [3, 4], {
        focal: 85,
        azimuth: 60,
        elevation: 5,
        fill: 0.35,
        third: -1,
        durationS: 5,
      }),
      side([0, 0.5, 15], [16, 6], 'right', out('doors')),
      tail([0, 8, 59], [9, 7]),
    ],
  },
  {
    acf: ['Laminar Research/Boeing 737-800/b738.acf'],
    voice: 'b738',
    shots: [
      nose([0, 0, 6], [12, 5]),
      windscreen([0, 1, 2.2], [3.6, 1.8]),
      headOn('intake', [5, -1.4, 13.8], [2.4, 2.2]),
      detail('reversers', [5, -1.4, 16], [4.5, 2.6], {
        azimuth: 75,
        elevation: 4,
        fill: 0.7,
        move: arc(10),
        durationS: 7,
        parts: out('reversers'),
      }),
      gear('main-gear', [2.9, -2.4, 19.5], [2.8, 2.2]),
      wing([9, -0.2, 21], [10, 3], out('slats', 'flaps', 'speedbrakes')),
      detail('winglet', [16.5, 2, 24.3], [2.2, 3], {
        focal: 85,
        azimuth: 60,
        elevation: 5,
        fill: 0.35,
        third: -1,
        durationS: 5,
      }),
      side([0, 0.3, 9], [12, 5], 'left', out('doors')),
      tail([0, 5.5, 35.5], [6, 5]),
    ],
  },
  {
    acf: ['Laminar Research/McDonnell Douglas MD-82/MD80.acf'],
    voice: 'md82',
    shots: [
      nose([0, 0, 6], [12, 5]),
      windscreen([0, 1.1, 2.6], [3.6, 1.8]),
      side([0, 0.3, 14], [18, 5], 'right'),
      gear('main-gear', [2.8, -2, 24.7], [2.8, 2.2]),
      wing([8, -0.5, 25.5], [9, 3], out('slats', 'flaps', 'speedbrakes')),
      detail('intake', [2.8, 0.6, 31.5], [2.4, 2], {
        focal: 40,
        azimuth: 30,
        elevation: 8,
        third: -1,
        move: push(0.18),
      }),
      detail('reversers', [2.8, 0.6, 34.5], [5, 2.2], {
        azimuth: 95,
        elevation: 6,
        fill: 0.7,
        move: arc(-10),
        durationS: 7,
        parts: out('reversers'),
      }),
      tail([0, 4.2, 41], [7, 4.5]),
    ],
  },
  {
    acf: ['Laminar Research/Cessna Citation X/Cessna_CitationX.acf'],
    voice: 'citx',
    shots: [
      nose([0, 0.5, 3.5], [8, 3.5]),
      windscreen([0, 1.3, 2.5], [2.2, 1.2]),
      detail('intake', [1.75, 1.7, 11.6], [1.4, 1.3], {
        focal: 40,
        azimuth: 35,
        elevation: 8,
        third: -1,
        move: push(0.18),
      }),
      detail('reversers', [1.9, 1.7, 13.5], [3.5, 1.6], {
        azimuth: 95,
        elevation: 8,
        fill: 0.7,
        move: arc(10),
        durationS: 7,
        parts: out('reversers'),
      }),
      wing([5, 0.2, 12.5], [8, 2], out('slats', 'flaps', 'speedbrakes')),
      gear('main-gear', [1.4, -0.8, 10.8], [1.6, 1.2]),
      side([0, 0.6, 9], [12, 3.5], 'left'),
      tail([0, 3.4, 19], [4.5, 3]),
    ],
  },
  {
    acf: ['Laminar Research/Cirrus Vision SF50/CirrusSF50.acf'],
    voice: 'sf50',
    shots: [
      nose([0, 0.1, 2.5], [5, 2.5]),
      windscreen([0, 0.7, 1.8], [1.6, 0.9]),
      detail('engine', [0, 1.3, 5.8], [1.4, 1], {
        focal: 40,
        azimuth: 25,
        elevation: 15,
        third: -1,
        move: push(0.18),
      }),
      wing([3, -0.2, 4], [5, 1.2], out('flaps')),
      gear('main-gear', [1.75, -0.9, 3.9], [1.2, 1]),
      side([0, 0.2, 4.5], [9, 2.5], 'left'),
      tail([0, 1.2, 8.3], [3.5, 1.6]),
    ],
  },
  {
    acf: ['Laminar Research/Beechcraft Baron 58/Baron_58.acf'],
    voice: 'baron',
    shots: [
      nose([0, 0.2, 2], [5, 2.5]),
      windscreen([0, 0.6, 2.6], [1.6, 0.9]),
      headOn('propeller', [1.75, -0.1, 1.5], [2.4, 2.2]),
      gear('main-gear', [1.3, -1.1, 3.4], [1.4, 1.2]),
      wing([3.4, -0.3, 4], [4, 1], out('flaps')),
      side([0, 0.2, 4], [6, 2.5], 'right', out('doors')),
      tail([0, 1, 8], [2.5, 2]),
    ],
  },
  {
    acf: ['Laminar Research/Beechcraft King Air C90B/C90B.acf'],
    voice: 'kingair',
    shots: [
      nose([0, 0.5, 2], [5, 2.8]),
      windscreen([0, 1, 2.6], [1.8, 1]),
      headOn('propeller', [2, 0.1, 0.9], [2.6, 2.4]),
      gear('main-gear', [2, -1, 4.2], [1.4, 1.2]),
      wing([4.5, 0.2, 4.4], [5, 1.2], out('flaps')),
      side([0, 0.5, 5], [7, 3], 'left', out('doors')),
      tail([0, 1.6, 9.4], [3.5, 2.4]),
    ],
  },
  {
    acf: ['Laminar Research/Grumman F-14 Tomcat/F-14D.acf'],
    voice: 'f14',
    shots: [
      nose([0, -0.2, 3], [7, 3]),
      windscreen([0, 1.1, 4.3], [2.4, 1]),
      headOn('intake', [1.8, -0.5, 8.5], [1.8, 1.8]),
      gear('main-gear', [2.6, -1.4, 11.8], [1.5, 1.4]),
      wing([5.5, 0.1, 12], [8, 1.5], out('slats', 'flaps')),
      detail('speedbrake', [0, 1, 17.5], [5, 2.5], {
        focal: 45,
        azimuth: 160,
        elevation: 15,
        move: rise(0.2),
        durationS: 7,
        parts: out('speedbrakes'),
      }),
      side([0, 0, 9], [18, 3.5], 'left'),
    ],
  },
  {
    acf: ['Laminar Research/McDonnell Douglas F-4 Phantom II/F-4.acf'],
    voice: 'f4',
    shots: [
      nose([0, 0, 3], [7, 3]),
      detail('canopy', [0, 0.9, 5.2], [3, 1], { focal: 60, azimuth: 20, elevation: 8 }),
      headOn('intake', [1.1, 0.1, 5.6], [1.2, 1.3]),
      gear('main-gear', [2.75, -1.6, 10.4], [1.3, 1.4]),
      detail('wing', [4, -0.5, 11], [6, 1.5], {
        focal: 35,
        azimuth: 15,
        elevation: 3,
        fill: 0.7,
        durationS: 8,
        parts: out('flaps', 'speedbrakes'),
      }),
      tail([0, 1, 16], [4, 3]),
      side([0, 0, 9], [18, 3], 'left'),
    ],
  },
  {
    acf: ['Laminar Research/Sikorsky S-76/S-76C.acf'],
    voice: 's76',
    shots: [
      nose([0, 0.3, 1.5], [4, 2.4]),
      windscreen([0, 0.9, 1.6], [2.4, 1.2]),
      detail('rotor', [0, 2.2, 4.6], [2, 1.2], { azimuth: 40, elevation: 15 }),
      gear('main-gear', [1.3, -0.7, 5.9], [1.2, 1]),
      side([0, 0.6, 5.5], [15, 3.5], 'right'),
      detail('tail-rotor', [-0.5, 2, 13.3], [2.5, 2.5], { azimuth: -110, elevation: 5 }),
    ],
  },
  {
    acf: ['Laminar Research/Robinson R22 Beta II/Robinson R22 Beta II.acf'],
    voice: 'r22',
    shots: r22Shots(
      detail('skids', [0.8, -0.9, 0], [2.5, 0.5], {
        focal: 28,
        azimuth: 60,
        elevation: 3,
        move: push(0.15),
      })
    ),
  },
  {
    acf: ['Laminar Research/Robinson R22 Beta II/Robinson R22 Beta II_mariner.acf'],
    voice: 'r22',
    shots: r22Shots(
      detail('floats', [0.8, -0.9, 0], [2.8, 0.7], {
        focal: 28,
        azimuth: 60,
        elevation: 3,
        move: push(0.15),
      })
    ),
  },
  {
    acf: ['Laminar Research/Schleicher ASK 21/ASK21.acf'],
    voice: 'ask21',
    shots: [
      nose([0, 0, 1], [3, 1.4]),
      windscreen([0, 0.3, 1.5], [1.8, 0.7]),
      detail('airbrakes', [3.5, 0.3, 3.2], [2, 0.8], {
        azimuth: 120,
        elevation: 20,
        move: arc(-8),
        durationS: 7,
        parts: out('speedbrakes'),
      }),
      detail('wingspan', [5.5, 0.1, 3], [6, 0.8], {
        focal: 35,
        azimuth: 10,
        elevation: 8,
        fill: 0.8,
        durationS: 7,
      }),
      detail('wheel', [0, -0.6, 2.9], [0.8, 0.6], {
        focal: 40,
        azimuth: 90,
        elevation: 3,
        move: push(0.15),
        durationS: 5,
      }),
      side([0, 0, 3.8], [8.4, 1.8], 'right'),
      tail([0, 0.2, 7.5], [2.2, 1.4]),
    ],
  },
  {
    acf: ['Laminar Research/Aero-Works Aerolite 103/Aerolite_103.acf'],
    voice: 'aerolite',
    shots: [
      nose([0, -0.4, -1.2], [1.6, 1.2]),
      detail('seat', [0, 0, -0.4], [1.2, 1], {
        focal: 60,
        azimuth: 40,
        elevation: 8,
        move: arc(-10),
      }),
      detail('engine', [0, 0.3, 0.4], [1.6, 1.4], {
        focal: 40,
        azimuth: 150,
        elevation: 5,
        move: push(0.15),
      }),
      wing([2.5, 0.6, -0.3], [4, 0.8], out('flaps')),
      side([0, 0, 0.5], [5, 2], 'right'),
      tail([0, 0.4, 2.7], [2, 1.2]),
    ],
  },
  {
    acf: ['Laminar Research/BETA Technologies Alia-250/ALIA-250.acf'],
    voice: 'alia',
    shots: [
      nose([0, 0, -3.5], [3.5, 2.2]),
      windscreen([0, 0.6, -2.2], [1.8, 0.9]),
      detail('lift-rotor', [2.6, 1.5, -3.6], [2.5, 0.8], { focal: 45, azimuth: 40, elevation: 15 }),
      detail('wing', [4.5, 1.2, 0.5], [7, 1.2], {
        focal: 35,
        azimuth: 140,
        elevation: 25,
        fill: 0.75,
        move: arc(-10),
        durationS: 7,
      }),
      detail('pusher', [0, 0.7, 7.3], [1.8, 1.8], {
        focal: 40,
        azimuth: 170,
        elevation: 4,
        move: push(0.15),
      }),
      side([0, 0.5, 0.5], [12, 2.5], 'right'),
    ],
  },
  {
    acf: [
      'Laminar Research/Cessna 172 SP/Cessna_172SP.acf',
      'Laminar Research/Cessna 172 SP/Cessna_172SP_G1000.acf',
    ],
    voice: 'c172',
    shots: c172Shots(gear('main-gear', [1.2, -0.9, 1], [1.2, 0.8])),
  },
  {
    acf: ['Laminar Research/Cessna 172 SP/Cessna_172SP_seaplane.acf'],
    voice: 'c172',
    shots: c172Shots(
      detail('floats', [1.35, -1.5, 1.9], [4, 1.2], {
        focal: 28,
        azimuth: 50,
        elevation: 4,
        fill: 0.7,
        move: push(0.12),
        durationS: 7,
      })
    ),
  },
  {
    acf: ['Laminar Research/Cirrus SR22/Cirrus SR22.acf'],
    voice: 'sr22',
    shots: [
      nose([0, 0, -1.2], [3, 1.6]),
      windscreen([0, 0.7, -0.6], [1.4, 0.7]),
      headOn('propeller', [0, 0, -2.4], [2, 2]),
      gear('main-gear', [1.25, -0.8, 0.5], [1, 0.8]),
      wing([2.5, -0.1, 1.2], [3, 0.6], out('flaps')),
      detail('parachute', [0, 0.9, 1.5], [1.6, 0.8], {
        azimuth: 120,
        elevation: 25,
        move: arc(-8),
      }),
      side([0, 0.2, 0], [4, 1.6], 'left', out('doors')),
      tail([0, 0.6, 4.8], [2.4, 1.6]),
    ],
  },
  {
    acf: ["Laminar Research/Van's Aircraft RV-10/RV-10.acf"],
    voice: 'rv10',
    shots: [
      nose([0, 0, -1.2], [3, 1.6]),
      windscreen([0, 0.6, -0.4], [1.4, 0.7]),
      headOn('propeller', [0, 0.1, -2.3], [2, 1.9]),
      detail('doors', [0.4, 0.5, 0.4], [2.4, 1.4], {
        focal: 40,
        azimuth: 75,
        elevation: 8,
        move: arc(-10),
        durationS: 7,
        parts: out('doors'),
      }),
      gear('main-gear', [1.25, -0.9, 0], [1, 0.8]),
      wing([2.5, -0.3, 0.5], [3, 0.6], out('flaps')),
      tail([0, 0.5, 4.3], [2.4, 1.4]),
    ],
  },
  {
    acf: ['Laminar Research/Lancair Evolution/N844X.acf'],
    voice: 'lancair',
    shots: [
      nose([0, 0.2, 1.5], [4, 2]),
      windscreen([0, 0.8, 2.8], [1.5, 0.8]),
      headOn('propeller', [0, 0.1, 0], [2.2, 2.1]),
      gear('main-gear', [1.75, -0.9, 3.3], [1, 0.9]),
      wing([2.8, -0.2, 4.2], [3.5, 0.7], out('flaps')),
      side([0, 0.4, 3.5], [5, 1.8], 'left', out('doors')),
      tail([0, 0.8, 8.2], [2.8, 1.8]),
    ],
  },
  {
    acf: ['Laminar Research/Piper PA-18 Super Cub/PA-18-150.acf'],
    voice: 'pa18',
    shots: [
      nose([0, 0, -0.5], [2.6, 1.8]),
      detail('door', [0.3, 0.2, 0.3], [1.2, 1], {
        focal: 60,
        azimuth: 80,
        elevation: 8,
        move: arc(-8),
        durationS: 7,
        parts: out('doors'),
      }),
      headOn('propeller', [0, -0.1, -1.45], [2, 1.9]),
      gear('main-gear', [0.9, -0.9, -0.6], [1.6, 0.8]),
      wing([2.5, 0.7, 0.6], [3, 0.6], out('flaps')),
      side([0, 0, 1.7], [6.8, 2], 'right'),
      tail([0, -0.3, 4.8], [1.8, 1.4]),
    ],
  },
  {
    acf: ['Laminar Research/Stinson L-5 Sentinel/L5_Sentinel.acf'],
    voice: 'l5',
    shots: [
      nose([0, -0.1, 0.8], [2.6, 1.8]),
      detail('door', [0.4, 0.2, 2], [1.4, 1], {
        focal: 60,
        azimuth: 80,
        elevation: 8,
        move: arc(-8),
        durationS: 7,
        parts: out('doors'),
      }),
      headOn('propeller', [0, -0.1, -0.15], [2.2, 2.1]),
      gear('main-gear', [1.25, -1.3, 1.4], [1, 1]),
      wing([2.5, 0.3, 2.6], [3, 0.6], out('flaps')),
      side([0, -0.3, 3], [7, 2], 'left'),
      tail([0, -0.4, 6.2], [2, 1.6]),
    ],
  },
];

/** The film written for the aircraft at this `.acf` path, or null for the general one. */
export function tourScriptFor(acfPath: string): TourScript | null {
  const path = `/${acfPath.replaceAll('\\', '/').toLowerCase()}`;
  return (
    SCRIPTS.find(({ acf }) => acf.some((end) => path.endsWith(`/${end.toLowerCase()}`))) ?? null
  );
}

/**
 * A script's shots placed in the hall: `offset` takes the model's space to where it is parked.
 * A shot whose line is in `spoken` (its length, by shot id) lasts as long as the line needs.
 */
export function scriptPlans(
  script: TourScript,
  offset: TourPoint,
  spoken: Partial<Record<string, Seconds>> = {}
): ShotPlan[] {
  return script.shots.map(({ subject, ...plan }) => ({
    ...plan,
    durationS: spokenLength(plan.durationS, spoken[plan.id]),
    subject: {
      ...subject,
      at: [subject.at[0] + offset[0], subject.at[1] + offset[1], subject.at[2] + offset[2]],
    },
  }));
}

/** Every film, for checking them all. */
export const TOUR_SCRIPTS: readonly TourScript[] = SCRIPTS;

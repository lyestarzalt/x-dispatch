import { useEffect, useState } from 'react';
import type {
  EntryMark,
  EntryStep,
} from '@/components/dialogs/LaunchDialog/components/aircraft3d/entryTiming';
import {
  type FrameBench,
  type FrameSample,
  type PreviewProbe,
  type PreviewReading,
  spread,
} from '@/components/dialogs/LaunchDialog/components/aircraft3d/frameTiming';
import { ev100 } from '@/components/dialogs/LaunchDialog/components/aircraft3d/metering';
import { type PreviewSwitches, usePreviewDebugStore } from '@/stores/previewDebugStore';
import { Row, SectionLabel, ToggleRow } from '../shared';
import { ScenePlanMap } from './ScenePlanMap';

/** How often the panel asks the preview for its figures. */
const READ_EVERY_MS = 500;
/** One frame at 60 per second: the line on the graph and the budget the figures are held to. */
const FRAME_BUDGET_MS = 1000 / 60;
const BENCH_FRAMES = 120;

const PARTS: { key: keyof PreviewSwitches; label: string; tip: string }[] = [
  { key: 'occlusion', label: 'Ambient occlusion', tip: 'N8AO soft shading, drawn at rest' },
  { key: 'glare', label: 'Lens glare', tip: 'Bloom over every mip level' },
  { key: 'floorMirror', label: 'Floor mirror', tip: 'Planar reflection on the hangar floor' },
];

const ENTRY_STEPS: Record<EntryStep, string> = {
  aircraftFiles: 'Aircraft files arrived',
  hangarFiles: 'Hangar files arrived',
  apronFiles: 'Apron files arrived',
  aircraftBuilt: 'Aircraft built',
  hangarBuilt: 'Hangar built',
  apronBuilt: 'Apron built',
  firstFrame: 'First frame',
  hallLit: 'Hall lit',
  lightSettled: 'Light settled',
  slowFrame: 'Slow frame',
};
const ENTRY_TIPS: Record<EntryStep, string> = {
  aircraftFiles: 'Read in the main process, then copied into the window',
  hangarFiles: 'Kept after the first visit, so later ones show it at once',
  apronFiles: 'Asked for only once the hangar has arrived',
  aircraftBuilt: 'Textures decoded and meshes made',
  hangarBuilt: 'Textures decoded and meshes made',
  apronBuilt: 'Textures decoded and meshes made',
  firstFrame: 'The first frame drawn at all',
  hallLit: 'Probes, reflections, light meter and lamp shadows, in one frame',
  lightSettled: 'The hall light stopped changing',
  slowFrame: 'A frame that held the window up: shaders compiling, textures uploading',
};

function entryDetail(mark: EntryMark): string {
  if (mark.readMs !== undefined) return `read ${ms(mark.readMs)}`;
  return mark.tookMs === undefined ? '' : `took ${ms(mark.tookMs)}`;
}

function ms(value: number): string {
  return `${value.toFixed(1)} ms`;
}

function count(value: number): string {
  if (value >= 1e6) return `${(value / 1e6).toFixed(2)} M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)} k`;
  return String(value);
}

function budget(value: number): 'ok' | 'off' | 'error' {
  return value <= FRAME_BUDGET_MS ? 'ok' : value <= 2 * FRAME_BUDGET_MS ? 'off' : 'error';
}

/** The last frames as bars, main thread behind and graphics card in front, with the 60 fps line. */
function FrameGraph({ frames }: { frames: readonly FrameSample[] }) {
  const heightMs = Math.max(
    2 * FRAME_BUDGET_MS,
    ...frames.map((frame) => Math.max(frame.cpuMs, frame.gpuMs ?? 0))
  );
  const y = (value: number) => 40 - (40 * value) / heightMs;
  return (
    <svg viewBox="0 0 120 40" preserveAspectRatio="none" className="bg-muted/30 my-1 h-12 w-full">
      {frames.map((frame, i) => (
        <g key={i}>
          <rect
            x={i}
            y={y(frame.cpuMs)}
            width={0.8}
            height={40 - y(frame.cpuMs)}
            className="fill-muted-foreground/50"
          />
          {frame.gpuMs !== null && (
            <rect
              x={i}
              y={y(frame.gpuMs)}
              width={0.8}
              height={40 - y(frame.gpuMs)}
              className="fill-primary/70"
            />
          )}
        </g>
      ))}
      <line
        x1={0}
        x2={120}
        y1={y(FRAME_BUDGET_MS)}
        y2={y(FRAME_BUDGET_MS)}
        className="stroke-warning"
        strokeWidth={0.4}
      />
    </svg>
  );
}

function Spread({ label, values, tip }: { label: string; values: number[]; tip: string }) {
  const figures = spread(values);
  if (!figures) return <Row label={label} value="—" tip={tip} />;
  return (
    <Row
      label={label}
      value={`${ms(figures.median)} · p90 ${ms(figures.p90)}`}
      status={budget(figures.median)}
      tip={tip}
    />
  );
}

/** The Launch dialog's 3D preview: frame cost, scene, exposure, and parts to take out. */
export function Preview3DPanel() {
  const probe = usePreviewDebugStore((state) => state.probe);
  const switches = usePreviewDebugStore((state) => state.switches);
  const setSwitch = usePreviewDebugStore((state) => state.setSwitch);
  // Kept with the probe it came from, so a reading from a preview since closed is not shown.
  const [reading, setReading] = useState<{ from: PreviewProbe; value: PreviewReading } | null>(
    null
  );
  const [bench, setBench] = useState<{ moving: boolean; result: FrameBench } | null>(null);
  const [benching, setBenching] = useState(false);

  useEffect(() => {
    if (!probe) return;
    const timer = setInterval(
      () => setReading({ from: probe, value: probe.read() }),
      READ_EVERY_MS
    );
    return () => clearInterval(timer);
  }, [probe]);

  if (!probe) {
    return (
      <div className="text-muted-foreground/70">Open the 3D preview in the Launch dialog.</div>
    );
  }
  if (reading?.from !== probe) return <div className="text-muted-foreground/70">Reading…</div>;

  const runBench = (moving: boolean) => {
    setBenching(true);
    void probe
      .bench(BENCH_FRAMES, moving)
      .then((result) => setBench({ moving, result }))
      .finally(() => setBenching(false));
  };

  const seen = reading.value;
  const { frames, census } = seen;
  const last = frames[frames.length - 1];
  const gpu = frames.flatMap((frame) => (frame.gpuMs === null ? [] : [frame.gpuMs]));
  const lights = Object.entries(census.lights)
    .map(([kind, n]) => `${n} ${kind.replace('Light', '')}`)
    .join(', ');
  const nits = seen.exposedNits;

  return (
    <div className="space-y-2">
      <div>
        <SectionLabel>Frames ({frames.length})</SectionLabel>
        <FrameGraph frames={frames} />
        <Spread
          label="CPU"
          values={frames.map((frame) => frame.cpuMs)}
          tip="Main thread per frame, first callback to last, read-backs included"
        />
        {seen.gpuTimer === 'frames' ? (
          <Spread label="GPU" values={gpu} tip="Graphics card per frame (timer query)" />
        ) : (
          <Row
            label="GPU"
            value={seen.gpuTimer === 'metal' ? 'not timed on Metal' : 'no timer'}
            status="off"
            tip={
              seen.gpuTimer === 'metal'
                ? 'ANGLE on Metal sums overlapped command buffers, longer than the frame: use Bench'
                : 'No EXT_disjoint_timer_query_webgl2: use Bench'
            }
          />
        )}
        <Row label="Draw calls" value={last ? count(last.drawCalls) : '—'} tip="Last frame" />
        <Row label="Triangles" value={last ? count(last.triangles) : '—'} tip="Last frame" />
      </div>
      <div>
        <SectionLabel>Bench</SectionLabel>
        <div className="flex gap-2 py-px">
          {[true, false].map((moving) => (
            <button
              key={String(moving)}
              type="button"
              disabled={benching}
              onClick={() => runBench(moving)}
              className="border-border/40 hover:bg-muted rounded border px-2 disabled:opacity-50"
              title={
                moving
                  ? 'Frames as drawn while the camera moves'
                  : 'Frames as drawn now (at rest: the still picture is being gathered)'
              }
            >
              {moving ? 'Moving' : 'As is'}
            </button>
          ))}
          {benching && <span className="text-muted-foreground/70">running…</span>}
        </div>
        {bench && (
          <Row
            label={`${bench.moving ? 'Moving' : 'As is'}, ${bench.result.frames} frames`}
            value={`${ms(bench.result.medianMs)} · p90 ${ms(bench.result.p90Ms)}`}
            status={budget(bench.result.medianMs)}
            tip="Whole frames, graphics card waited for after each"
          />
        )}
      </div>
      <div>
        <SectionLabel>Canvas</SectionLabel>
        <Row label="Buffer" value={`${seen.widthPx}×${seen.heightPx}`} />
        <Row label="Pixel ratio" value={seen.pixelRatio.toFixed(2)} />
        <Row label="Card" value={seen.card ?? '—'} />
      </div>
      <div>
        <SectionLabel>Scene</SectionLabel>
        <Row label="Meshes" value={`${census.shownMeshes} shown / ${census.meshes}`} />
        <Row label="Lights" value={lights || '—'} />
        <Row label="Shadow maps" value={String(census.shadowLights)} />
        <Row label="Geometries" value={String(seen.geometries)} />
        <Row label="Textures" value={String(seen.textures)} />
        <Row label="Programs" value={String(seen.programs)} />
      </div>
      <div>
        <SectionLabel>Camera</SectionLabel>
        <Row
          label="Exposed for"
          value={`${nits.toFixed(nits < 10 ? 2 : 0)} cd/m² · EV ${ev100(nits).toFixed(1)}`}
          tip="The scene brightness the auto exposure brings to middle grey"
        />
        <Row label="Exposure" value={seen.exposure.toPrecision(3)} />
        <Row label="Field of view" value={`${seen.fieldOfView.toFixed(1)}°`} />
        <Row label="Distance" value={`${seen.cameraDistance.toFixed(1)} m`} />
      </div>
      <div>
        <SectionLabel>Getting in ({ms(seen.entry.at(-1)?.atMs ?? 0)})</SectionLabel>
        {seen.entry.map((mark, index) => (
          <Row
            key={`${mark.step}-${index}`}
            label={`${ms(mark.atMs)}  ${ENTRY_STEPS[mark.step]}`}
            value={entryDetail(mark)}
            status={mark.step === 'slowFrame' ? 'error' : undefined}
            tip={ENTRY_TIPS[mark.step]}
          />
        ))}
      </div>
      <div>
        <SectionLabel>Plan ({seen.plan.boxes.length} objects)</SectionLabel>
        <ScenePlanMap plan={seen.plan} />
      </div>
      <div>
        <SectionLabel>Parts</SectionLabel>
        {PARTS.map(({ key, label, tip }) => (
          <ToggleRow
            key={key}
            label={label}
            tip={tip}
            value={switches[key]}
            onChange={(on) => setSwitch(key, on)}
          />
        ))}
      </div>
    </div>
  );
}

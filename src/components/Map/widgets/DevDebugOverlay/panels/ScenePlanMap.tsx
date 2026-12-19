import { useState } from 'react';
import type {
  PlanBox,
  ScenePlan,
} from '@/components/dialogs/LaunchDialog/components/aircraft3d/frameTiming';

/** Margin round what is shown, as a share of its longer side. */
const MARGIN = 0.06;
const SCOPES = ['Hall', 'All'] as const;

function short(name: string): string {
  return name.replace(/\.obj$/i, '');
}

function centre(box: PlanBox): string {
  return `${((box.minX + box.maxX) / 2).toFixed(1)}, ${((box.minZ + box.maxZ) / 2).toFixed(1)}`;
}

function size(box: PlanBox): string {
  return `${(box.maxX - box.minX).toFixed(1)}×${(box.maxZ - box.minZ).toFixed(1)}`;
}

/**
 * The 3D preview from straight above: every object as the box around it, named, and the camera
 * with the way it looks. The door is at the top (negative z); figures are metres from the
 * middle of the hall.
 */
export function ScenePlanMap({ plan }: { plan: ScenePlan }) {
  const [scope, setScope] = useState<(typeof SCOPES)[number]>('Hall');
  const hall = plan.boxes.find((box) => box.name === 'hall');
  const shown = scope === 'Hall' && hall ? [hall] : plan.boxes;
  const minX = Math.min(...shown.map((box) => box.minX), plan.camera.x);
  const maxX = Math.max(...shown.map((box) => box.maxX), plan.camera.x);
  const minZ = Math.min(...shown.map((box) => box.minZ), plan.camera.z);
  const maxZ = Math.max(...shown.map((box) => box.maxZ), plan.camera.z);
  const across = Math.max(maxX - minX, maxZ - minZ, 1);
  const pad = across * MARGIN;
  const unit = across / 100;
  const { camera } = plan;
  return (
    <div>
      <div className="flex gap-2 py-px">
        {SCOPES.map((each) => (
          <button
            key={each}
            type="button"
            onClick={() => setScope(each)}
            className={`border-border/40 hover:bg-muted rounded border px-2 ${each === scope ? 'bg-muted' : ''}`}
          >
            {each}
          </button>
        ))}
        <span className="text-muted-foreground/70">
          camera {camera.x.toFixed(1)}, {camera.z.toFixed(1)}
        </span>
      </div>
      <svg
        viewBox={`${minX - pad} ${minZ - pad} ${maxX - minX + 2 * pad} ${maxZ - minZ + 2 * pad}`}
        className="bg-muted/30 my-1 aspect-square w-full"
      >
        {plan.boxes.map((box, i) => (
          <g key={i}>
            <title>{`${short(box.name)} at ${centre(box)}, ${size(box)} m`}</title>
            <rect
              x={box.minX}
              y={box.minZ}
              width={box.maxX - box.minX}
              height={box.maxZ - box.minZ}
              strokeWidth={unit * 0.3}
              className={
                box.name === 'aircraft'
                  ? 'fill-primary/20 stroke-primary'
                  : box.name === 'hall'
                    ? 'stroke-muted-foreground fill-none'
                    : 'fill-warning/20 stroke-warning'
              }
            />
            {box.name !== 'hall' && (
              <text
                x={(box.minX + box.maxX) / 2}
                y={box.minZ - unit * 0.6}
                fontSize={unit * 2.4}
                textAnchor="middle"
                className="fill-foreground"
              >
                {short(box.name)}
              </text>
            )}
          </g>
        ))}
        <line
          x1={camera.x}
          y1={camera.z}
          x2={camera.x + camera.toX * unit * 8}
          y2={camera.z + camera.toZ * unit * 8}
          strokeWidth={unit * 0.5}
          className="stroke-success"
        />
        <circle cx={camera.x} cy={camera.z} r={unit * 1.2} className="fill-success" />
      </svg>
      <div className="max-h-40 overflow-y-auto" data-testid="scene-plan-list">
        {plan.boxes.map((box, i) => (
          <div key={i} className="flex justify-between gap-4 py-px">
            <span className="text-muted-foreground/70 truncate">{short(box.name)}</span>
            <span className="shrink-0 text-right">
              {centre(box)} · {size(box)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

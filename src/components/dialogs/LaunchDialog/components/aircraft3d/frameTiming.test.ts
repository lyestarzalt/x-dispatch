import { DirectionalLight, Group, Mesh, SpotLight } from 'three';
import { describe, expect, it } from 'vitest';
import { FRAMES_KEPT, FrameLog, gpuTimerKind, sceneCensus, spread } from './frameTiming';

const frame = (cpuMs: number) => ({ cpuMs, gpuMs: null, drawCalls: 0, triangles: 0 });

describe('frameTiming', () => {
  it('keeps only the last frames, oldest first', () => {
    const log = new FrameLog();
    for (let i = 0; i < FRAMES_KEPT + 5; i++) log.add(frame(i));
    expect(log.samples).toHaveLength(FRAMES_KEPT);
    expect(log.samples[0]?.cpuMs).toBe(5);
    expect(log.samples[FRAMES_KEPT - 1]?.cpuMs).toBe(FRAMES_KEPT + 4);
  });

  it('gives the median and the 90th percentile, whatever the order', () => {
    const values = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(spread(values)).toEqual({ median: 51, p90: 91 });
    expect(spread([7])).toEqual({ median: 7, p90: 7 });
    expect(spread([])).toBeNull();
  });

  it('counts meshes, the shown ones, lights by kind and shadow maps', () => {
    const root = new Group();
    const hidden = new Group();
    hidden.visible = false;
    hidden.add(new Mesh());
    const sun = new DirectionalLight();
    sun.castShadow = true;
    root.add(new Mesh(), hidden, sun, new SpotLight(), new SpotLight());
    expect(sceneCensus(root)).toEqual({
      meshes: 2,
      shownMeshes: 1,
      lights: { DirectionalLight: 1, SpotLight: 2 },
      shadowLights: 1,
    });
  });

  it('takes the graphics card timer except on Metal, where it is not the frame time', () => {
    const mac = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)';
    const windows = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)';
    expect(gpuTimerKind(mac, true)).toBe('metal');
    expect(gpuTimerKind(windows, true)).toBe('frames');
    expect(gpuTimerKind(windows, false)).toBe('none');
    expect(gpuTimerKind(null, true)).toBe('frames');
  });
});

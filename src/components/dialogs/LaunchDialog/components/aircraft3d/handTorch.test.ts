import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { HAND_TORCH, beamHalfAngle, createHandTorch } from './handTorch';
import { candelaInScene } from './photometry';

describe('hand torch', () => {
  it('gives the beam the width that carries its rated light at its rated intensity', () => {
    // 2500 lm at 4260 cd in the middle, fading evenly to the edge: the maker's 70 degree hot spot.
    const degrees = (beamHalfAngle(HAND_TORCH.flux, HAND_TORCH.intensity) * 180) / Math.PI;
    expect(2 * degrees).toBeCloseTo(71.2, 1);
    // No beam is wider than every direction.
    expect(beamHalfAngle(100, 1)).toBeCloseTo(Math.PI, 6);
  });

  it('shines at its rated candela when lit and gives nothing when out', () => {
    const torch = createHandTorch();
    expect(torch.light.intensity).toBe(0);
    torch.setOn(true);
    expect(torch.light.intensity).toBe(candelaInScene(HAND_TORCH.intensity));
    torch.setOn(false);
    expect(torch.light.intensity).toBe(0);
  });

  it('is held beside the eyes and shines where they look', () => {
    const torch = createHandTorch();
    const camera = new PerspectiveCamera();
    camera.position.set(2, 1.7, 5);
    camera.lookAt(2, 1.7, -10);
    camera.updateMatrixWorld();
    torch.follow(camera);
    expect(torch.light.position.toArray()).toEqual([2.25, 1.35, 4.7]);
    const aim = torch.light.target.position.clone().sub(torch.light.position);
    expect(aim.x).toBeCloseTo(0, 9);
    expect(aim.y).toBeCloseTo(0, 9);
    expect(aim.z).toBeCloseTo(-1, 9);
  });
});

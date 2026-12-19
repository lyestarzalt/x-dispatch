import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { createHandTorch } from './handTorch';

interface HandTorchLightProps {
  /** Lit, or carried unlit. */
  on: boolean;
}

/** The walker's hand torch in the scene, held beside the camera (see `createHandTorch`). */
export function HandTorchLight({ on }: HandTorchLightProps) {
  const torch = useMemo(() => createHandTorch(), []);
  useEffect(() => () => torch.dispose(), [torch]);
  useEffect(() => torch.setOn(on), [torch, on]);
  useFrame(({ camera }) => {
    if (on) torch.follow(camera);
  });
  return (
    <>
      <primitive object={torch.light} />
      <primitive object={torch.light.target} />
    </>
  );
}

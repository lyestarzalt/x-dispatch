/** What a traced picture is busy with, and how far along it is (null while that is not known). */
export interface TraceProgress {
  stage: 'building' | 'compiling' | 'rendering' | 'denoising';
  done: number | null;
}

/**
 * Whether this computer can trace a picture at all: it takes WebGPU, and a graphics card that
 * answers for it. Kept apart from the tracer so that asking does not load it.
 */
export async function canTracePictures(): Promise<boolean> {
  const gpu = (navigator as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

import { create } from 'zustand';
import type { PreviewProbe } from '@/components/dialogs/LaunchDialog/components/aircraft3d/frameTiming';

/** Parts of the 3D preview the developer panel can take out, to see what each one costs. */
export interface PreviewSwitches {
  occlusion: boolean;
  glare: boolean;
  floorMirror: boolean;
}

export const ALL_PREVIEW_PARTS: PreviewSwitches = {
  occlusion: true,
  glare: true,
  floorMirror: true,
};

interface PreviewDebugState {
  /** Set by the 3D preview while it is on screen and the panel is open. */
  probe: PreviewProbe | null;
  setProbe: (probe: PreviewProbe | null) => void;
  /** Applied only while the panel is open, so a part left off comes back when it closes. */
  switches: PreviewSwitches;
  setSwitch: (key: keyof PreviewSwitches, on: boolean) => void;
}

/** The developer panel's link to the Launch dialog's 3D preview. Not persisted. */
export const usePreviewDebugStore = create<PreviewDebugState>((set) => ({
  probe: null,
  setProbe: (probe) => set({ probe }),
  switches: ALL_PREVIEW_PARTS,
  setSwitch: (key, on) => set((state) => ({ switches: { ...state.switches, [key]: on } })),
}));

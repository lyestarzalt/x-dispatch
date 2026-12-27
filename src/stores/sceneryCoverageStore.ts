import { create } from 'zustand';

/** The scenery coverage shown on the map, for this session only. */
interface SceneryCoverageState {
  visible: boolean;
  /** Show one pack's tiles only; null shows every pack. */
  pack: string | null;
  show: (pack?: string | null) => void;
  hide: () => void;
}

export const useSceneryCoverageStore = create<SceneryCoverageState>((set) => ({
  visible: false,
  pack: null,
  show: (pack = null) => set({ visible: true, pack }),
  hide: () => set({ visible: false, pack: null }),
}));

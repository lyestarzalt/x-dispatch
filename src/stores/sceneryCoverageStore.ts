import { create } from 'zustand';

/** The scenery coverage shown on the map, for this session only. */
interface SceneryCoverageState {
  visible: boolean;
  /** Show one pack's tiles only; null shows every pack. */
  pack: string | null;
  /** Map clicks pick tiles while this is on. */
  picking: boolean;
  /** The tiles picked on the map (`+47+008`), in the order they were clicked. */
  picked: string[];
  show: (pack?: string | null) => void;
  hide: () => void;
  setPicking: (picking: boolean) => void;
  /** Pick the tile, or let go of it when it is already picked. */
  togglePicked: (tile: string) => void;
  clearPicked: () => void;
}

export const useSceneryCoverageStore = create<SceneryCoverageState>((set) => ({
  visible: false,
  pack: null,
  picking: false,
  picked: [],
  show: (pack = null) => set({ visible: true, pack, picking: false, picked: [] }),
  hide: () => set({ visible: false, pack: null, picking: false, picked: [] }),
  setPicking: (picking) => set({ picking }),
  togglePicked: (tile) =>
    set((state) => ({
      picked: state.picked.includes(tile)
        ? state.picked.filter((other) => other !== tile)
        : [...state.picked, tile],
    })),
  clearPicked: () => set({ picked: [] }),
}));

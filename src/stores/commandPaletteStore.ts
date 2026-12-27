import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { withRecent } from '@/lib/commandPalette/query';

interface CommandPaletteState {
  /** Ids of the last things picked in the palette, newest first. */
  recent: string[];
  noteUsed: (id: string) => void;
}

/** What the palette remembers between sessions: the pilot's last picks. */
export const useCommandPaletteStore = create<CommandPaletteState>()(
  persist(
    (set) => ({
      recent: [],
      noteUsed: (id) => set((state) => ({ recent: withRecent(state.recent, id) })),
    }),
    {
      name: 'command-palette-store',
      version: 1,
      partialize: (state) => ({ recent: state.recent }),
    }
  )
);

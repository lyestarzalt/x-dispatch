import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { XPME_WINDOWS_PATH, XPME_WINDOWS_PATH_BEFORE_2_25 } from '@/lib/companionApps/suggested';
import { uuid } from '@/lib/utils/uuid';
import type { Seconds } from '@/types/units';

export interface CompanionApp {
  id: string;
  name: string;
  exePath: string;
  args?: string;
  cwd?: string;
  autoLaunch: boolean;
  delayBeforeXPlaneSec: Seconds;
}

interface CompanionAppsState {
  tools: CompanionApp[];
  addTool: (input: Omit<CompanionApp, 'id'>) => void;
  updateTool: (id: string, patch: Partial<Omit<CompanionApp, 'id'>>) => void;
  removeTool: (id: string) => void;
}

interface PersistedCompanionApps {
  tools: CompanionApp[];
}

/**
 * v1 → v2: an XPME entry saved from the old Windows suggestion points at a folder
 * XPME never installs to; it moves to the real one. A path the pilot chose stays.
 */
export function migrateCompanionApps(persisted: unknown, version: number): PersistedCompanionApps {
  const state = (persisted ?? { tools: [] }) as PersistedCompanionApps;
  let tools = state.tools ?? [];
  if (version < 2) {
    tools = tools.map((t) =>
      t.exePath === XPME_WINDOWS_PATH_BEFORE_2_25 ? { ...t, exePath: XPME_WINDOWS_PATH } : t
    );
  }
  return { ...state, tools };
}

export const useCompanionAppsStore = create<CompanionAppsState>()(
  persist(
    (set) => ({
      tools: [],
      addTool: (input) =>
        set((s) => ({
          tools: [...s.tools, { id: uuid(), ...input }],
        })),
      updateTool: (id, patch) =>
        set((s) => ({
          tools: s.tools.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        })),
      removeTool: (id) => set((s) => ({ tools: s.tools.filter((t) => t.id !== id) })),
    }),
    {
      name: 'companion-apps-store',
      version: 2,
      migrate: (persisted, version) =>
        migrateCompanionApps(persisted, version) as unknown as CompanionAppsState,
    }
  )
);

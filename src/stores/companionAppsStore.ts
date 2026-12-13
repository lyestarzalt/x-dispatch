import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { replacedSuggestion } from '@/lib/companionApps/suggested';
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
 * v1 → v2: an XPME entry saved from an older suggestion points where XPME never
 * installs; it moves to the current one. A path the pilot chose stays. The launcher
 * still looks for the app if the current suggestion is not where it is installed.
 */
export function migrateCompanionApps(persisted: unknown, version: number): PersistedCompanionApps {
  const state = (persisted ?? { tools: [] }) as PersistedCompanionApps;
  let tools = state.tools ?? [];
  if (version < 2) {
    tools = tools.map((t) => {
      const current = replacedSuggestion(t.exePath);
      return current ? { ...t, exePath: current } : t;
    });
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

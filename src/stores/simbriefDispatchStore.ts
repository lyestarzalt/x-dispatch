/**
 * The SimBrief dispatch form while the app runs: what the pilot typed stays when the dialog
 * closes and comes back when it opens. Not kept between launches.
 */
import { create } from 'zustand';
import { type DispatchDraft, EMPTY_DISPATCH_DRAFT } from '@/lib/simbrief/dispatchDraft';
import type { DispatchOption } from '@/lib/simbrief/dispatchOptions';

interface SimbriefDispatchState {
  draft: DispatchDraft;
  /** The form was last filled from the planner's plan and not cleared since. */
  fromPlanner: boolean;
  setField: <K extends keyof DispatchDraft>(field: K, value: DispatchDraft[K]) => void;
  /** Sets one optional input; an empty value hands it back to SimBrief. */
  setOption: (option: DispatchOption, value: string) => void;
  /** The planner's aircraft type at the last fill, to tell a new aircraft from a new route. */
  plannerAircraft: string;
  /**
   * Replaces the flight with the planner's plan. The load, the airframe and the optional
   * inputs stay as the pilot set them unless the planner's aircraft changed.
   */
  fillFromPlanner: (draft: DispatchDraft) => void;
  /** Airports SimBrief refused as unknown since the app started; never sent to it again. */
  refusedAirports: string[];
  addRefusedAirport: (icao: string) => void;
  clear: () => void;
}

export const useSimbriefDispatchStore = create<SimbriefDispatchState>((set) => ({
  draft: EMPTY_DISPATCH_DRAFT,
  fromPlanner: false,
  plannerAircraft: '',
  setField: (field, value) => set((s) => ({ draft: { ...s.draft, [field]: value } })),
  setOption: (option, value) =>
    set((s) => {
      const options = { ...s.draft.options };
      if (value) options[option] = value;
      else delete options[option];
      return { draft: { ...s.draft, options } };
    }),
  fillFromPlanner: (plan) =>
    set((s) => {
      const { draft } = s;
      const sameAircraft =
        !plan.aircraftId || (s.fromPlanner && plan.aircraftId === s.plannerAircraft);
      return {
        draft: {
          ...plan,
          options: draft.options,
          cargo: draft.cargo,
          ...(sameAircraft && {
            aircraftId: draft.aircraftId,
            airframeId: draft.airframeId,
            cruiseProfile: draft.cruiseProfile,
            costIndex: draft.costIndex,
            passengers: draft.passengers,
          }),
        },
        fromPlanner: true,
        plannerAircraft: plan.aircraftId,
      };
    }),
  refusedAirports: [],
  addRefusedAirport: (icao) =>
    set((s) =>
      s.refusedAirports.includes(icao) ? s : { refusedAirports: [...s.refusedAirports, icao] }
    ),
  clear: () => set({ draft: EMPTY_DISPATCH_DRAFT, fromPlanner: false, plannerAircraft: '' }),
}));

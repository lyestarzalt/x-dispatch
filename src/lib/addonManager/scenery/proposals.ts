/**
 * Where a scenery pack should sit in scenery_packs.ini when it does not sit there now. Two
 * kinds of finding: a pack out of its tier (an airport below a mesh), and a pack that breaks
 * a rule its maker publishes (AutoOrtho's overlays under its imagery, simHeaven X-World
 * layers out of their numbered order). Each is a proposal the pilot takes or leaves; nothing
 * here writes the file.
 */
import type { SceneryEntry, SceneryPriority } from '../core/types';

export type ProposalReason =
  /** The pack sits among packs of a lower or higher tier. */
  | 'TIER'
  /** AutoOrtho: `yAutoOrtho_Overlays` goes above every `z_ao_*` pack. */
  | 'AUTOORTHO_OVERLAYS'
  /** AutoOrtho: every `z_ao_*` pack goes above `z_autoortho`. */
  | 'AUTOORTHO_BASE'
  /** simHeaven X-World: a region's layers go in the order of their numbers. */
  | 'XWORLD_LAYERS';

export interface OrderProposal {
  folderName: string;
  reason: ProposalReason;
  /** Position now, counted from 0. */
  from: number;
  /** Position once moved, counted from 0. */
  to: number;
  /** For a maker's rule: the pack this one must sit above. */
  above?: string;
}

/** Indices of one longest run of packs whose tiers never go down: the packs already in place. */
function inPlace(tiers: number[]): Set<number> {
  // Patience sorting: tails[k] is the index ending the best run of length k + 1.
  const tails: number[] = [];
  const previous: number[] = new Array<number>(tiers.length).fill(-1);
  tiers.forEach((tier, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((tiers[tails[mid] ?? 0] ?? 0) <= tier) low = mid + 1;
      else high = mid;
    }
    previous[index] = low > 0 ? (tails[low - 1] ?? -1) : -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let index = tails[tails.length - 1] ?? -1; index >= 0; index = previous[index] ?? -1) {
    kept.add(index);
  }
  return kept;
}

/** `entries` with the pack at `from` taken out and put back so that it lands at `to`. */
function moved(entries: SceneryEntry[], from: number, to: number): SceneryEntry[] {
  const next = [...entries];
  const [entry] = next.splice(from, 1);
  if (entry) next.splice(to, 0, entry);
  return next;
}

function tierProposals(
  entries: SceneryEntry[],
  priorityOf: (entry: SceneryEntry) => SceneryPriority
): OrderProposal[] {
  const tiers = entries.map(priorityOf);
  const kept = inPlace(tiers);
  const proposals: OrderProposal[] = [];
  entries.forEach((entry, from) => {
    if (kept.has(from)) return;
    const tier = tiers[from] ?? 0;
    // Just under the last in-place pack of its own tier or a higher one.
    let after = -1;
    for (const index of kept) {
      if ((tiers[index] ?? 0) <= tier && index > after) after = index;
    }
    const to = after < from ? after + 1 : after;
    if (to !== from) proposals.push({ folderName: entry.folderName, reason: 'TIER', from, to });
  });
  return proposals;
}

const XWORLD_LAYER = /^simheaven_x-world_(.+?)-(\d+)-/i;

function ruleProposals(entries: SceneryEntry[]): OrderProposal[] {
  const proposals: OrderProposal[] = [];
  const lower = entries.map((entry) => entry.folderName.toLowerCase());
  /** `pack` (at `from`) must sit above the pack at `anchor`; propose it when it does not. */
  const mustBeAbove = (from: number, anchor: number, reason: ProposalReason) => {
    const entry = entries[from];
    const other = entries[anchor];
    if (!entry || !other || from < anchor) return;
    proposals.push({
      folderName: entry.folderName,
      reason,
      from,
      to: anchor,
      above: other.folderName,
    });
  };

  const imagery = lower.flatMap((name, index) => (name.startsWith('z_ao_') ? [index] : []));
  const overlays = lower.indexOf('yautoortho_overlays');
  const firstImagery = imagery[0];
  if (overlays !== -1 && firstImagery !== undefined) {
    mustBeAbove(overlays, firstImagery, 'AUTOORTHO_OVERLAYS');
  }
  const base = lower.indexOf('z_autoortho');
  if (base !== -1) for (const index of imagery) mustBeAbove(index, base, 'AUTOORTHO_BASE');

  // X-World: within a region, a layer with a lower number sits above every higher one.
  const regions = new Map<string, { index: number; layer: number }[]>();
  lower.forEach((name, index) => {
    const match = XWORLD_LAYER.exec(name);
    if (!match?.[1] || !match[2]) return;
    const list = regions.get(match[1]) ?? [];
    list.push({ index, layer: Number(match[2]) });
    regions.set(match[1], list);
  });
  for (const layers of regions.values()) {
    for (const layer of layers) {
      // The topmost layer with a higher number that this one sits below.
      const anchor = layers
        .filter((other) => other.layer > layer.layer && other.index < layer.index)
        .sort((a, b) => a.index - b.index)[0];
      if (anchor) mustBeAbove(layer.index, anchor.index, 'XWORLD_LAYERS');
    }
  }
  return proposals;
}

/**
 * Every pack that should move, in list order. `priorityOf` gives the tier a pack is filed
 * under, so one the pilot re-filed is judged by their choice. A pack already named by a
 * maker's rule is not also proposed for its tier.
 */
export function orderProposals(
  entries: SceneryEntry[],
  priorityOf: (entry: SceneryEntry) => SceneryPriority = (entry) => entry.priority
): OrderProposal[] {
  const rules = ruleProposals(entries);
  const named = new Set(rules.map((proposal) => proposal.folderName));
  const tiers = tierProposals(entries, priorityOf).filter(
    (proposal) => !named.has(proposal.folderName)
  );
  return [...rules, ...tiers].sort((a, b) => a.from - b.from);
}

/** The list with one proposal taken; unchanged when the pack is no longer where it was. */
export function applyProposal(entries: SceneryEntry[], proposal: OrderProposal): SceneryEntry[] {
  if (entries[proposal.from]?.folderName !== proposal.folderName) return entries;
  return moved(entries, proposal.from, proposal.to);
}

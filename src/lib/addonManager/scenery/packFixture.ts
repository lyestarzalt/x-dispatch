import { type SceneryEntry, SceneryPriority, createDefaultClassification } from '../core/types';

/** A scenery entry for tests: airports, tiles (`+47+008`) and state as given. */
export function testPack(
  folderName: string,
  options: {
    enabled?: boolean;
    priority?: SceneryPriority;
    icaos?: string[];
    tiles?: string[];
    missingLibraries?: string[];
  } = {}
): SceneryEntry {
  const classification = createDefaultClassification();
  classification.airportIcaos = options.icaos ?? [];
  classification.dsfFilenames = (options.tiles ?? []).map((tile) => `${tile}.dsf`);
  return {
    folderName,
    fullPath: `/x/Custom Scenery/${folderName}`,
    enabled: options.enabled ?? true,
    priority: options.priority ?? SceneryPriority.Airport,
    classification,
    originalIndex: 0,
    ...(options.missingLibraries ? { missingLibraries: options.missingLibraries } : {}),
  };
}

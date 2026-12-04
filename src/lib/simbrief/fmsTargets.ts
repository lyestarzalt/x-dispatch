import type { FmsExportTarget } from '@/stores/settingsStore';
import type { SimBriefOFP } from '@/types/simbrief';
import { fmsExportFilename } from './fmsFilename';

/** One of the pilot's "Send to FMS" folders, matched to the file this OFP has for it. */
export interface ResolvedFmsTarget {
  id: string;
  label: string;
  folderPath: string;
  formatKey: string;
  url: string;
  filename: string;
}

/** The export targets from Settings that this OFP has a file for. */
export function resolveFmsTargets(
  data: SimBriefOFP,
  targets: readonly FmsExportTarget[]
): ResolvedFmsTarget[] {
  const downloads = data.fms_downloads as
    | (Record<string, { name: string; link: string } | undefined> & { directory?: string })
    | undefined;
  if (!downloads) return [];
  const directory = downloads.directory ?? '';

  return targets.flatMap((t) => {
    const file = downloads[t.formatKey];
    if (!file || typeof file !== 'object' || !file.link) return [];
    return [
      {
        id: t.id,
        label: t.label,
        folderPath: t.folderPath,
        formatKey: t.formatKey,
        url: directory + file.link,
        filename: fmsExportFilename(t.formatKey, data, file.link),
      },
    ];
  });
}

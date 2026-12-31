import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, ExternalLink, File, Folder, FolderOpen, Map as MapIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { IcaoCode } from '@/components/ui/icao-code';
import { Spinner } from '@/components/ui/spinner';
import type { SceneryEntry, SceneryPriority, SceneryTreeNode } from '@/lib/addonManager/core/types';
import { noteKey } from '@/lib/addonManager/notes/note';
import { sceneryPlugin } from '@/lib/addonManager/scenery/sceneryPlugins';
import { packTiles } from '@/lib/addonManager/scenery/tiles';
import { formatFileSize } from '@/lib/utils/format/fileSize';
import { cn } from '@/lib/utils/helpers';
import { useAddonNotes, useSceneryDetails } from '@/queries/useAddonManager';
import { MissingLibraryLinks } from './MissingLibraryLinks';
import { PriorityBadge } from './PriorityBadge';
import { SceneryConflictList } from './SceneryConflictList';

/** Codes shown before the rest fold behind "show all". */
const LIST_PREVIEW = 24;

interface SceneryDetailsDialogProps {
  entry: SceneryEntry | null;
  /** The tier the list shows the pack under: the pilot's own when set. */
  priority: SceneryPriority | null;
  onClose: () => void;
  onOpenFolder: (fullPath: string) => void;
  onShowOnMap: (folderName: string) => void;
  onEditNote: (folderName: string) => void;
}

function TreeNode({ node, depth }: { node: SceneryTreeNode; depth: number }) {
  const [open, setOpen] = useState(false);
  const row = (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      {node.dir ? (
        <Folder className="text-muted-foreground h-3.5 w-3.5 shrink-0" />
      ) : (
        <File className="text-muted-foreground/60 h-3.5 w-3.5 shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate text-left font-mono text-xs" title={node.name}>
        {node.name}
      </span>
      <span className="text-muted-foreground shrink-0 font-mono text-xs">
        {formatFileSize(node.sizeBytes)}
      </span>
    </span>
  );
  const indent = { paddingLeft: `${depth * 1.25}rem` };
  if (!node.dir || !node.children || node.children.length === 0) {
    return (
      <div className="flex items-center gap-1 py-0.5" style={indent}>
        <span className="h-3.5 w-3.5 shrink-0" />
        {row}
      </div>
    );
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        className="hover:bg-muted/50 flex w-full items-center gap-1 rounded-sm py-0.5"
        style={indent}
      >
        <ChevronRight
          className={cn(
            'text-muted-foreground h-3.5 w-3.5 shrink-0 transition-transform',
            open && 'rotate-90'
          )}
        />
        {row}
      </CollapsibleTrigger>
      <CollapsibleContent>
        {node.children.map((child) => (
          <TreeNode key={child.name} node={child} depth={depth + 1} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground truncate text-xs">{label}</dt>
      <dd className="xp-value truncate">{value}</dd>
    </div>
  );
}

function CodeList({ codes, mono = true }: { codes: string[]; mono?: boolean }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const shown = all ? codes : codes.slice(0, LIST_PREVIEW);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((code) =>
        mono ? (
          <IcaoCode key={code} className="text-xs">
            {code}
          </IcaoCode>
        ) : (
          <Badge key={code} variant="outline" className="text-xs">
            {code}
          </Badge>
        )
      )}
      {codes.length > LIST_PREVIEW && (
        <Button variant="ghost" size="xs" onClick={() => setAll((v) => !v)}>
          {all ? t('common.showLess') : t('common.showMore', { count: codes.length })}
        </Button>
      )}
    </div>
  );
}

/** Everything known about one scenery pack: what it holds, what it needs, what is wrong. */
export function SceneryDetailsDialog({
  entry,
  priority,
  onClose,
  onOpenFolder,
  onShowOnMap,
  onEditNote,
}: SceneryDetailsDialogProps) {
  const { t } = useTranslation();
  const { data: details, isLoading } = useSceneryDetails(entry?.folderName ?? null);
  const { data: notes } = useAddonNotes();
  if (!entry) return null;
  const note = notes?.[noteKey('scenery', entry.folderName)];

  const classification = entry.classification;
  const airports = classification.airportIcaos ?? [];
  const countries = classification.airportCountries ?? [];
  const tiles = packTiles(entry);
  const missing = entry.missingLibraries ?? [];
  const features = [
    classification.hasSamXml ? t('addonManager.scenery.details.featureSam') : null,
    classification.hasLivingScenery
      ? t('addonManager.scenery.details.featureAnimatedBy', { name: sceneryPlugin('lst').name })
      : null,
    ...(classification.pluginNames?.length
      ? classification.pluginNames.map((name) =>
          t('addonManager.scenery.details.featurePluginNamed', { name })
        )
      : [classification.hasPlugins ? t('addonManager.scenery.details.featurePlugin') : null]),
    classification.exclusionOnly ? t('addonManager.scenery.exclusionOnly') : null,
  ].filter((item): item is string => item !== null);
  const size = details
    ? details.truncated
      ? t('addonManager.scenery.details.atLeast', { value: formatFileSize(details.sizeBytes) })
      : formatFileSize(details.sizeBytes)
    : null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[calc(100vh-3rem)] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle className="truncate pr-6 font-mono text-base" title={entry.folderName}>
            {entry.folderName}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2">
            {priority !== null && <PriorityBadge priority={priority} />}
            <span>
              {entry.enabled
                ? t('addonManager.scenery.details.on')
                : t('addonManager.scenery.details.off')}
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
          <dl className="grid grid-cols-4 gap-3">
            <Stat
              label={t('addonManager.scenery.details.size')}
              value={size ?? <Spinner className="h-3.5 w-3.5" />}
            />
            <Stat
              label={t('addonManager.scenery.details.files')}
              value={details ? details.fileCount.toLocaleString() : ''}
            />
            <Stat label={t('addonManager.scenery.details.airports')} value={airports.length} />
            <Stat label={t('addonManager.scenery.details.tiles')} value={tiles.length} />
          </dl>

          {(entry.unknownReason || missing.length > 0) && (
            <section className="border-warning/40 bg-warning/5 space-y-2 rounded-lg border p-3">
              <p className="xp-section-heading">{t('addonManager.scenery.details.problems')}</p>
              {entry.unknownReason && (
                <p className="text-sm">
                  {t(`addonManager.scenery.unknown.${entry.unknownReason}`, {
                    folder: classification.nestedPack ?? '',
                  })}
                </p>
              )}
              {missing.length > 0 && <MissingLibraryLinks libraries={missing} />}
            </section>
          )}

          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="xp-section-heading">{t('addonManager.notes.title')}</p>
              <Button variant="ghost" size="xs" onClick={() => onEditNote(entry.folderName)}>
                {note ? t('common.edit') : t('common.add')}
              </Button>
            </div>
            {note?.version && (
              <p className="text-sm">
                <span className="text-muted-foreground">{t('addonManager.notes.version')}</span>{' '}
                <span className="font-mono">{note.version}</span>
              </p>
            )}
            {note?.note && <p className="text-sm whitespace-pre-wrap">{note.note}</p>}
            {note?.link && (
              <Button
                variant="link"
                size="sm"
                className="h-auto max-w-full gap-1.5 p-0"
                onClick={() => window.appAPI.openExternal(note.link)}
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-mono text-xs">{note.link}</span>
              </Button>
            )}
          </section>

          {entry.storedAt && (
            <section className="space-y-1">
              <p className="xp-section-heading">{t('addonManager.scenery.details.storedAt')}</p>
              <p className="font-mono text-xs break-all">{entry.storedAt.target}</p>
            </section>
          )}

          {airports.length > 0 && (
            <section className="space-y-2">
              <p className="xp-section-heading">{t('addonManager.scenery.details.airports')}</p>
              <CodeList codes={airports} />
              {countries.length > 0 && <CodeList codes={countries} mono={false} />}
            </section>
          )}

          {entry.conflicts && (
            <SceneryConflictList folderName={entry.folderName} conflicts={entry.conflicts} />
          )}

          {features.length > 0 && (
            <section className="space-y-2">
              <p className="xp-section-heading">{t('addonManager.scenery.details.features')}</p>
              <CodeList codes={features} mono={false} />
            </section>
          )}

          {classification.libraryExports.length > 0 && (
            <section className="space-y-2">
              <p className="xp-section-heading">
                {t('addonManager.scenery.details.libraries', {
                  count: classification.libraryExports.length,
                })}
              </p>
              <p className="text-muted-foreground text-xs">
                {t('addonManager.scenery.details.librariesHint')}
              </p>
            </section>
          )}

          <section className="space-y-2">
            <p className="xp-section-heading">{t('addonManager.scenery.details.contents')}</p>
            {isLoading && (
              <p className="text-muted-foreground flex items-center gap-2 text-xs">
                <Spinner className="h-3.5 w-3.5" />
                {t('addonManager.scenery.details.measuring')}
              </p>
            )}
            {details?.tree.map((node) => (
              <TreeNode key={node.name} node={node} depth={0} />
            ))}
          </section>
        </div>

        <div className="flex justify-end gap-2">
          {tiles.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => onShowOnMap(entry.folderName)}>
              <MapIcon className="h-3.5 w-3.5" />
              {t('addonManager.scenery.details.showOnMap')}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => onOpenFolder(entry.fullPath)}>
            <FolderOpen className="h-3.5 w-3.5" />
            {t('addonManager.sceneryEntry.openFolder')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

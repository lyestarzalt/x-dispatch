import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  Bot,
  Camera,
  Clock,
  CloudRain,
  CloudSun,
  FileDown,
  FolderOpen,
  Fuel,
  Gauge,
  Layers,
  type LucideIcon,
  MapPin,
  Plane,
  RefreshCw,
  Rocket,
  Route,
  Search,
  Signpost,
  Waypoints,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { clientConfigDisplayPath } from '@/lib/assistant/clientConfig';
import { ASSISTANT_CLIENTS, type AssistantClientId } from '@/lib/assistant/connect';
import { cn } from '@/lib/utils/helpers';
import {
  useAssistantAccessStatus,
  useOpenAssistantConfigFolder,
  useResetAssistantToken,
  useSetAssistantEnabled,
} from '@/queries/useAssistantAccessQuery';
import {
  SettingsEmptyState,
  SettingsHeader,
  SettingsSectionBlock,
  SettingsToggleRow,
} from '../primitives';

interface SettingsSectionProps {
  className?: string;
}

/** What an assistant can do, in the order a flight is set up. Keys under settings.assistant.can. */
const CAPABILITIES: { key: string; icon: LucideIcon }[] = [
  { key: 'airports', icon: Search },
  { key: 'airportData', icon: CloudSun },
  { key: 'start', icon: MapPin },
  { key: 'route', icon: Route },
  { key: 'procedures', icon: Waypoints },
  { key: 'simbrief', icon: FileDown },
  { key: 'taxi', icon: Signpost },
  { key: 'aircraft', icon: Plane },
  { key: 'load', icon: Fuel },
  { key: 'weather', icon: CloudRain },
  { key: 'time', icon: Clock },
  { key: 'launch', icon: Rocket },
  { key: 'live', icon: Gauge },
  { key: 'logbook', icon: BookOpen },
  { key: 'map', icon: Layers },
  { key: 'screenshot', icon: Camera },
];

const copyText = (value: string) => window.appAPI.clipboardWrite(value);

export function AssistantSection({ className }: SettingsSectionProps) {
  const { t } = useTranslation();
  const remote = useIsRemoteClient();
  const status = useAssistantAccessStatus(!remote);
  const setEnabled = useSetAssistantEnabled();
  const resetToken = useResetAssistantToken();
  const [clientId, setClientId] = useState<AssistantClientId>('claude-code');
  const data = status.data;
  const openFolder = useOpenAssistantConfigFolder();
  const client = ASSISTANT_CLIENTS.find((entry) => entry.id === clientId) ?? ASSISTANT_CLIENTS[0]!;
  const configPath = clientConfigDisplayPath(client.id, window.appAPI.platform);

  return (
    <div className={cn('space-y-6', className)}>
      <SettingsHeader
        icon={Bot}
        title={t('settings.assistant.title')}
        description={t('settings.assistant.description')}
      />

      {remote ? (
        <SettingsEmptyState message={t('tablet.desktopOnly')} />
      ) : (
        <>
          <SettingsToggleRow
            title={t('settings.assistant.enable')}
            description={t('settings.assistant.enableDesc')}
            checked={data?.enabled ?? false}
            disabled={!data || setEnabled.isPending}
            onCheckedChange={(checked) => setEnabled.mutate(checked)}
          />
          <p className="text-muted-foreground text-xs">{t('settings.assistant.dataNote')}</p>
          {data?.error && (
            <div className="border-destructive/40 bg-destructive/5 rounded-lg border p-3">
              <p className="text-destructive text-sm">
                {t('settings.assistant.startError', { port: data.port, error: data.error })}
              </p>
            </div>
          )}

          {data?.running && (
            <>
              <SettingsSectionBlock title={t('settings.assistant.connectSection')}>
                <Tabs
                  value={clientId}
                  onValueChange={(value) => setClientId(value as AssistantClientId)}
                >
                  <TabsList variant="line" className="justify-start">
                    {ASSISTANT_CLIENTS.map((entry) => (
                      <TabsTrigger key={entry.id} value={entry.id}>
                        {entry.label}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                <CodeBlock>
                  <CodeBlockHeader>
                    <CodeBlockTitle className={configPath ? 'font-mono' : undefined}>
                      {configPath ?? t('settings.assistant.terminal')}
                    </CodeBlockTitle>
                    <CodeBlockActions>
                      {configPath && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground"
                          aria-label={t('settings.assistant.openFolder')}
                          tooltip={t('settings.assistant.openFolder')}
                          onClick={() =>
                            openFolder.mutate(client.id, {
                              onSuccess: (opened) => {
                                if (!opened) {
                                  toast.warning(
                                    t('settings.assistant.folderMissing', { app: client.label })
                                  );
                                }
                              },
                            })
                          }
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <CodeBlockCopyButton
                        value={client.snippet(data)}
                        label={t('settings.assistant.copy')}
                        onCopy={copyText}
                      />
                    </CodeBlockActions>
                  </CodeBlockHeader>
                  <CodeBlockContent wrap className="max-h-56 overflow-y-auto">
                    {client.snippet(data)}
                  </CodeBlockContent>
                </CodeBlock>
                {client.id === 'claude-desktop' && (
                  <p className="text-muted-foreground text-xs">
                    {t('settings.assistant.needsNode')}
                  </p>
                )}
                {client.id === 'lm-studio' && (
                  <p className="text-muted-foreground text-xs">
                    {t('settings.assistant.localModels')}
                  </p>
                )}

                <div className="flex items-center gap-3">
                  <span className="xp-label shrink-0">{t('settings.assistant.key')}</span>
                  <span className="xp-value min-w-0 flex-1 truncate" title={data.token}>
                    {data.token}
                  </span>
                  <CodeBlockCopyButton
                    value={data.token}
                    label={t('settings.assistant.copy')}
                    onCopy={copyText}
                  />
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" size="xs" className="shrink-0">
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t('settings.assistant.resetKey')}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{t('settings.assistant.resetKey')}</AlertDialogTitle>
                        <AlertDialogDescription>
                          {t('settings.assistant.resetKeyConfirm')}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => resetToken.mutate(undefined)}>
                          {t('settings.assistant.resetKey')}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </SettingsSectionBlock>
            </>
          )}

          {data?.running && (
            <>
              <Separator />
              <SettingsSectionBlock
                title={
                  <span className="flex items-center gap-2">
                    {t('settings.assistant.connectedSection')}
                    <Badge variant="outline" className="font-mono text-xs">
                      {data.clients.length}
                    </Badge>
                  </span>
                }
              >
                {data.clients.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {t('settings.assistant.noClients')}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {data.clients.map((entry) => (
                      <li key={entry.name} className="flex items-center gap-3">
                        <span className="min-w-0 flex-1 truncate text-sm">{entry.name}</span>
                        <span className="xp-value shrink-0">
                          {t('settings.assistant.toolCalls', { count: entry.toolCalls })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </SettingsSectionBlock>
            </>
          )}

          <Separator />
          <SettingsSectionBlock title={t('settings.assistant.canSection')}>
            <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {CAPABILITIES.map(({ key, icon: Icon }) => (
                <li key={key} className="flex min-w-0 items-center gap-2 text-sm">
                  <Icon className="text-muted-foreground h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate">{t(`settings.assistant.can.${key}`)}</span>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground text-xs">{t('settings.assistant.cannot')}</p>
          </SettingsSectionBlock>
        </>
      )}
    </div>
  );
}

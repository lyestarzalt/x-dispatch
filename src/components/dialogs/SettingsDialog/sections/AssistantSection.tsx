import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BookOpen,
  Calculator,
  Camera,
  ChevronDown,
  Clock,
  CloudRain,
  CloudSun,
  Copy,
  FileDown,
  FolderOpen,
  Fuel,
  Gauge,
  Layers,
  type LucideIcon,
  MapPin,
  Package,
  Plane,
  PlaneTakeoff,
  RadioTower,
  RefreshCw,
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
import { Button } from '@/components/ui/button';
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
} from '@/components/ui/code-block';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { clientConfigDisplayPath } from '@/lib/assistant/clientConfig';
import {
  ASSISTANT_CLIENTS,
  type AssistantClient,
  type AssistantClientId,
  assistantOneClick,
} from '@/lib/assistant/connect';
import { cn } from '@/lib/utils/helpers';
import {
  useAssistantAccessStatus,
  useConnectAssistantApp,
  useOpenAssistantConfigFolder,
  useResetAssistantToken,
  useSetAssistantEnabled,
} from '@/queries/useAssistantAccessQuery';
import {
  SettingsEmptyState,
  SettingsHeader,
  SettingsNote,
  SettingsRow,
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
  { key: 'fuel', icon: Calculator },
  { key: 'weather', icon: CloudRain },
  { key: 'time', icon: Clock },
  { key: 'launch', icon: PlaneTakeoff },
  { key: 'live', icon: Gauge },
  { key: 'online', icon: RadioTower },
  { key: 'logbook', icon: BookOpen },
  { key: 'addons', icon: Package },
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
  const [clientId, setClientId] = useState<AssistantClientId>('claude-desktop');
  const data = status.data;
  const openFolder = useOpenAssistantConfigFolder();
  const client = ASSISTANT_CLIENTS.find((entry) => entry.id === clientId) ?? ASSISTANT_CLIENTS[0]!;
  const configPath = clientConfigDisplayPath(client.id, window.appAPI.platform);
  const platform = window.appAPI.platform;
  const connectApp = useConnectAssistantApp();
  const [byHand, setByHand] = useState(false);

  const addToApp = (target: AssistantClient) => {
    const app = { app: target.label };
    connectApp.mutate(target.id, {
      onSuccess: (result) => {
        if (result === 'opened') toast.success(t('settings.assistant.confirmIn', app));
        else if (result === 'not_installed') toast.warning(t('settings.assistant.appMissing', app));
        else toast.error(t('settings.assistant.addFailed', app));
      },
      onError: () => toast.error(t('settings.assistant.addFailed', app)),
    });
  };

  return (
    <div className={cn('space-y-6', className)}>
      <SettingsHeader tab="assistant" description={t('settings.assistant.description')} />

      {remote ? (
        <SettingsEmptyState message={t('tablet.desktopOnly')} />
      ) : (
        <>
          <SettingsSectionBlock title={t('settings.assistant.accessSection')}>
            <SettingsToggleRow
              title={t('settings.assistant.enable')}
              description={t('settings.assistant.enableDesc')}
              checked={data?.enabled ?? false}
              disabled={!data || setEnabled.isPending}
              onCheckedChange={(checked) => setEnabled.mutate(checked)}
            />
            <SettingsNote>{t('settings.assistant.dataNote')}</SettingsNote>
            {data?.error && (
              <div className="border-destructive/40 bg-destructive/5 rounded-lg border p-3">
                <p className="text-destructive text-sm">
                  {t('settings.assistant.startError', { port: data.port, error: data.error })}
                </p>
              </div>
            )}
          </SettingsSectionBlock>

          {data?.running && (
            <>
              <SettingsSectionBlock
                title={t('settings.assistant.connectSection')}
                description={t('settings.assistant.connectDesc')}
              >
                {ASSISTANT_CLIENTS.map((entry) =>
                  assistantOneClick(entry.id, platform) ? (
                    <SettingsRow key={entry.id} title={entry.label}>
                      <Button
                        size="sm"
                        className="shrink-0"
                        disabled={connectApp.isPending}
                        onClick={() => addToApp(entry)}
                      >
                        {t('common.add')}
                      </Button>
                    </SettingsRow>
                  ) : entry.id === 'claude-code' ? (
                    <SettingsRow
                      key={entry.id}
                      title={entry.label}
                      description={t('settings.assistant.commandDesc')}
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={async () => {
                          await copyText(entry.snippet(data));
                          toast.success(t('settings.assistant.commandCopied'));
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        {t('settings.assistant.copyCommand')}
                      </Button>
                    </SettingsRow>
                  ) : null
                )}

                <Collapsible open={byHand} onOpenChange={setByHand}>
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" size="sm" className="-mx-2 justify-start px-2">
                      <ChevronDown
                        className={cn('h-4 w-4 transition-transform', !byHand && '-rotate-90')}
                      />
                      {t('settings.assistant.byHand')}
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-3 pt-2">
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
                      <SettingsNote>{t('settings.assistant.needsNode')}</SettingsNote>
                    )}
                    {client.id === 'lm-studio' && (
                      <SettingsNote>{t('settings.assistant.localModels')}</SettingsNote>
                    )}
                  </CollapsibleContent>
                </Collapsible>

                <SettingsRow
                  title={t('settings.assistant.key')}
                  description={
                    <span className="block truncate font-mono" title={data.token}>
                      {data.token}
                    </span>
                  }
                >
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
                </SettingsRow>
              </SettingsSectionBlock>
            </>
          )}

          {data?.running && (
            <>
              <SettingsSectionBlock
                title={t('settings.assistant.connectedSection')}
                count={data.clients.length}
              >
                {data.clients.length === 0 ? (
                  <SettingsEmptyState message={t('settings.assistant.noClients')} />
                ) : (
                  <ul className="space-y-2">
                    {data.clients.map((entry) => (
                      <li
                        key={entry.name}
                        className="flex items-center gap-3 rounded-lg border p-3"
                      >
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

          <SettingsSectionBlock title={t('settings.assistant.canSection')}>
            <ul className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
              {CAPABILITIES.map(({ key, icon: Icon }) => (
                <li key={key} className="flex min-w-0 items-center gap-2 text-sm">
                  <Icon className="text-muted-foreground h-4 w-4 shrink-0" />
                  <span className="min-w-0 truncate">{t(`settings.assistant.can.${key}`)}</span>
                </li>
              ))}
            </ul>
            <SettingsNote>{t('settings.assistant.cannot')}</SettingsNote>
          </SettingsSectionBlock>
        </>
      )}
    </div>
  );
}

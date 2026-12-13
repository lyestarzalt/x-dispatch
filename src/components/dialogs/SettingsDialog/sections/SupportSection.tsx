import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as Sentry from '@sentry/react';
import { Copy, Send } from 'lucide-react';
import { toast } from 'sonner';
import { DiscordSymbol, KofiMark } from '@/components/icons/BrandMarks';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { DISCORD_INVITE, SUPPORT_PAGE } from '@/config/links';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { cn } from '@/lib/utils/helpers';
import { toastError } from '@/lib/utils/toastError';
import {
  trackEvent,
  useAnalyticsConsent,
  useCrashReportId,
  useSetAnalyticsConsent,
} from '@/queries';
import { useSettingsStore } from '@/stores/settingsStore';
import {
  SettingsHeader,
  SettingsLinkRow,
  SettingsNote,
  SettingsRow,
  SettingsSectionBlock,
  SettingsToggleRow,
} from '../primitives';
import type { SettingsSectionProps } from '../types';

const trackDonateClick = () => trackEvent('donate_clicked', { source: 'settings_support' });

export default function SupportSection({ className }: SettingsSectionProps) {
  const { t } = useTranslation();

  // Feedback form state
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [isSending, setIsSending] = useState(false);

  // Crash reports setting (persisted in main process config)
  const [sendCrashReports, setSendCrashReports] = useState(false);
  const isRemoteClient = useIsRemoteClient();
  const [isLoadingCrashReports, setIsLoadingCrashReports] = useState(true);

  useEffect(() => {
    window.appAPI.getSendCrashReports().then((enabled) => {
      setSendCrashReports(enabled);
      setIsLoadingCrashReports(false);
    });
  }, []);

  const discord = useSettingsStore((s) => s.discord);
  const updateDiscordSettings = useSettingsStore((s) => s.updateDiscordSettings);

  const analyticsConsent = useAnalyticsConsent();
  const setAnalyticsConsent = useSetAnalyticsConsent();
  const crashReportId = useCrashReportId(sendCrashReports && !isLoadingCrashReports);

  const handleCrashReportsChange = async (enabled: boolean) => {
    setSendCrashReports(enabled);
    await window.appAPI.setSendCrashReports(enabled);
    // Turning reports off deletes the ID and turning them on creates a new one.
    await crashReportId.refetch();
  };

  const copyCrashReportId = async () => {
    if (!crashReportId.data) return;
    await window.appAPI.clipboardWrite(crashReportId.data);
    toast.success(t('settings.support.crashReportIdCopied'));
  };

  const handleSubmitFeedback = async () => {
    if (!message.trim()) return;
    setIsSending(true);
    try {
      Sentry.captureFeedback({
        message: message.trim(),
        ...(email.trim() && { email: email.trim() }),
      });
      toast.success(t('settings.support.sendSuccess'));
      setMessage('');
      setEmail('');
    } catch {
      toastError(
        'support_report',
        { action: 'send_support_report', cause: 'request_failed' },
        t('settings.support.sendError')
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className={cn('space-y-6', className)}>
      <SettingsHeader tab="support" description={t('settings.support.description')} />

      <SettingsSectionBlock
        title={t('settings.support.reportProblem')}
        description={t('settings.support.reportDescription')}
      >
        <div className="space-y-3">
          <Textarea
            value={message}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setMessage(e.target.value)}
            placeholder={t('settings.support.messagePlaceholder')}
            className="min-h-[100px] resize-none"
          />
          <div className="flex items-end gap-3">
            <div className="min-w-0 flex-1">
              <label className="xp-label mb-1.5 block">{t('settings.support.emailLabel')}</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('settings.support.emailPlaceholder')}
              />
            </div>
            <Button
              onClick={handleSubmitFeedback}
              disabled={!message.trim() || isSending}
              className="shrink-0 gap-2"
            >
              {isSending ? <Spinner className="size-4" /> : <Send className="h-4 w-4" />}
              {t('settings.support.sendReport')}
            </Button>
          </div>
        </div>
      </SettingsSectionBlock>

      <SettingsSectionBlock title={t('settings.support.community')}>
        <div className="space-y-1">
          <SettingsLinkRow label={t('settings.about.reportIssue')} href={SUPPORT_PAGE} />
          <SettingsLinkRow
            label={t('settings.support.discord')}
            href={DISCORD_INVITE}
            leadingIcon={<DiscordSymbol />}
          />
          <SettingsLinkRow
            label={t('settings.about.supportProject')}
            href="https://ko-fi.com/A0A21V3IZZ"
            leadingIcon={<KofiMark />}
            onOpen={trackDonateClick}
          />
        </div>
      </SettingsSectionBlock>

      {/* The Discord client is on the desktop; a tablet has nothing to show it through */}
      {!isRemoteClient && (
        <SettingsSectionBlock title={t('settings.support.discordStatus')}>
          <SettingsToggleRow
            title={t('settings.support.discordPresence')}
            description={t('settings.support.discordPresenceDescription')}
            checked={discord.presence}
            onCheckedChange={(presence) => updateDiscordSettings({ presence })}
          />
          <SettingsToggleRow
            title={t('settings.support.discordFlightDetails')}
            description={t('settings.support.discordFlightDetailsDescription')}
            checked={discord.presence && discord.flightDetails}
            onCheckedChange={(flightDetails) => updateDiscordSettings({ flightDetails })}
            disabled={!discord.presence}
          />
        </SettingsSectionBlock>
      )}

      <SettingsSectionBlock title={t('settings.support.privacy')}>
        <SettingsToggleRow
          title={t('settings.about.crashReports')}
          description={t('settings.about.crashReportsDescription')}
          checked={sendCrashReports}
          onCheckedChange={handleCrashReportsChange}
          disabled={isRemoteClient || isLoadingCrashReports}
        />
        <SettingsToggleRow
          title={t('settings.support.usageData')}
          description={t('settings.support.usageDataDescription')}
          checked={analyticsConsent.data?.consent === 'granted'}
          onCheckedChange={(enabled) => setAnalyticsConsent.mutate(enabled)}
          disabled={analyticsConsent.isLoading || setAnalyticsConsent.isPending}
        />
        {sendCrashReports && crashReportId.data && (
          <SettingsRow
            title={t('settings.support.crashReportId')}
            description={<span className="font-mono">{crashReportId.data}</span>}
          >
            <Button
              variant="outline"
              size="icon-sm"
              onClick={copyCrashReportId}
              tooltip={t('settings.support.copyCrashReportId')}
            >
              <Copy className="h-3.5 w-3.5" />
            </Button>
          </SettingsRow>
        )}
        {sendCrashReports && crashReportId.data && (
          <SettingsNote>{t('settings.support.crashReportIdDescription')}</SettingsNote>
        )}
      </SettingsSectionBlock>
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { SimbriefLogo } from '@/components/ui/SimbriefLogo';
import { Button } from '@/components/ui/button';
import { useIsRemoteClient } from '@/hooks/useIsRemoteClient';
import { usePlannerDispatchDraft } from '@/hooks/usePlannerDispatchDraft';
import { usePlanBuilderStore } from '@/stores/planBuilderStore';

/**
 * Turns the planner to its SimBrief pane. Nothing is sent from here: the pilot adds the
 * aircraft and load there and creates the OFP with that pane's button.
 */
export function SendToSimbriefButton({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  const isRemoteClient = useIsRemoteClient();
  const setSimbriefPane = usePlanBuilderStore((s) => s.setSimbriefPane);
  const draft = usePlannerDispatchDraft();

  // Creating an OFP needs the Navigraph sign-in, which lives on the PC.
  if (isRemoteClient) return null;

  return (
    <Button
      variant="outline"
      size="xs"
      className="shrink-0"
      aria-label={t('planBuilder.simbrief.tooltip')}
      onClick={() => setSimbriefPane(true)}
      disabled={!ready || !draft}
      tooltip={t('planBuilder.simbrief.tooltip')}
    >
      <SimbriefLogo size="xs" />
      <span className="truncate">{t('planBuilder.simbrief.send')}</span>
    </Button>
  );
}

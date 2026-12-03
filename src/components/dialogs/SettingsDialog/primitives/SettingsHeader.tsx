import { useTranslation } from 'react-i18next';
import { Separator } from '@/components/ui/separator';
import { type TabId, settingsTab } from '../tabs';

interface SettingsHeaderProps {
  /** The page's tab: its icon and label become the header. */
  tab: TabId;
  /** One line, ending with a full stop. */
  description: React.ReactNode;
}

/**
 * Page header that opens every settings tab: the tab's icon and label, one
 * line of description, and a trailing `<Separator />`. Sections do not add
 * their own Separator after it.
 */
export function SettingsHeader({ tab, description }: SettingsHeaderProps) {
  const { t } = useTranslation();
  const { icon: Icon, labelKey } = settingsTab(tab);
  return (
    <>
      <div>
        <h3 className="flex items-center gap-2 text-lg font-semibold">
          <Icon className="h-5 w-5" />
          {t(labelKey)}
        </h3>
        <p className="text-muted-foreground text-sm">{description}</p>
      </div>
      <Separator />
    </>
  );
}

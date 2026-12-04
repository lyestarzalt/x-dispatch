import { useId } from 'react';
import { Switch } from '@/components/ui/switch';
import { SettingsRow } from './SettingsRow';

interface SettingsToggleRowProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * A setting that is on or off. The switch is linked to the title via
 * `aria-labelledby` so screen readers announce the toggle's name.
 */
export function SettingsToggleRow({
  title,
  description,
  checked,
  onCheckedChange,
  disabled,
  className,
}: SettingsToggleRowProps) {
  const titleId = useId();
  return (
    <SettingsRow title={title} description={description} titleId={titleId} className={className}>
      <Switch
        aria-labelledby={titleId}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
      />
    </SettingsRow>
  );
}

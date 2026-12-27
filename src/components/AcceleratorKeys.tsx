import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { formatAccelerator } from '@/lib/nativeShell/menuSerialization';

/** A menu accelerator as the platform writes it, one key cap per key. */
export function AcceleratorKeys({ accelerator }: { accelerator: string }) {
  const parts = formatAccelerator(accelerator, window.appAPI.platform);
  return (
    <KbdGroup>
      {parts.map((part, i) => (
        <Kbd key={`${part}-${i}`}>{part}</Kbd>
      ))}
    </KbdGroup>
  );
}

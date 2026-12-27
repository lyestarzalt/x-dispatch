import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AddonManagerTab } from '@/lib/nativeShell/appUrl';
import { useAppStore } from '@/stores/appStore';
import { useSceneryCoverageStore } from '@/stores/sceneryCoverageStore';

/** The add-on manager tab these checks send the pilot to. */
const SCENERY_TAB: AddonManagerTab = 'scenery';

const LEGEND = [
  { key: 'mesh', swatch: 'bg-cat-amber/50 border-cat-amber' },
  { key: 'overlay', swatch: 'bg-cat-sky/50 border-cat-sky' },
  { key: 'airport', swatch: 'bg-cat-emerald/50 border-cat-emerald' },
  { key: 'overlapShort', swatch: 'border-cat-red border-2' },
] as const;

/** The key to the scenery coverage on the map, with the way back to the add-on list. */
export default function SceneryCoverageCard() {
  const { t } = useTranslation();
  const visible = useSceneryCoverageStore((s) => s.visible);
  const pack = useSceneryCoverageStore((s) => s.pack);
  const hide = useSceneryCoverageStore((s) => s.hide);
  const openAddonManager = useAppStore((s) => s.openAddonManager);
  if (!visible) return null;

  return (
    <div
      className="absolute top-20 left-1/2 z-10 w-72 -translate-x-1/2 select-none"
      role="region"
      aria-label={t('addonManager.coverage.title')}
    >
      <div className="border-border/50 bg-card/90 space-y-2 rounded-lg border px-3 py-2 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-foreground truncate text-sm">{t('addonManager.coverage.title')}</p>
            <p
              className="text-muted-foreground truncate font-mono text-xs"
              title={pack ?? undefined}
            >
              {pack ?? t('addonManager.coverage.allPacks')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={hide}
            className="text-muted-foreground hover:text-foreground shrink-0"
            tooltip={t('addonManager.coverage.hide')}
            aria-label={t('addonManager.coverage.hide')}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
          {LEGEND.map((item) => (
            <li key={item.key} className="flex min-w-0 items-center gap-2">
              <span className={`h-3 w-3 shrink-0 rounded-sm border ${item.swatch}`} />
              <span className="text-muted-foreground truncate text-xs">
                {t(`addonManager.coverage.kind.${item.key}`)}
              </span>
            </li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="xs"
          className="w-full"
          onClick={() => {
            hide();
            openAddonManager(SCENERY_TAB);
          }}
        >
          <span className="truncate">{t('addonManager.coverage.back')}</span>
        </Button>
      </div>
    </div>
  );
}

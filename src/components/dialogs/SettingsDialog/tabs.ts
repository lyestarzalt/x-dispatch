import {
  Bot,
  Boxes,
  CloudDownload,
  Database,
  GalleryHorizontal,
  Info,
  LifeBuoy,
  type LucideIcon,
  Monitor,
  Palette,
  PlaneLanding,
  PlaneTakeoff,
  Route,
  Ruler,
  ScrollText,
  Star,
  Tablet,
} from 'lucide-react';
import { XPlaneMark } from '@/components/icons/XPlaneMark';

export type TabId =
  | 'launcher'
  | 'xplane'
  | 'data'
  | 'appearance'
  | 'flight-strip'
  | 'units'
  | 'graphics'
  | 'flights'
  | 'planner'
  | 'airports'
  | 'simbrief'
  | 'companion-apps'
  | 'tablet'
  | 'assistant'
  | 'logs'
  | 'support'
  | 'about';

export interface TabConfig {
  id: TabId;
  icon: LucideIcon;
  labelKey: string;
}

/**
 * The sidebar, in order. Each page's header takes its icon and title from
 * here, so a page is always named as its tab.
 */
export const SETTINGS_TABS: readonly TabConfig[] = [
  { id: 'xplane', icon: XPlaneMark, labelKey: 'settings.tabs.xplane' },
  { id: 'launcher', icon: PlaneTakeoff, labelKey: 'settings.tabs.launcher' },
  { id: 'data', icon: Database, labelKey: 'settings.tabs.data' },
  { id: 'appearance', icon: Palette, labelKey: 'settings.tabs.appearance' },
  { id: 'flight-strip', icon: GalleryHorizontal, labelKey: 'settings.tabs.flightStrip' },
  { id: 'units', icon: Ruler, labelKey: 'settings.tabs.units' },
  { id: 'graphics', icon: Monitor, labelKey: 'settings.tabs.graphics' },
  { id: 'flights', icon: PlaneLanding, labelKey: 'settings.tabs.flights' },
  { id: 'planner', icon: Route, labelKey: 'settings.tabs.planner' },
  { id: 'airports', icon: Star, labelKey: 'settings.tabs.airports' },
  { id: 'simbrief', icon: CloudDownload, labelKey: 'settings.tabs.simbrief' },
  { id: 'companion-apps', icon: Boxes, labelKey: 'settings.tabs.companionApps' },
  { id: 'tablet', icon: Tablet, labelKey: 'settings.tabs.tablet' },
  { id: 'assistant', icon: Bot, labelKey: 'settings.tabs.assistant' },
  { id: 'logs', icon: ScrollText, labelKey: 'settings.tabs.logs' },
  { id: 'support', icon: LifeBuoy, labelKey: 'settings.tabs.support' },
  { id: 'about', icon: Info, labelKey: 'settings.tabs.about' },
];

export function settingsTab(id: TabId): TabConfig {
  return SETTINGS_TABS.find((tab) => tab.id === id)!;
}

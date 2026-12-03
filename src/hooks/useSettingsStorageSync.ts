import { useEffect } from 'react';
import { useSettingsStore } from '@/stores/settingsStore';

/**
 * Each window reads the settings once at load. The browser fires `storage` in every
 * other window of the app when one of them saves, so this window reloads its copy: the
 * detached flight strip follows units and strip fields set in the main window, and the
 * main window follows what the strip's own settings panel changes. Without it the window
 * that saves next would write its stale copy over the other's change.
 */
export function useSettingsStorageSync(): void {
  useEffect(() => {
    const { name } = useSettingsStore.persist.getOptions();
    const onStorage = (event: StorageEvent) => {
      if (event.key === name) void useSettingsStore.persist.rehydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
}

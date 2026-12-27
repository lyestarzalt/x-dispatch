import type { MenuItemConstructorOptions } from 'electron';
import type { NativeLabels } from './labels';

/** What Electron's `context-menu` event says about the place that was right-clicked. */
export interface TextContextTarget {
  isEditable: boolean;
  selectionText: string;
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
}

/**
 * The right-click menu for text: Cut, Copy, Paste and Select All in a field,
 * Copy on selected text. Empty anywhere else, so no menu opens there. The app's
 * own context menus (map, add-on lists) cancel the event and never get here.
 */
export function buildTextContextMenu(
  target: TextContextTarget,
  labels: Pick<NativeLabels['menu'], 'cut' | 'copy' | 'paste' | 'selectAll'>
): MenuItemConstructorOptions[] {
  const { editFlags } = target;
  if (target.isEditable) {
    return [
      { role: 'cut', label: labels.cut, enabled: editFlags.canCut },
      { role: 'copy', label: labels.copy, enabled: editFlags.canCopy },
      { role: 'paste', label: labels.paste, enabled: editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll', label: labels.selectAll, enabled: editFlags.canSelectAll },
    ];
  }
  if (target.selectionText.trim().length > 0) {
    return [{ role: 'copy', label: labels.copy, enabled: editFlags.canCopy }];
  }
  return [];
}

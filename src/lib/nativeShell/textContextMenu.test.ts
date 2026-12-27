import { describe, expect, it } from 'vitest';
import { DEFAULT_NATIVE_LABELS } from './labels';
import { type TextContextTarget, buildTextContextMenu } from './textContextMenu';

const labels = DEFAULT_NATIVE_LABELS.menu;
const flags = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
const target = (over: Partial<TextContextTarget>): TextContextTarget => ({
  isEditable: false,
  selectionText: '',
  editFlags: flags,
  ...over,
});

describe('buildTextContextMenu', () => {
  it('offers the editing commands in a text field, each under its translated label', () => {
    const menu = buildTextContextMenu(target({ isEditable: true }), { ...labels, cut: 'Couper' });
    expect(menu.map((i) => i.role ?? i.type)).toEqual([
      'cut',
      'copy',
      'paste',
      'separator',
      'selectAll',
    ]);
    expect(menu[0]!.label).toBe('Couper');
  });

  it('greys out what the field cannot do', () => {
    const menu = buildTextContextMenu(
      target({ isEditable: true, editFlags: { ...flags, canCut: false, canCopy: false } }),
      labels
    );
    expect(menu.filter((i) => i.enabled === false).map((i) => i.role)).toEqual(['cut', 'copy']);
  });

  it('offers Copy alone on selected text', () => {
    const menu = buildTextContextMenu(target({ selectionText: 'EDDM 261720Z' }), labels);
    expect(menu.map((i) => i.role)).toEqual(['copy']);
  });

  it('opens nothing where there is no field and no selection', () => {
    expect(buildTextContextMenu(target({ selectionText: '  ' }), labels)).toEqual([]);
  });
});

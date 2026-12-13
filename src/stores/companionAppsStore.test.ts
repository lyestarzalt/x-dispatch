import { beforeEach, describe, expect, it } from 'vitest';
import { migrateCompanionApps, useCompanionAppsStore } from './companionAppsStore';

describe('companionAppsStore', () => {
  beforeEach(() => {
    useCompanionAppsStore.setState({ tools: [] });
  });

  it('starts with an empty tools list', () => {
    expect(useCompanionAppsStore.getState().tools).toEqual([]);
  });

  describe('addTool', () => {
    it('adds a tool with a generated id', () => {
      useCompanionAppsStore.getState().addTool({
        name: 'XPME',
        exePath: '/Applications/XPME.app',
        autoLaunch: false,
        delayBeforeXPlaneSec: 10,
      });
      const tools = useCompanionAppsStore.getState().tools;
      expect(tools).toHaveLength(1);
      expect(tools[0]!.id).toBeTruthy();
      expect(tools[0]!.name).toBe('XPME');
      expect(tools[0]!.delayBeforeXPlaneSec).toBe(10);
    });

    it('preserves existing tools when adding', () => {
      const { addTool } = useCompanionAppsStore.getState();
      addTool({ name: 'A', exePath: '/a', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      addTool({ name: 'B', exePath: '/b', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      expect(useCompanionAppsStore.getState().tools).toHaveLength(2);
    });
  });

  describe('updateTool', () => {
    it('updates fields by id', () => {
      const { addTool, updateTool } = useCompanionAppsStore.getState();
      addTool({ name: 'X', exePath: '/x', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      const id = useCompanionAppsStore.getState().tools[0]!.id;
      updateTool(id, { autoLaunch: true, delayBeforeXPlaneSec: 5 });
      const updated = useCompanionAppsStore.getState().tools[0]!;
      expect(updated.autoLaunch).toBe(true);
      expect(updated.delayBeforeXPlaneSec).toBe(5);
      expect(updated.name).toBe('X'); // unchanged
    });

    it('does nothing if id not found', () => {
      const { addTool, updateTool } = useCompanionAppsStore.getState();
      addTool({ name: 'X', exePath: '/x', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      const before = useCompanionAppsStore.getState().tools[0]!;
      updateTool('non-existent', { autoLaunch: true });
      const after = useCompanionAppsStore.getState().tools[0]!;
      expect(after).toEqual(before);
    });
  });

  describe('removeTool', () => {
    it('removes a tool by id', () => {
      const { addTool, removeTool } = useCompanionAppsStore.getState();
      addTool({ name: 'X', exePath: '/x', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      const id = useCompanionAppsStore.getState().tools[0]!.id;
      removeTool(id);
      expect(useCompanionAppsStore.getState().tools).toEqual([]);
    });

    it('keeps other tools when removing one', () => {
      const { addTool, removeTool } = useCompanionAppsStore.getState();
      addTool({ name: 'A', exePath: '/a', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      addTool({ name: 'B', exePath: '/b', autoLaunch: false, delayBeforeXPlaneSec: 0 });
      const idA = useCompanionAppsStore.getState().tools[0]!.id;
      removeTool(idA);
      const remaining = useCompanionAppsStore.getState().tools;
      expect(remaining).toHaveLength(1);
      expect(remaining[0]!.name).toBe('B');
    });
  });
});

describe('migrateCompanionApps', () => {
  // XPME installs as "XPlane Map Enhancement"; up to 2.24 every suggestion spelled
  // it differently, and every launch of an entry saved from one said the file was missing.
  it('moves an XPME entry saved from the old macOS suggestion to the real bundle', () => {
    const migrated = migrateCompanionApps(
      {
        tools: [
          {
            id: 'a',
            name: 'X-Plane Map Enhancement',
            exePath: '/Applications/X-Plane Map Enhancement.app',
            autoLaunch: true,
            delayBeforeXPlaneSec: 10,
          },
        ],
      },
      1
    );
    expect(migrated.tools[0]!.exePath).toBe('/Applications/XPlane Map Enhancement.app');
  });

  it('moves an XPME entry saved from the old Windows suggestion to the real path', () => {
    const migrated = migrateCompanionApps(
      {
        tools: [
          {
            id: 'a',
            name: 'X-Plane Map Enhancement',
            exePath: 'C:\\Program Files\\XPlaneMapEnhancement\\XplaneMapEnhancement.exe',
            autoLaunch: true,
            delayBeforeXPlaneSec: 10,
          },
          {
            id: 'b',
            name: 'Other',
            exePath: 'D:\\Tools\\x.exe',
            autoLaunch: false,
            delayBeforeXPlaneSec: 0,
          },
        ],
      },
      1
    );
    expect(migrated.tools.map((t) => t.exePath)).toEqual([
      'C:\\Program Files\\XPlane Map Enhancement\\XPlane Map Enhancement.exe',
      'D:\\Tools\\x.exe',
    ]);
  });

  it('leaves a path the pilot chose alone', () => {
    const tools = [
      {
        id: 'a',
        name: 'XPME',
        exePath: 'E:\\XPME\\XplaneMapEnhancement.exe',
        autoLaunch: false,
        delayBeforeXPlaneSec: 10,
      },
    ];
    expect(migrateCompanionApps({ tools }, 1).tools).toEqual(tools);
  });
});

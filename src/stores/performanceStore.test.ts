import { beforeEach, describe, expect, it } from 'vitest';
import { builtinProfile } from '@/lib/performance/builtin';
import { usePerformanceStore } from './performanceStore';

const A320 = builtinProfile('A320')!.profile;

describe('performanceStore', () => {
  beforeEach(() => usePerformanceStore.setState({ profiles: {} }));

  it('keeps a profile under its upper-case type and replaces it on the next save', () => {
    usePerformanceStore.getState().saveProfile({ ...A320, aircraftType: ' a320 ' }, 1);
    expect(usePerformanceStore.getState().profiles.A320).toEqual({
      profile: { ...A320, aircraftType: 'A320' },
      updatedAt: 1,
    });
    usePerformanceStore.getState().saveProfile({ ...A320, name: 'Mine' }, 2);
    expect(usePerformanceStore.getState().profiles.A320?.profile.name).toBe('Mine');
    expect(Object.keys(usePerformanceStore.getState().profiles)).toEqual(['A320']);
  });

  it('removes a profile and ignores a type it does not hold', () => {
    usePerformanceStore.getState().saveProfile(A320, 1);
    const before = usePerformanceStore.getState().profiles;
    usePerformanceStore.getState().removeProfile('C172');
    expect(usePerformanceStore.getState().profiles).toBe(before);
    usePerformanceStore.getState().removeProfile('a320');
    expect(usePerformanceStore.getState().profiles).toEqual({});
  });
});

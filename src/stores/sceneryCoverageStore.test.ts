import { beforeEach, describe, expect, it } from 'vitest';
import { useSceneryCoverageStore } from './sceneryCoverageStore';

beforeEach(() => useSceneryCoverageStore.getState().hide());

describe('sceneryCoverageStore', () => {
  it('picks a tile on the first click and lets go of it on the second', () => {
    const { togglePicked } = useSceneryCoverageStore.getState();
    togglePicked('+47+008');
    togglePicked('+47+009');
    togglePicked('+47+008');
    expect(useSceneryCoverageStore.getState().picked).toEqual(['+47+009']);
  });

  it('forgets the picked tiles when the coverage is hidden or shown anew', () => {
    const store = useSceneryCoverageStore.getState();
    store.show();
    store.setPicking(true);
    store.togglePicked('+47+008');
    store.show('Ortho A');
    expect(useSceneryCoverageStore.getState()).toMatchObject({
      pack: 'Ortho A',
      picking: false,
      picked: [],
    });
  });
});

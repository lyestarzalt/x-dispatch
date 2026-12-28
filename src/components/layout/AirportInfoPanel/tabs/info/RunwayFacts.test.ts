import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RunwayFacts } from './RunwayFacts';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { value?: string }) =>
      options?.value ? `${key}:${options.value}` : key,
  }),
}));

describe('RunwayFacts', () => {
  it('lists the course and the slope, and says where the slope comes from', () => {
    const html = renderToStaticMarkup(
      createElement(RunwayFacts, {
        courseDisplay: '090°M',
        slope: { percent: 0.052, published: false },
      })
    );
    expect(html).toContain('airportInfo.runwayCourse');
    expect(html).toContain('090°M');
    expect(html).toContain('airportInfo.runwaySlope.label');
    expect(html).toContain('airportInfo.runwaySlope.value:+0.1');
    expect(html).toContain('airportInfo.runwaySlope.computed');
  });

  it('leaves the slope row out when the navigation data has no slope', () => {
    const html = renderToStaticMarkup(
      createElement(RunwayFacts, { courseDisplay: '270°M', slope: null })
    );
    expect(html).toContain('270°M');
    expect(html).not.toContain('runwaySlope');
  });
});

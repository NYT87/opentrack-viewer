import { describe, expect, it } from 'vitest';
import type { ComparisonRow, LapChannels } from './compare';
import { GG_ENVELOPE_BINS, ggEnvelope, ggPoints, ggRange, ggSummary } from './gg';

const rows = (reference: LapChannels[], compared: LapChannels[] = []): ComparisonRow[] =>
  reference.map((channels, m) => ({ meters: m, referenceSeconds: m, comparedSeconds: m, deltaSeconds: 0, reference: channels, compared: compared[m] ?? {} }));

describe('the G-G diagram\'s data (AV-1402, TD-120)', () => {
  const lap = rows([
    { lateralG: 0.5, longitudinalG: 0.2, speed: 30 },
    { lateralG: -1.2, longitudinalG: -0.9 },
    { lateralG: 0.1 },
    { lateralG: 0, longitudinalG: 0.8, speed: 20 },
  ]);

  it('takes the rows with both G readings, in the lap\'s order, with the speed where there is one', () => {
    expect(ggPoints(lap, 'reference')).toEqual([
      { lateral: 0.5, longitudinal: 0.2, meters: 0, speed: 30 },
      { lateral: -1.2, longitudinal: -0.9, meters: 1 },
      { lateral: 0, longitudinal: 0.8, meters: 3, speed: 20 },
    ]);
    expect(ggPoints(lap, 'compared')).toEqual([]);
  });

  it('ranges to the next whole g above the largest combined G, and at least 1', () => {
    expect(ggRange([])).toBe(1);
    expect(ggRange([{ lateral: 0.3, longitudinal: 0.2 }])).toBe(1);
    // hypot(1.2, 0.9) = 1.5: the range is 2.
    expect(ggRange(ggPoints(lap, 'reference'))).toBe(2);
    // Exactly 2 g is not above 2.
    expect(ggRange([{ lateral: 2, longitudinal: 0 }])).toBe(3);
    expect(ggRange([{ lateral: 0.99, longitudinal: 0 }])).toBe(1);
  });

  it('keeps the largest G in each direction as the outline, in order round the circle, and nothing where there is none', () => {
    const points = ggPoints(
      rows([
        { lateralG: 0.5, longitudinalG: 0.01 },
        { lateralG: 1.1, longitudinalG: 0.02 },
        { lateralG: 0.01, longitudinalG: 1.3 },
        { lateralG: -0.9, longitudinalG: -0.02 },
        { lateralG: 0, longitudinalG: 0 },
      ]),
      'reference',
    );
    const outline = ggEnvelope(points);
    // Right (the 1.1 beats the 0.5 in the same direction), forwards, left; the zero point has no direction.
    expect(outline).toEqual([
      { lateral: 1.1, longitudinal: 0.02 },
      { lateral: 0.01, longitudinal: 1.3 },
      { lateral: -0.9, longitudinal: -0.02 },
    ]);
    expect(outline.length).toBeLessThanOrEqual(GG_ENVELOPE_BINS);
    expect(ggEnvelope([])).toEqual([]);
    // With 8 bins the three still fall in their own eighths.
    expect(ggEnvelope(points, 8)).toHaveLength(3);
  });

  it('summarises the largest braking, acceleration and cornering G', () => {
    expect(ggSummary(ggPoints(lap, 'reference'))).toEqual({ braking: 0.9, acceleration: 0.8, cornering: 1.2 });
    expect(ggSummary([])).toEqual({ braking: 0, acceleration: 0, cornering: 0 });
  });
});

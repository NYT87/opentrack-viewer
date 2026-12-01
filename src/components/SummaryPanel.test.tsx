import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { SummaryPanel } from './SummaryPanel';
import { makeActivity } from '../test/helpers/activity';
import { resolvePerformanceMetric } from '../domain/performance';
import type { ActivitySport } from '../domain/activity';

/**
 * The value under a caption. The primary metric is captioned "(moving)" when it
 * is averaged over moving time (TD-058); these tests are about which metric
 * leads and how it reads, so that qualifier is accepted where it applies.
 */
const statValue = (label: string): string => {
  const pattern = new RegExp(`^${label.replace(/[()]/g, '\\$&')}( \\(moving\\))?$`);
  const term = screen.getByText(pattern);
  const definition = term.parentElement?.querySelector('dd');
  return definition?.textContent ?? '';
};

describe('SummaryPanel (AV-404)', () => {
  it('shows distance, duration, elevation and time bounds', () => {
    render(
      <SummaryPanel
        activity={makeActivity([
          { lat: 0, lon: 0.0001, elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
          { lat: 1, lon: 0.0001, elevationMeters: 60, time: new Date('2024-01-01T11:00:00Z') },
        ])}
      />,
    );

    expect(statValue('Distance')).toMatch(/km$/);
    expect(statValue('Duration')).toBe('1:00:00');
    expect(statValue('Elevation gain')).toBe('50 m');
    // The point count describes the file, so it sits on the source line (TD-057).
    expect(screen.getByText(/· 2 points$/)).toHaveClass('summary__source');
    expect(screen.queryByText('Points')).not.toBeInTheDocument();
  });

  it('explains missing values instead of showing a bare dash', () => {
    render(<SummaryPanel activity={makeActivity([{ lat: 51.5, lon: -0.1 }, { lat: 51.6, lon: -0.2 }])} />);

    expect(statValue('Duration')).toContain('No timestamps');
    expect(statValue('Elevation gain')).toContain('No elevation data');
  });

  it('marks distance as unavailable without GPS', () => {
    render(
      <SummaryPanel
        activity={makeActivity([
          { heartRateBpm: 100, time: new Date('2024-01-01T10:00:00Z') },
          { heartRateBpm: 150, time: new Date('2024-01-01T10:30:00Z') },
        ])}
      />,
    );

    expect(statValue('Distance')).toContain('No GPS data');
  });

  it('shows sensor summaries only when the stream exists', () => {
    const withHeartRate = makeActivity([
      { lat: 0, lon: 0.0001, heartRateBpm: 100 },
      { lat: 1, lon: 0.0001, heartRateBpm: 140 },
    ]);
    const { rerender } = render(<SummaryPanel activity={withHeartRate} />);
    expect(statValue('Avg heart rate')).toBe('120 bpm');

    rerender(<SummaryPanel activity={makeActivity([{ lat: 0, lon: 0.0001 }, { lat: 1, lon: 0.0001 }])} />);
    expect(screen.queryByText('Avg heart rate')).not.toBeInTheDocument();
  });

  it('shows average speed, and in the chosen units', () => {
    const activity = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      // ~111 km in one hour: 111 km/h, which is 69 mph.
      { lat: 1, lon: 0.0001, time: new Date('2024-01-01T11:00:00Z') },
    ]);

    const metric = render(<SummaryPanel activity={activity} />);
    expect(statValue('Avg speed')).toMatch(/^111\.\d km\/h$/);
    metric.unmount();

    render(<SummaryPanel activity={activity} units="imperial" />);
    expect(statValue('Avg speed')).toMatch(/^69\.\d mph$/);
  });

  describe('sport-aware primary metric', () => {
    /** A kilometre in five minutes: 5:00 /km, which is 12 km/h. */
    const oneKilometreInFiveMinutes = (sport?: ActivitySport) => {
      const activity = makeActivity([
        { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
        // 0.0089932 degrees of latitude is ~1000 m.
        { lat: 0.0089932, lon: 0.0001, time: new Date('2024-01-01T10:05:00Z') },
      ]);
      return { ...activity, metadata: { ...activity.metadata, sport } };
    };

    it('shows average pace for a run, never average speed', () => {
      render(<SummaryPanel activity={oneKilometreInFiveMinutes('running')} />);

      expect(statValue('Avg pace')).toMatch(/^5:0\d \/km$/);
      expect(screen.queryByText('Avg speed')).not.toBeInTheDocument();
    });

    it('shows average speed for a ride, never average pace', () => {
      render(<SummaryPanel activity={oneKilometreInFiveMinutes('cycling')} />);

      expect(statValue('Avg speed')).toMatch(/^12\.\d km\/h$/);
      expect(screen.queryByText('Avg pace')).not.toBeInTheDocument();
    });

    it('falls back to average speed when the file never said what the sport was', () => {
      render(<SummaryPanel activity={oneKilometreInFiveMinutes(undefined)} />);

      expect(statValue('Avg speed')).toMatch(/^12\.\d km\/h$/);
      expect(screen.queryByText('Avg pace')).not.toBeInTheDocument();
    });

    it('shows a run pace per mile in imperial', () => {
      render(<SummaryPanel activity={oneKilometreInFiveMinutes('running')} units="imperial" />);

      // 5:00 /km is a little over 8 minutes per mile.
      expect(statValue('Avg pace')).toMatch(/^8:0\d \/mi$/);
    });

    it('explains a run that covered no ground, rather than blaming missing data', () => {
      // Both streams are present and usable; the runner simply never moved.
      const onTheSpot = makeActivity([
        { lat: 51.5, lon: -0.1, time: new Date('2024-01-01T10:00:00Z') },
        { lat: 51.5, lon: -0.1, time: new Date('2024-01-01T10:10:00Z') },
      ]);
      render(
        <SummaryPanel
          activity={{ ...onTheSpot, metadata: { ...onTheSpot.metadata, sport: 'running' } }}
        />,
      );

      expect(statValue('Avg pace')).toContain('No distance covered');
      expect(statValue('Avg pace')).not.toContain('Needs distance and timestamps');
      // The data it does have is still reported.
      expect(statValue('Duration')).toBe('10:00');
    });

    it('shows a stationary ride zero speed, which is a real answer', () => {
      const onTheSpot = makeActivity([
        { lat: 51.5, lon: -0.1, time: new Date('2024-01-01T10:00:00Z') },
        { lat: 51.5, lon: -0.1, time: new Date('2024-01-01T10:10:00Z') },
      ]);
      render(
        <SummaryPanel
          activity={{ ...onTheSpot, metadata: { ...onTheSpot.metadata, sport: 'cycling' } }}
        />,
      );

      expect(statValue('Avg speed')).toBe('0.0 km/h');
    });

    it('explains a missing average pace rather than showing a bare dash', () => {
      const noTime = makeActivity([{ lat: 51.5, lon: -0.1 }, { lat: 51.6, lon: -0.2 }]);
      render(
        <SummaryPanel
          activity={{ ...noTime, metadata: { ...noTime.metadata, sport: 'running' } }}
        />,
      );

      expect(statValue('Avg pace')).toContain('Needs distance and timestamps');
    });
  });

  it('explains a missing average speed rather than showing a bare dash', () => {
    render(<SummaryPanel activity={makeActivity([{ lat: 51.5, lon: -0.1 }, { lat: 51.6, lon: -0.2 }])} />);

    expect(statValue('Avg speed')).toContain('Needs distance and timestamps');
  });

  it('uses imperial units when requested', () => {
    render(
      <SummaryPanel
        units="imperial"
        activity={makeActivity([
          { lat: 0, lon: 0.0001, elevationMeters: 0 },
          { lat: 1, lon: 0.0001, elevationMeters: 304.8 },
        ])}
      />,
    );

    expect(statValue('Distance')).toMatch(/mi$/);
    expect(statValue('Elevation gain')).toBe('1000 ft');
  });

  it('does not expose parser internals', () => {
    const activity = makeActivity([{ lat: 0, lon: 0.0001 }, { lat: 1, lon: 0.0001 }]);
    const { container } = render(<SummaryPanel activity={activity} />);

    expect(within(container).queryByText(/parserVersion/i)).not.toBeInTheDocument();
    expect(container.textContent).not.toContain('test-activity');
  });
});

describe('the chosen metric in the overview (AV-908)', () => {
  /** A kilometre in five minutes: 5:00 /km, which is 12 km/h. */
  const videoActivity = () => {
    const activity = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.0089932, lon: 0.0001, time: new Date('2024-01-01T10:05:00Z') },
    ]);
    return { ...activity, metadata: { ...activity.metadata, sport: 'unknown' as ActivitySport } };
  };

  it('shows speed by default for a file that never said what it was', () => {
    render(<SummaryPanel activity={videoActivity()} />);

    expect(statValue('Avg speed')).toMatch(/^12\.\d km\/h$/);
  });

  it('shows pace instead when the reader asks for it', () => {
    render(<SummaryPanel activity={videoActivity()} metric="pace" />);

    expect(statValue('Avg pace')).toMatch(/^5:0\d \/km$/);
    expect(screen.queryByText('Avg speed')).not.toBeInTheDocument();
  });

  it('formats the chosen metric in the active unit system', () => {
    render(<SummaryPanel activity={videoActivity()} metric="pace" units="imperial" />);

    expect(statValue('Avg pace')).toMatch(/^8:0\d \/mi$/);
  });

  it('formats speed in the active unit system too', () => {
    render(<SummaryPanel activity={videoActivity()} units="imperial" />);

    expect(statValue('Avg speed')).toMatch(/^7\.\d mph$/);
  });

  it('ignores the choice for a run, which already reads in pace', () => {
    const run = makeActivity([
      { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.0089932, lon: 0.0001, time: new Date('2024-01-01T10:05:00Z') },
    ]);
    run.metadata.sport = 'running';

    // The preference is a session setting carried between files; a run must
    // not silently adopt one made while looking at a video. The panel is given
    // a resolved metric, so this goes through the resolution that guards it.
    render(<SummaryPanel activity={run} metric={resolvePerformanceMetric(run, 'speed')} />);

    expect(statValue('Avg pace')).toMatch(/^5:0\d \/km$/);
    expect(screen.queryByText('Avg speed')).not.toBeInTheDocument();
  });
});

describe('the overview leads with three figures (TD-057)', () => {
  it('sets distance, duration and the sport\'s primary metric apart, ahead of the rest', () => {
    const run = makeActivity([
      { lat: 0, lon: 0.0001, elevationMeters: 10, time: new Date('2024-01-01T10:00:00Z') },
      { lat: 0.01, lon: 0.0001, elevationMeters: 20, time: new Date('2024-01-01T10:05:00Z') },
    ]);
    run.metadata.sport = 'running';
    const { container } = render(<SummaryPanel activity={run} metric={resolvePerformanceMetric(run)} />);

    const lead = container.querySelector('.summary__grid--lead')!;
    expect(within(lead as HTMLElement).getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Distance',
      'Duration',
      'Avg pace (moving)',
    ]);
    // Each appears once: led, not repeated in the grid below.
    expect(screen.getAllByText('Distance')).toHaveLength(1);
    expect(screen.getByText('Elevation gain')).toBeInTheDocument();
  });

  it('leads with the figures an indoor session has, not with dashes', () => {
    const indoor = makeActivity([
      { elevationMeters: 10, heartRateBpm: 120, time: new Date('2024-01-01T10:00:00Z') },
      { elevationMeters: 30, heartRateBpm: 140, time: new Date('2024-01-01T10:02:00Z') },
    ]);
    const { container } = render(<SummaryPanel activity={indoor} />);
    const lead = container.querySelector('.summary__grid--lead') as HTMLElement;
    const terms = within(lead).getAllByRole('term').map((term) => term.textContent);
    expect(terms[0]).toBe('Duration');
    expect(terms).not.toContain('Distance');
    expect(within(lead).queryByText('—')).not.toBeInTheDocument();
    // Distance still says why it is missing, in the grid below.
    expect(screen.getByText('Distance')).toBeInTheDocument();
  });
});

describe('the average leads over moving time, the elapsed one follows (TD-058)', () => {
  // Two minutes moving, then five standing still at the same place.
  const withStop = makeActivity([
    { lat: 0, lon: 0.0001, time: new Date('2024-01-01T10:00:00Z') },
    { lat: 0.0045, lon: 0.0001, time: new Date('2024-01-01T10:02:00Z') },
    { lat: 0.0045, lon: 0.0001, time: new Date('2024-01-01T10:07:00Z') },
  ]);
  withStop.metadata.sport = 'running';

  it('labels each, and the moving one is the faster', () => {
    render(<SummaryPanel activity={withStop} metric={resolvePerformanceMetric(withStop)} />);
    const moving = statValue('Avg pace (moving)');
    const elapsed = screen.getByText('Avg pace (elapsed)').parentElement!.querySelector('dd')!.textContent!;
    const seconds = (pace: string) => {
      const [m, s] = pace.split(' ')[0]!.split(':').map(Number);
      return m! * 60 + s!;
    };
    expect(seconds(moving)).toBeLessThan(seconds(elapsed));
    // About 500 m in the two minutes of moving: 4:00 a kilometre.
    expect(moving).toMatch(/^4:0\d \/km$/);
  });
});

describe('the sport chooser (AV-1301)', () => {
  const track = [{ lat: 0, lon: 0.0001 }, { lat: 1, lon: 0.0001 }];

  it('is a labelled select offering every sport, with the unstated one as "Not stated"', () => {
    render(<SummaryPanel activity={makeActivity(track)} onSportChange={() => undefined} />);
    const select = screen.getByRole('combobox', { name: 'Sport' });
    expect(select).toHaveValue('unknown');
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Running', 'Cycling', 'Hiking', 'Walking', 'Swimming', 'Skiing', 'Rowing', 'Motorsport', 'Other', 'Not stated',
    ]);
    // Said where a screen reader reads it with the control.
    expect(select).toHaveAccessibleDescription(/unchanged/);
  });

  it('shows the activity\'s own sport and reports a choice', async () => {
    const onSportChange = vi.fn();
    const activity = makeActivity(track);
    activity.metadata.sport = 'cycling';
    render(<SummaryPanel activity={activity} onSportChange={onSportChange} />);
    const select = screen.getByRole('combobox', { name: 'Sport' });
    expect(select).toHaveValue('cycling');
    await userEvent.selectOptions(select, 'Motorsport');
    expect(onSportChange).toHaveBeenCalledWith('motorsport');
  });

  it('is absent where nothing can change the sport', () => {
    render(<SummaryPanel activity={makeActivity(track)} />);
    expect(screen.queryByRole('combobox', { name: 'Sport' })).not.toBeInTheDocument();
  });
});

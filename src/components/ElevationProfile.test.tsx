import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ElevationProfile } from './ElevationProfile';
import { makeActivity } from '../test/helpers/activity';

const line = (elevations: (number | undefined)[]) =>
  makeActivity(elevations.map((e, i) => ({ lat: 51.5 + i * 0.001, lon: 0, ...(e === undefined ? {} : { elevationMeters: e }) })));
const empty = 'These lines have no elevation';

describe('ElevationProfile (AV-1503)', () => {
  it('charts a known line and gives its figures as a list and as one sentence', () => {
    render(<ElevationProfile activity={line([100, 130, 120, 160, 140])} emptyText={empty} />);
    expect(screen.getByTestId('elevation-chart-svg')).toBeInTheDocument();
    const grid = screen.getByRole('region', { name: 'Elevation profile' });
    const fig = (label: string) => within(grid).getByText(label).nextSibling!.textContent;
    expect(fig('Distance')).toBe('445 m');
    expect(fig('Climb')).toBe('70 m');
    expect(fig('Descent')).toBe('30 m');
    expect(fig('Highest')).toBe('160 m');
    expect(fig('Lowest')).toBe('100 m');
    expect(grid).toHaveTextContent('Elevation profile: distance 445 m, climb 70 m, descent 30 m, highest 160 m, lowest 100 m.');
  });

  it('writes the figures in the reader\'s units', () => {
    render(<ElevationProfile activity={line([100, 130])} units="imperial" emptyText={empty} />);
    expect(screen.getByText('Highest').nextSibling).toHaveTextContent('427 ft');
  });

  it('says there is no elevation, rather than drawing a flat line, for none or all zeros', () => {
    const { rerender } = render(<ElevationProfile activity={line([undefined, undefined, undefined])} emptyText={empty} />);
    expect(screen.getByText(empty)).toBeInTheDocument();
    expect(screen.queryByTestId('elevation-chart-svg')).not.toBeInTheDocument();
    rerender(<ElevationProfile activity={line([0, 0, 0])} emptyText={empty} />);
    expect(screen.getByText(empty)).toBeInTheDocument();
    expect(screen.queryByTestId('elevation-chart-svg')).not.toBeInTheDocument();
  });

  it('charts what is there when only some points have an altitude', () => {
    render(<ElevationProfile activity={line([100, undefined, 120, 0])} emptyText={empty} />);
    expect(screen.getByTestId('elevation-chart-svg')).toBeInTheDocument();
    expect(screen.getByText('Lowest').nextSibling).toHaveTextContent('0 m');
  });

  it('breaks the line at a point with no altitude, and drops a cursor from another track', () => {
    const { container, rerender } = render(<ElevationProfile activity={line([100, 110, undefined, 120, 130])} emptyText={empty} />);
    expect(container.querySelector('.chart__line')?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
    const slider = screen.getByRole('slider', { name: 'Elevation chart' });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider.getAttribute('aria-valuetext')).toMatch(/elevation 130 m/);
    rerender(<ElevationProfile activity={line([100, 110, undefined, 120, 130])} emptyText={empty} />);
    expect(screen.getByRole('slider', { name: 'Elevation chart' }).getAttribute('aria-valuetext')).toBe('No point selected');
  });

  it('reports the point under the keyboard cursor, and none when the chart is left', () => {
    const onHoverPoint = vi.fn();
    render(<ElevationProfile activity={line([100, 130, 120, 160, 140])} emptyText={empty} onHoverPoint={onHoverPoint} />);
    const slider = screen.getByRole('slider', { name: 'Elevation chart' });
    slider.focus();
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(onHoverPoint).toHaveBeenCalledWith(expect.any(Number));
    fireEvent.mouseLeave(slider);
    expect(onHoverPoint).toHaveBeenLastCalledWith(undefined);
  });
});

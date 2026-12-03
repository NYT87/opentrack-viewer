import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BarEditor, GForceEditor, LapDeltaEditor, LapTimerEditor } from './MomentEditors';
import { RouteInsetEditor } from './RouteInsetEditor';
import type { OverlayComponent } from '../overlay/template';

/** AV-1304 (TD-112). The editors of the motorsport settings: what they write into the component, and what they leave out. */
const base: OverlayComponent = { id: 'c', type: 'gauge', visible: true, rect: { x: 0, y: 0, width: 0.1, height: 0.1 }, unitMode: 'auto', style: {} };

/** Holds the component the editor patches, and shows it, so a test reads what was written. */
function Host({ editor }: { editor: (props: { id: string; component: OverlayComponent; onChange: (change: (c: OverlayComponent) => OverlayComponent) => void }) => React.ReactNode }) {
  const [component, setComponent] = useState(base);
  return (
    <>
      {editor({ id: 'e', component, onChange: (change) => setComponent(change) })}
      <output data-testid="component">{JSON.stringify(component)}</output>
    </>
  );
}
const written = () => JSON.parse(screen.getByTestId('component').textContent!) as OverlayComponent;

describe('the motorsport editors (AV-1304)', () => {
  it('stands a bar up and takes its value off, and goes back to no setting when both are as they were', async () => {
    render(<Host editor={(props) => <BarEditor {...props} />} />);
    await userEvent.selectOptions(screen.getByLabelText('Bar'), 'vertical');
    expect(written().bar).toEqual({ orientation: 'vertical', showValue: true });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Write the value' }));
    expect(written().bar).toEqual({ orientation: 'vertical', showValue: false });
    await userEvent.selectOptions(screen.getByLabelText('Bar'), 'horizontal');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Write the value' }));
    expect(written()).not.toHaveProperty('bar');
  });

  it('keeps the G plot’s range and trail to their limits', () => {
    render(<Host editor={(props) => <GForceEditor {...props} smoothingField={null} />} />);
    fireEvent.change(screen.getByLabelText('Range (g)'), { target: { value: '9' } });
    expect(written().gForce).toMatchObject({ range: 5 });
    fireEvent.change(screen.getByLabelText('Trail (seconds)'), { target: { value: '-3' } });
    expect(written().gForce).toMatchObject({ trailSeconds: 0 });
  });

  it('writes the delta bar’s range inside its limits, the predicted time and the colours', async () => {
    render(<Host editor={(props) => <LapDeltaEditor {...props} />} />);
    fireEvent.change(screen.getByLabelText('Range (seconds)'), { target: { value: '0.1' } });
    expect(written().lapDelta).toMatchObject({ range: 0.5 });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Write the predicted lap time' }));
    expect(written().lapDelta).toMatchObject({ showPredicted: true });
    fireEvent.change(screen.getByLabelText('Ahead colour'), { target: { value: '#112233' } });
    expect(written().lapDelta).toMatchObject({ aheadColor: '#112233' });
  });

  it('hides the last lap and the best lap on the timer, one at a time', async () => {
    render(<Host editor={(props) => <LapTimerEditor {...props} />} />);
    const [last, best] = screen.getAllByRole('checkbox');
    await userEvent.click(last!);
    expect(written().lapTimer).toEqual({ showLast: false, showBest: true });
    await userEvent.click(best!);
    expect(written().lapTimer).toEqual({ showLast: false, showBest: false });
  });
});

describe('the route inset’s ghost (AV-1305, TD-113)', () => {
  const inset: OverlayComponent = { ...base, type: 'routeInset' };
  const frame = { width: 1920, height: 1080 };

  it('writes the ghost of the best lap when ticked and removes it when cleared', async () => {
    render(<Host editor={(props) => <RouteInsetEditor component={props.component} components={[props.component]} frame={frame} host={false} trimmed={false} onChange={props.onChange} />} />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Ghost of the best lap' }));
    expect(written().routeInset).toMatchObject({ ghost: true });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Ghost of the best lap' }));
    expect(written().routeInset).not.toHaveProperty('ghost');
  });

  it('says a privacy trim keeps it from being drawn', () => {
    render(<RouteInsetEditor component={inset} components={[inset]} frame={frame} host={false} trimmed onChange={() => undefined} />);
    expect(screen.getByText(/The ghost is not drawn while a privacy trim is set/)).toBeInTheDocument();
  });
});

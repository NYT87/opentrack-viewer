import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('maplibre-gl', async () => {
  const { FakeMap, setWorkerUrl } = await import('../test/helpers/maplibreMock');
  return {
    default: { Map: FakeMap, NavigationControl: class {}, ScaleControl: class { setUnit() {} }, setWorkerUrl },
    Map: FakeMap,
    NavigationControl: class {}, ScaleControl: class { setUnit() {} },
    setWorkerUrl,
  };
});

const { App } = await import('./App');
const { useInteractionStore } = await import('../state/interactionStore');
const { useActivityStore } = await import('../state/activityStore');
const { fixtureFile } = await import('../test/helpers/fixtures');
const { FakeMap, resetMapLibreMock } = await import('../test/helpers/maplibreMock');

// HashRouter reads window.location.hash, which jsdom keeps across tests in a
// file: without this, a test that navigated to Settings leaves the next one
// starting there.
beforeEach(() => {
  window.location.hash = '#/';
  useActivityStore.getState().clear();
  // FakeMap.instances is a static registry: without this, a map built by an
  // earlier test in this file counts against the next one.
  resetMapLibreMock();
  useInteractionStore.setState({
    unitSystem: 'metric',
    basemapEnabled: true,
    themeMode: 'system',
  });
});

/** AV-012: header navigation lives in the Tools menu. */
const openTools = async () => {
  await userEvent.click(screen.getByRole('button', { name: /Tools/ }));
  return screen.findByRole('menu', { name: 'Tools' });
};

const toolsItem = (name: string) =>
  within(screen.getByRole('menu', { name: 'Tools' })).getByRole('menuitem', { name });

const openSettings = async () => {
  await userEvent.click(within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' }));
  return screen.findByRole('dialog');
};

const goToViewer = async () => {
  await openTools();
  await userEvent.click(toolsItem('File viewer'));
  await screen.findByTestId('file-input');
};

describe('routing (AV-006)', () => {
  it('renders the homepage at the root route', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: /open your activity files/i })).toBeInTheDocument();
    // The homepage owns no activity state.
    expect(screen.queryByTestId('file-input')).not.toBeInTheDocument();
  });

  it('describes the privacy model and the supported formats', () => {
    render(<App />);

    expect(screen.getByText(/no backend, no account and no upload/i)).toBeInTheDocument();
    expect(screen.getByText('GPX')).toBeInTheDocument();
    expect(screen.getByText('FIT')).toBeInTheDocument();
    expect(screen.getByText('TCX')).toBeInTheDocument();
    expect(screen.getByText('KML')).toBeInTheDocument();
    // Every format is read; the caption says which are also written.
    expect(screen.getAllByText('Read · Write')).toHaveLength(3);
    expect(screen.getAllByText('Read only')).toHaveLength(1);
    // KML is converted only to other formats; it is written only by KML layers (AV-762).
    expect(screen.getByText(/conversion to GPX, FIT or TCX\. Saved as KML only from KML layers\./)).toBeInTheDocument();
    expect(screen.queryByText('Planned')).not.toBeInTheDocument();
  });

  it('reaches the viewer from the homepage', async () => {
    render(<App />);

    await goToViewer();

    expect(window.location.hash).toBe('#/viewer');
    expect(screen.getByTestId('file-input')).toBeInTheDocument();
  });

  it('offers a primary call to action on the homepage', async () => {
    render(<App />);

    // Scoped to the page: the footer carries the same link.
    const main = within(screen.getByRole('main'));
    await userEvent.click(main.getByRole('link', { name: 'Open an activity' }));

    expect(await screen.findByTestId('file-input')).toBeInTheDocument();
  });

  it('marks the current page in the Tools menu', async () => {
    render(<App />);
    await openTools();
    expect(toolsItem('File viewer')).not.toHaveAttribute('aria-current');
    await userEvent.keyboard('{Escape}');

    await goToViewer();
    await openTools();

    expect(toolsItem('File viewer')).toHaveAttribute('aria-current', 'page');
  });

  it('starts each new page at its top', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<App />);
    // Not on the first load, where the browser's own start is right.
    expect(scrollTo).not.toHaveBeenCalled();

    await goToViewer();

    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });

  it('falls back to the homepage for an unknown route', async () => {
    window.location.hash = '#/nowhere';
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: /open your activity files/i }),
    ).toBeInTheDocument();
  });
});

describe('header (AV-010)', () => {
  const brand = () => screen.getByRole('link', { name: 'OpenTrack Viewer' });

  it('uses the brand as the link home, with no duplicate Home item', async () => {
    render(<App />);
    await goToViewer();

    // AV-010 scopes this to the header; the footer's own Home link is fine.
    const header = within(document.querySelector('.shell__header') as HTMLElement);
    expect(header.queryByRole('link', { name: 'Home' })).not.toBeInTheDocument();

    await userEvent.click(brand());

    expect(window.location.hash).toBe('#/');
    expect(
      await screen.findByRole('heading', { name: /open your activity files/i }),
    ).toBeInTheDocument();
  });

  it('drops the descriptive subtitle from global chrome', () => {
    render(<App />);

    expect(screen.queryByText(/your activity file stays on your device/i)).not.toBeInTheDocument();
  });

  it('keeps the viewer reachable without a Home button', async () => {
    render(<App />);

    await openTools();
    expect(toolsItem('File viewer')).toBeInTheDocument();
  });

  it('renders Settings as an icon-only control with an accessible name', async () => {
    render(<App />);
    await goToViewer();

    const settings = within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' });
    expect(settings).toHaveAttribute('title', 'Settings');
    // Icon only: no visible label text to read out twice.
    expect(settings.textContent).toBe('');
    expect(settings.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('opens the modal from the keyboard', async () => {
    render(<App />);
    await goToViewer();

    within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' }).focus();
    await userEvent.keyboard('{Enter}');

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});

describe('Tools menu (AV-012)', () => {
  const toolsButton = () => screen.getByRole('button', { name: /Tools/ });

  it('sits beside the brand and replaces the standalone Viewer button', () => {
    render(<App />);

    const header = within(document.querySelector('.shell__header') as HTMLElement);
    expect(header.getByRole('button', { name: /Tools/ })).toBeInTheDocument();
    // The old top-level link is gone.
    expect(header.queryByRole('link', { name: 'Viewer' })).not.toBeInTheDocument();
    // ...and it is on the left, with the title.
    const lead = document.querySelector('.shell__lead')!;
    expect(lead).toContainElement(screen.getByRole('heading', { level: 1 }));
    expect(lead).toContainElement(toolsButton());
  });

  it('opens and closes on click, reporting its state', async () => {
    render(<App />);
    expect(toolsButton()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await userEvent.click(toolsButton());

    expect(toolsButton()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Tools' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'File viewer' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Route Builder' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Map video' })).toBeInTheDocument();

    await userEvent.click(toolsButton());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('routes to the viewer from File viewer', async () => {
    render(<App />);

    await userEvent.click(toolsButton());
    await userEvent.click(screen.getByRole('menuitem', { name: 'File viewer' }));

    expect(window.location.hash).toBe('#/viewer');
    expect(await screen.findByTestId('file-input')).toBeInTheDocument();
    // The menu closes behind you.
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on Escape and hands focus back', async () => {
    render(<App />);
    await userEvent.click(toolsButton());

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(toolsButton());
  });

  it('closes on an outside press', async () => {
    render(<App />);
    await userEvent.click(toolsButton());

    fireEvent.pointerDown(document.body);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens with ArrowDown and moves into the menu', async () => {
    render(<App />);
    toolsButton().focus();

    await userEvent.keyboard('{ArrowDown}');

    expect(screen.getByRole('menu', { name: 'Tools' })).toBeInTheDocument();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'File viewer' })),
    );
  });

  it('opens with Enter into the menu, as the menu button pattern has it', async () => {
    render(<App />);
    toolsButton().focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'File viewer' })),
    );
  });

  it('opens on a pointer press without moving focus into the menu', async () => {
    render(<App />);
    await userEvent.click(toolsButton());
    expect(screen.getByRole('menu', { name: 'Tools' })).toBeInTheDocument();
    expect(toolsButton()).toHaveFocus();
  });

  it('moves focus to the new page\'s title after navigating from the menu', async () => {
    render(<App />);
    toolsButton().focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Route Builder' })).toBeInTheDocument());
    screen.getByRole('menuitem', { name: 'Route Builder' }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Route Builder' })).toHaveFocus());
  });

  it('leaves loaded state alone when opened and closed', async () => {
    render(<App />);
    await goToViewer();
    await userEvent.upload(screen.getByTestId('file-input'), fixtureFile('simple-route.gpx'));
    await screen.findByText('Simple Route');
    useInteractionStore.getState().setUnitSystem('imperial');

    await userEvent.click(toolsButton());
    await userEvent.keyboard('{Escape}');

    expect(screen.getByText('Simple Route')).toBeInTheDocument();
    expect(useInteractionStore.getState().unitSystem).toBe('imperial');
    expect(window.location.hash).toBe('#/viewer');
  });
});

describe('Privacy Policy', () => {
  it('is a routed page, reachable from the footer and from the terms', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('link', { name: 'Privacy Policy' }));
    expect(window.location.hash).toBe('#/privacy');
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();

    window.location.hash = '#/terms';
    await screen.findByRole('heading', { name: 'Terms and Conditions' });
    await userEvent.click(within(screen.getByRole('main')).getByRole('link', { name: 'Privacy Policy' }));
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument();
  });

  it('says what is collected, kept and seen by each map provider, how to delete it, and whom to ask', async () => {
    window.location.hash = '#/privacy';
    render(<App />);
    const page = await screen.findByRole('main');
    expect(page).toHaveTextContent(/no cookies/i);
    expect(page).toHaveTextContent(/no analytics/i);
    expect(page).toHaveTextContent(/local storage/i);
    expect(page).toHaveTextContent(/IndexedDB/);
    for (const provider of ['OpenStreetMap', 'OpenFreeMap', 'MapTiler', 'Amazon Web Services']) expect(page).toHaveTextContent(provider);
    expect(page).toHaveTextContent(/clear this site.s data/i);
    expect(within(page).getByRole('link', { name: 'nyt87@proton.me' })).toHaveAttribute('href', 'mailto:nyt87@proton.me');
    expect(screen.getByRole('note')).toHaveTextContent(/draft/i);
    expect(FakeMap.instances).toHaveLength(0);
  });

  it('is named, with the contact address, in the footer and the terms', async () => {
    window.location.hash = '#/terms';
    render(<App />);
    const page = await screen.findByRole('main');
    expect(page).toHaveTextContent(/MIT License/);
    expect(within(page).getByRole('link', { name: 'nyt87@proton.me' })).toHaveAttribute('href', 'mailto:nyt87@proton.me');
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', 'mailto:nyt87@proton.me');
  });
});

describe('Terms and Conditions (AV-008)', () => {
  it('is a routed page, reachable from the footer', async () => {
    render(<App />);

    await userEvent.click(screen.getByRole('link', { name: 'Terms and Conditions' }));

    expect(window.location.hash).toBe('#/terms');
    expect(
      await screen.findByRole('heading', { name: 'Terms and Conditions' }),
    ).toBeInTheDocument();
    // Not a modal.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is reachable from the homepage', async () => {
    render(<App />);

    const main = within(screen.getByRole('main'));
    await userEvent.click(main.getByRole('link', { name: /Terms and Conditions/ }));

    expect(await screen.findByRole('heading', { name: 'Terms and Conditions' })).toBeInTheDocument();
  });

  it('mounts no upload, map or chart components', async () => {
    window.location.hash = '#/terms';
    render(<App />);
    await screen.findByRole('heading', { name: 'Terms and Conditions' });

    expect(screen.queryByTestId('file-input')).not.toBeInTheDocument();
    expect(screen.queryByTestId('map-placeholder')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Activity charts' })).not.toBeInTheDocument();
    expect(FakeMap.instances).toHaveLength(0);
  });

  it('covers each required topic', async () => {
    window.location.hash = '#/terms';
    render(<App />);
    const page = await screen.findByRole('main');

    expect(page).toHaveTextContent(/not uploaded to a server|no backend/i);
    expect(page).toHaveTextContent(/tile provider/i);
    expect(page).toHaveTextContent(/without warranty/i);
    expect(page).toHaveTextContent(/not medical advice|medical advice/i);
    expect(page).toHaveTextContent(/responsible for the files/i);
    expect(page).toHaveTextContent(/reads GPX, FIT, TCX and KML/i);
  });

  it('marks itself as needing legal review', async () => {
    window.location.hash = '#/terms';
    render(<App />);

    expect(await screen.findByRole('note')).toHaveTextContent(/draft/i);
    expect(screen.getByRole('note')).toHaveTextContent(/reviewed/i);
  });

  it('keeps the loaded activity in memory', async () => {
    render(<App />);
    await goToViewer();
    await userEvent.upload(screen.getByTestId('file-input'), fixtureFile('simple-route.gpx'));
    await screen.findByText('Simple Route');

    await userEvent.click(screen.getByRole('link', { name: 'Terms and Conditions' }));
    await screen.findByRole('heading', { name: 'Terms and Conditions' });

    // Navigating away does not discard it: it is still there on return.
    expect(useActivityStore.getState().activity?.metadata.name).toBe('Simple Route');

    // Back via the Tools menu. The drop zone stays hidden because an activity
    // is still open, so the summary is what proves it survived.
    await openTools();
    await userEvent.click(toolsItem('File viewer'));

    expect(await screen.findByText('Simple Route')).toBeInTheDocument();
  });
});

describe('settings modal (AV-007)', () => {
  it('is offered on the homepage, and opens there', async () => {
    // TD-008: units and theme are app-wide choices, so the control belongs in
    // the global header on every page — a reader who wants dark mode should
    // not have to open a file to find the switch.
    render(<App />);

    await userEvent.click(within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: 'Dark' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Units')).toBeInTheDocument();
  });

  it('leaves Close activity to pages that have one', () => {
    // Scoped differently from Settings on purpose: the homepage owns no
    // activity, so the control would act on nothing.
    render(<App />);

    expect(within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close activity' })).not.toBeInTheDocument();
  });

  it('is offered in the header on the viewer page', async () => {
    render(<App />);
    await goToViewer();

    expect(within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' })).toBeInTheDocument();
  });

  it('opens as a dialog without changing the route', async () => {
    render(<App />);
    await goToViewer();

    const dialog = await openSettings();

    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Settings');
    expect(window.location.hash).toBe('#/viewer');
  });

  it('leaves the viewer mounted underneath', async () => {
    render(<App />);
    await goToViewer();

    await openSettings();

    // The drop zone belongs to the viewer, so its presence proves the page
    // was not unmounted or replaced by a settings route.
    expect(screen.getByTestId('file-input')).toBeInTheDocument();
  });

  it('moves focus into the dialog and returns it to the opener on close', async () => {
    render(<App />);
    await goToViewer();
    const opener = within(document.querySelector<HTMLElement>('.shell__header')!).getByRole('button', { name: 'Settings' });

    const dialog = await openSettings();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await userEvent.click(screen.getByRole('button', { name: 'Close settings' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(opener);
  });

  it('closes on Escape', async () => {
    render(<App />);
    await goToViewer();
    await openSettings();

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('traps Tab inside the dialog', async () => {
    render(<App />);
    await goToViewer();
    const dialog = await openSettings();

    // Cycle past the last control; focus must stay within the dialog.
    for (let i = 0; i < 6; i += 1) await userEvent.tab();

    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('closes on a backdrop click', async () => {
    render(<App />);
    await goToViewer();
    const dialog = await openSettings();
    const backdrop = dialog.parentElement!;

    await userEvent.click(backdrop);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('survives a drag that starts inside the dialog and ends on the backdrop', async () => {
    // Regression: dismissing on mousedown alone closed the dialog mid-drag,
    // for instance when selecting help text and releasing outside it.
    render(<App />);
    await goToViewer();
    const dialog = await openSettings();
    const backdrop = dialog.parentElement!;

    fireEvent.mouseDown(dialog);
    fireEvent.click(backdrop);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('holds the session settings controls', async () => {
    render(<App />);
    await goToViewer();
    await openSettings();

    expect(screen.getByLabelText('Units')).toBeInTheDocument();
    expect(screen.getByLabelText('Basemap tiles')).toBeInTheDocument();
    // The theme is now remembered; the copy must say which is which.
    expect(screen.getByText(/theme and basemap choice are remembered on this device/i)).toBeInTheDocument();
    expect(screen.getByText(/generated exports may use temporary local storage/i)).toBeInTheDocument();
  });

  it('writes preferences to the shared store', async () => {
    render(<App />);
    await goToViewer();
    await openSettings();

    await userEvent.selectOptions(screen.getByLabelText('Units'), 'imperial');
    await userEvent.click(screen.getByLabelText('Basemap tiles'));

    expect(useInteractionStore.getState().unitSystem).toBe('imperial');
    expect(useInteractionStore.getState().basemapEnabled).toBe(false);
  });
});

describe('theme (AV-009)', () => {
  const themeRadio = (name: 'System' | 'Dark' | 'Light') =>
    screen.getByRole('radio', { name });

  /** jsdom has no real colour-scheme preference; this stands in for the OS. */
  const stubPrefersDark = (matches: boolean) => {
    const listeners = new Set<() => void>();
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      })),
    );
    return listeners;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-theme');
  });

  it('offers exactly three modes as a single-choice group', async () => {
    render(<App />);
    await goToViewer();
    await openSettings();

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    // One shared name means the browser enforces single choice for us.
    expect(new Set(radios.map((radio) => radio.getAttribute('name'))).size).toBe(1);
    expect(themeRadio('System')).toBeChecked();
  });

  it('follows the system preference by default', () => {
    stubPrefersDark(true);
    render(<App />);

    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('falls back to light when the preference cannot be detected', () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<App />);

    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('forces an explicit mode over the system preference', async () => {
    stubPrefersDark(true);
    render(<App />);
    await goToViewer();
    await openSettings();

    await userEvent.click(themeRadio('Light'));

    expect(document.documentElement.dataset.theme).toBe('light');
    expect(useInteractionStore.getState().themeMode).toBe('light');
  });

  it('applies immediately, without navigating or clearing the activity', async () => {
    render(<App />);
    await goToViewer();
    await userEvent.upload(screen.getByTestId('file-input'), fixtureFile('simple-route.gpx'));
    await screen.findByText('Simple Route');

    await openSettings();
    await userEvent.click(themeRadio('Dark'));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.location.hash).toBe('#/viewer');
    expect(screen.getByText('Simple Route')).toBeInTheDocument();
  });

  it('keeps following the OS after it changes while in system mode', () => {
    const listeners = stubPrefersDark(false);
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe('light');

    // The OS flips to dark: system mode must follow without any interaction.
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })),
    );
    act(() => listeners.forEach((fn) => fn()));

    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

describe('SiteFooter', () => {
  it('credits nyt87 and links to the company site', () => {
    render(<App />);

    const link = screen.getByRole('link', { name: 'nyt87' });
    expect(link).toHaveAttribute('href', 'https://nyt87.github.io/');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('groups links under headed columns', () => {
    render(<App />);

    const footer = within(screen.getByRole('contentinfo'));
    expect(footer.getByRole('heading', { name: 'App' })).toBeInTheDocument();
    expect(footer.getByRole('heading', { name: 'Project' })).toBeInTheDocument();
    expect(footer.getByRole('navigation', { name: 'App' })).toBeInTheDocument();
    expect(footer.getByRole('navigation', { name: 'Project' })).toBeInTheDocument();
  });

  it('carries the brand and the privacy promise', () => {
    render(<App />);

    const footer = screen.getByRole('contentinfo');
    // The wordmark splits the name across elements, so assert on the whole.
    expect(footer).toHaveTextContent('OpenTrack Viewer');
    expect(footer).toHaveTextContent(/never uploaded/i);
  });

  it('shows the current year in the copyright line', () => {
    render(<App />);

    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      new RegExp(`\\u00a9 ${new Date().getFullYear()} OpenTrack Viewer`),
    );
  });

  it('labels the heart for screen readers', () => {
    render(<App />);

    expect(within(screen.getByRole('contentinfo')).getByRole('img', { name: 'love' })).toBeInTheDocument();
  });

  it('links to the issue tracker', () => {
    render(<App />);

    expect(screen.getByRole('link', { name: 'Report an issue' })).toHaveAttribute(
      'href',
      'https://github.com/NYT87/opentrack-viewer/issues',
    );
  });

  it('links to the GitHub repository', () => {
    render(<App />);

    const link = screen.getByRole('link', { name: 'GitHub' });
    expect(link).toHaveAttribute('href', 'https://github.com/NYT87/opentrack-viewer');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('is present on the viewer page too', async () => {
    render(<App />);
    await goToViewer();

    expect(screen.getByRole('link', { name: 'nyt87' })).toBeInTheDocument();
  });
});

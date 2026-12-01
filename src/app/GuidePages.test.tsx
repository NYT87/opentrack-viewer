import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// The viewer mounts a map once an activity loads, and jsdom has no WebGL.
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
const { GUIDES, GUIDES_INDEX_HREF, guideHref } = await import('../guides/guides');
const { metadataForRoute } = await import('./seo');

/** AV-1035 (TD-107). The guide routes render, and the links that point at them resolve. */
beforeEach(() => {
  window.location.hash = '';
});

describe('guide routes', () => {
  it('renders the index with a link to each guide', async () => {
    window.location.hash = GUIDES_INDEX_HREF;
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Guides for video editors' })).toBeInTheDocument();
    for (const guide of GUIDES) {
      expect(within(screen.getByRole('main')).getByRole('link', { name: guide.name })).toBeInTheDocument();
    }
  });

  for (const guide of GUIDES) {
    it(`renders the ${guide.name} guide at the address its link uses, with its title in the tab`, async () => {
      window.location.hash = guideHref(guide.slug);
      render(<App />);
      expect(
        await screen.findByRole('heading', { level: 2, name: `Bringing the overlay into ${guide.name}` }),
      ).toBeInTheDocument();
      expect(screen.getByText(/have not yet been checked in/)).toBeInTheDocument();
      expect(document.title).toBe(metadataForRoute(`/guides/${guide.slug}`).title);
      expect(document.title).toContain(guide.name);
    });
  }

  it('says so for a guide that does not exist, and links back', async () => {
    window.location.hash = '#/guides/nope';
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Guide not found' })).toBeInTheDocument();
    expect(document.title).toBe(metadataForRoute('/guides').title);
    await userEvent.click(screen.getByRole('link', { name: 'See all guides' }));
    expect(window.location.hash).toBe('#/guides');
  });

  it('is linked from the footer', async () => {
    render(<App />);
    await userEvent.click(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Guides for video editors' }));
    expect(window.location.hash).toBe('#/guides');
  });
});

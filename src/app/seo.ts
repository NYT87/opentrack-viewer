import { GUIDES } from '../guides/guides';
import { ROUTES } from './routes';

/**
 * AV-013 / TD-016. Route metadata, written by hand and never derived from a
 * loaded activity.
 *
 * Every string here is a constant. Nothing in this file reads the activity
 * store, and nothing may: a file name, a coordinate, a timestamp or a device
 * identifier written into a `<meta>` tag would leave the privacy boundary the
 * rest of the app is built around, and would sit in a shared link or a browser
 * history long after the tab was closed.
 */

export const SITE_NAME = 'OpenTrack Viewer';

/** Injected by the build from `resolveSiteUrl()`; see `base-path.ts`. */
export const SITE_URL: string =
  (import.meta.env.VITE_SITE_URL as string | undefined) ??
  'https://nyt87.github.io/opentrack-viewer/';

/**
 * The link-preview image: 1200×630, the size Open Graph and X draw large,
 * made by `scripts/preview-image/make-preview-image.mjs`. Its route and
 * elevation are made-up curves, so a shared link shows no one's ride.
 */
export const PREVIEW_IMAGE = `${SITE_URL}social/preview-1200x630.png`;
export const PREVIEW_IMAGE_WIDTH = 1200;
export const PREVIEW_IMAGE_HEIGHT = 630;
export const PREVIEW_IMAGE_ALT =
  'OpenTrack Viewer: your activity files, read in your browser. A route and its elevation profile, with GPX, FIT, TCX and KML.';

export interface RouteMetadata {
  /** The full `<title>`, not a fragment: it is what a browser tab shows. */
  title: string;
  description: string;
}

export const DEFAULT_METADATA: RouteMetadata = {
  title: `${SITE_NAME} — open GPX, FIT, TCX and KML activity files in your browser`,
  description:
    'View GPX, FIT, TCX and KML activity files locally in your browser. Routes, elevation, pace, ' +
    'speed, heart rate and laps, with no upload, no account and no backend.',
};

const ROUTE_METADATA: Record<string, RouteMetadata> = {
  [ROUTES.home]: DEFAULT_METADATA,
  [ROUTES.viewer]: {
    title: `Open an activity file — ${SITE_NAME}`,
    // Describes the tool, never the file someone happens to have open.
    description:
      'Open a GPX, FIT, TCX or KML file to see its route, distance, duration, elevation and sensor ' +
      'charts. Parsing happens in this browser tab; your file is never uploaded.',
  },
  [ROUTES.videoTelemetry]: {
    title: `Read GoPro video telemetry — ${SITE_NAME}`,
    // Describes what the page does, never a video someone happens to open.
    description:
      'Read the GPS track a GoPro recorded alongside the picture, and view it as an activity. ' +
      'The video is read in this browser tab and never uploaded.',
  },
  [ROUTES.overlays]: {
    title: `Make telemetry overlays — ${SITE_NAME}`,
    // Describes local generation, never a video or activity someone has open.
    description:
      'Draw the telemetry inside a GoPro video, or an activity file, over the picture for your ' +
      'own video editor. Everything is drawn in this browser tab; nothing is uploaded.',
  },
  [ROUTES.routeBuilder]: {
    title: `Plan a route — ${SITE_NAME}`,
    // Describes the tool, never a track someone has imported or drawn.
    description:
      'Start a planned track, or begin from a GPX, FIT, TCX or KML route, and export it as a new ' +
      'file. Everything is built in this browser tab; nothing is uploaded.',
  },
  [ROUTES.mapVideo]: {
    title: `Make a map video — ${SITE_NAME}`,
    // Describes the tool, never an activity someone has open.
    description:
      'Turn a GPX, FIT, TCX or KML activity into a short video of the route drawing itself over a ' +
      'map. The video is made in this browser tab; the activity is never uploaded.',
  },
  [ROUTES.trackSession]: {
    title: `Track session: laps and channels — ${SITE_NAME}`,
    // Describes the tool, never a session someone has open.
    description:
      'Open a motorsport or track-day log and see its laps first: lap times, a large track map, and speed, ' +
      'throttle, brake, RPM, gear and G along a lap. Everything is read in this browser tab; nothing is uploaded.',
  },
  [ROUTES.guides]: {
    title: `Guides for video editors — ${SITE_NAME}`,
    description:
      'How to bring the overlay into Premiere Pro, After Effects, Final Cut Pro or DaVinci Resolve: ' +
      'which export to choose, importing it, and placing it over your clip.',
  },
  [ROUTES.privacy]: {
    title: `Privacy Policy — ${SITE_NAME}`,
    description:
      'OpenTrack Viewer collects nothing: no account, no cookies, no analytics. What it keeps in ' +
      'your browser, and what the map providers see when a map is shown.',
  },
  [ROUTES.kmlLayers]: {
    title: `Merge and edit KML layers — ${SITE_NAME}`,
    // Describes the tool, never a file someone has open.
    description:
      'Open several KML or KMZ files, merge and regroup their layers, split tracks where they share a road, ' +
      'join pieces into a new track and save each group as KML. Everything happens in this browser tab.',
  },
  [ROUTES.terms]: {
    title: `Terms and Conditions — ${SITE_NAME}`,
    description:
      'How OpenTrack Viewer handles your activity files, what it does not promise, and why ' +
      'map tiles are the one thing that leaves your device.',
  },
};

export function metadataForRoute(pathname: string): RouteMetadata {
  const guide = GUIDES.find((entry) => pathname.toLowerCase().replace(/\/$/, '') === `${ROUTES.guides}/${entry.slug}`);
  if (guide) {
    return {
      title: `${guide.name}: bring the overlay in — ${SITE_NAME}`,
      description: `Which export to choose for ${guide.name}, how to import it and place it over your clip, and what to do when it looks wrong.`,
    };
  }
  // An unknown guide (or a stray slash) still shows the guides' title, not the home page's.
  if (pathname.toLowerCase().startsWith(`${ROUTES.guides}/`)) return ROUTE_METADATA[ROUTES.guides]!;
  return ROUTE_METADATA[pathname] ?? DEFAULT_METADATA;
}

/**
 * The canonical URL is the site root for every route, because the app uses
 * `HashRouter`: `#/viewer` is a fragment, and a fragment is not a separate
 * resource to a crawler. Pointing each route at its own `#` URL would claim
 * distinct pages that no search engine will ever treat as distinct.
 *
 * Per-route titles still earn their place — they name the browser tab, the
 * bookmark and the history entry, and a shared link keeps its hash — but only
 * one URL here is indexable, which is what `sitemap.xml` lists. This resolves
 * the §17 question about whether the viewer route should be indexed: it cannot
 * be, structurally.
 */
export const CANONICAL_URL = SITE_URL;

/**
 * Route paths, kept in one place so links and tests never drift from the
 * router definition. Settings is deliberately absent: it is modal state, not a
 * route, so opening it never navigates away from a loaded activity (AV-007).
 */
export const ROUTES = {
  home: '/',
  viewer: '/viewer',
  /** A routed page, not a modal: legal documents need a stable link (AV-008). */
  terms: '/terms',
  /** What the app keeps and what map providers see; routed beside the terms. */
  privacy: '/privacy',
  /**
   * AV-907. Video telemetry has a route of its own rather than sharing the
   * viewer's drop zone: reading a multi-gigabyte file needs progress and a way
   * to stop, and the viewer has nowhere to put either.
   */
  videoTelemetry: '/video-telemetry',
  /**
   * AV-1002. Overlays are made on a page of their own: neither the viewer nor
   * the extraction page draws anything over a picture, and this one shows no
   * map, charts or export controls of the viewer's.
   */
  overlays: '/overlays',
  /**
   * AV-1102. Planned tracks are edited on a page of their own, never inside the
   * viewer: the viewer shows what was recorded, and a draft is what is intended.
   */
  routeBuilder: '/route-builder',
  /**
   * AV-1202. Map videos are made on a page of their own (TD-064): the map, its
   * camera and its tiles have no place on the overlay page.
   */
  mapVideo: '/map-video',
  /** AV-1035. The editor guides: an index here and `/guides/<slug>` for each (TD-107). */
  guides: '/guides',
  /**
   * AV-1401 (TD-115). A motorsport or track-day session, laid out around its laps, with an open file of its own:
   * the viewer's is never replaced by opening one here.
   */
  trackSession: '/track-session',
  /** KML files are regrouped, split and joined on a page of their own, and saved as KML. */
  kmlLayers: '/kml-layers',
} as const;

/**
 * AV-012: the header's Tools menu. No Home entry — the brand is the link home
 * (AV-010) — and no standalone Viewer button, which this menu replaces.
 */
export const TOOLS_ITEMS = [
  { to: ROUTES.viewer, label: 'File viewer' },
  { to: ROUTES.trackSession, label: 'Track session' },
  { to: ROUTES.videoTelemetry, label: 'Video telemetry' },
  { to: ROUTES.overlays, label: 'Overlays' },
  { to: ROUTES.routeBuilder, label: 'Route Builder' },
  { to: ROUTES.mapVideo, label: 'Map video' },
  { to: ROUTES.kmlLayers, label: 'KML layers' },
] as const;

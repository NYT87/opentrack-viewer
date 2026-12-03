import { HashRouter, Route, Routes } from 'react-router-dom';
import { AppShell } from './AppShell';
import { GuidePage, GuidesIndexPage } from './GuidePages';
import { HomePage } from './HomePage';
import { KmlLayersPage } from './KmlLayersPage';
import { MapVideoPage } from './MapVideoPage';
import { OverlayPage } from './OverlayPage';
import { RouteBuilderPage } from './RouteBuilderPage';
import { TrackSessionPage } from './TrackSessionPage';
import { TermsPage } from './TermsPage';
import { PrivacyPage } from './PrivacyPage';
import { VideoTelemetryPage } from './VideoTelemetryPage';
import { ViewerPage } from './ViewerPage';
import { ROUTES } from './routes';

/**
 * HashRouter rather than BrowserRouter: this is a static, backend-free app
 * (TD-001) and is likely to be served from static hosting such as GitHub Pages,
 * where a deep link to /settings would 404 without server rewrites.
 */
export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path={ROUTES.home} element={<HomePage />} />
          <Route path={ROUTES.viewer} element={<ViewerPage />} />
          <Route path={ROUTES.trackSession} element={<TrackSessionPage />} />
          <Route path={ROUTES.terms} element={<TermsPage />} />
          <Route path={ROUTES.privacy} element={<PrivacyPage />} />
          <Route path={ROUTES.videoTelemetry} element={<VideoTelemetryPage />} />
          <Route path={ROUTES.overlays} element={<OverlayPage />} />
          <Route path={ROUTES.routeBuilder} element={<RouteBuilderPage />} />
          <Route path={ROUTES.mapVideo} element={<MapVideoPage />} />
          <Route path={ROUTES.guides} element={<GuidesIndexPage />} />
          <Route path={`${ROUTES.guides}/:editor`} element={<GuidePage />} />
          <Route path={ROUTES.kmlLayers} element={<KmlLayersPage />} />
          {/* Unknown hashes land on the homepage rather than a blank screen. */}
          <Route path="*" element={<HomePage />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}

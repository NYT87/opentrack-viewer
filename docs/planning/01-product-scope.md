# Product Scope

## 1. Purpose

Build a 100% client-side web/PWA activity-file viewer that lets users inspect activity tracking files directly in the browser. The initial product should support GPX route visualization, then grow into FIT support and richer sensor/chart analysis.

The core promise is simple:

> A user can open an activity file from their device, inspect the route and stats in the browser, and trust that the activity file is not uploaded to any backend.

## 2. Product Goals

- Provide a main homepage that describes OpenTrack Viewer, its privacy model, supported/planned formats, and the primary action to open the activity processing page.
- When the GoPro/video telemetry page is available, include homepage information that explains local GoPro MP4/MOV telemetry extraction and links to that dedicated page.
- Provide privacy-safe SEO metadata so search and link previews clearly describe the app without exposing user activity data.
- Provide a dedicated viewer/process page where users upload and inspect GPX first, then FIT/TCX and future formats.
- Provide a Terms and Conditions page with stable navigation/linking for legal and usage terms.
- Provide settings as a modal, not a separate page, so opening settings does not navigate away from or clear loaded activity data.
- Provide theme settings with three options: system, dark, and light.
- Default theme mode is system; if system preference cannot be detected, fall back to light.
- Use the header brand/title as the link back to the homepage.
- Do not show a separate Home button/nav item when the header brand already links home.
- Keep global header chrome compact; do not show a descriptive subtitle/tagline in the header.
- Move browser-side tool navigation into a `Tools` dropdown placed beside the title on the left side of the header.
- The `Tools` dropdown should include a `File viewer` option that links to the current viewer/process page.
- When the GoPro milestone is implemented, the `Tools` dropdown should also include a video telemetry extraction option that opens the dedicated GoPro extraction page.
- When the Route Builder milestone is implemented, the `Tools` dropdown should also include a route planning/editing option that opens the dedicated Route Builder page.
- When the map video milestone is implemented, the `Tools` dropdown should also include a `Map video` option that opens the dedicated map video page.
- Always show the settings entry in the global header, including the homepage, viewer/process page, Terms and Conditions page, and future tool pages.
- Show Settings as an icon-only header control with an accessible name and visible focus state.
- Load local activity files through file picker and drag/drop.
- Before an activity is loaded, show only the file upload action and any supporting external/static information that belongs outside the viewer.
- Hide the map, charts, summary stats, and activity metadata until a file has been read, parsed, validated, and normalized successfully.
- Parse GPX first.
- Normalize parsed data into a format-independent `Activity` domain model.
- Convert normalized route points into GeoJSON.
- Render the route on a MapLibre GL JS map.
- In the loaded-activity view, constrain the main content to a readable maximum width.
- On large screens, provide a small left sidebar with links to major viewer sections such as overview, map, laps when available, and charts.
- Hide the left sidebar on medium, small, and mobile screens.
- In the main viewer content, render an activity data overview box first.
- Render the map in its own box below the overview.
- Render charts below the map box.
- Display activity laps when the normalized activity includes laps.
- On large screens, display laps on the left side of the map.
- On medium, small, and mobile screens, display laps after the map.
- Calculate and display core summary stats:
  - distance
  - duration
  - moving time
  - elapsed time
  - start time
  - end time
  - elevation gain
- In the activity overview, show average pace as the primary performance metric for running activities.
- In the activity overview, show average speed as the primary performance metric for cycling activities.
- Do not show average speed as the primary running metric when average pace can be calculated.
- Let the user override how any loaded activity is presented with a `View as` control, even when the source file explicitly marks the activity as running, cycling, or another supported sport.
- Treat the source sport as the default, not an unchangeable UI restriction; presentation overrides must not rewrite the parsed `Activity` or exported source metadata.
- Display device information in its own card, separate from the summary/activity overview card, when the file provides it and when it can be shown without exposing sensitive identifiers unnecessarily.
- Add an elevation chart after the map slice is working.
- Let users switch chart x-axis mode between distance and time.
- Render chart axes with readable spacing so Y-axis labels are not cramped and X-axis tick marks provide useful orientation.
- On distance-based charts, show X-axis tick marks every 1 km where layout space permits.
- On time-based charts, show X-axis tick marks every 5 minutes where layout space permits.
- For run activities, default to pace and running cadence charts when the normalized activity has enough data.
- Running cadence must be displayed as strides per minute, not revolutions per minute.
- For cycling activities, default to speed and pedal cadence when available instead of the running-oriented chart set.
- Let users select and deselect which technically available charts are displayed.
- Use activity type only to choose the initial chart set. Do not prevent a user from enabling pace for cycling, speed for running, or either chart for another activity type when the normalized data can produce it.
- Keep running cadence and pedal cadence as distinct chart kinds and enable each only when its corresponding normalized stream exists, regardless of the activity's type label.
- When a chart is not available for the loaded activity, skip that chart section entirely instead of showing a message such as no data or shown only for another sport.
- Let users select a range directly on a chart by click-drag-release.
- When a chart range is selected, focus charts and map on only that activity section while preserving the original full activity in memory.
- Provide a Reset View button that clears the selected section and restores the full activity view across charts, map, and summary stats.
- Synchronize map hover/selection with chart hover/selection.
- In Stage 3, export the current activity or selected/focused activity section to GPX and FIT where technically feasible.
- In Stage 3, support direct browser-side conversion between supported formats: after a user opens a supported activity file, they can download it as another supported export format without uploading it.
- In Stage 4, support TCX files for both import and export.
- In Stage 5, import KML files, review their normalized route in the viewer, and convert them to every compatible output format currently available in the exporter registry.
- KML conversion must report geometry, styling, metadata, waypoint, and timing information that the selected activity format cannot represent.
- In a later Route Builder milestone, let users create a custom planned track in the browser, export it, and use it on external devices.
- From a loaded activity in the viewer, provide a clear action such as `Create Custom Track` that opens a dedicated route-building page with the current track as an editable starting point.
- On the Route Builder page, let users remove points, add points, discard sections, and adjust the planned track without mutating the original loaded activity.
- Let users import another supported track into the Route Builder and append it to the end of the editing track, so separate saved route sections can be joined before export.
- Route Builder exports should use the same browser-side exporter registry where possible, starting with GPX and later FIT/TCX when appropriate for device compatibility.
- In a later milestone, let users open local GoPro MP4/MOV videos on a dedicated extraction page and extract embedded GPS and telemetry data into the same viewer/export pipeline when browser performance allows it.
- Homepage GoPro copy should make clear that video telemetry extraction happens on the dedicated page, not inside the generic file viewer, and that video files are not uploaded.
- After GoPro video telemetry is extracted successfully, show a clear action that opens the viewer with the extracted activity data already loaded.
- For GoPro/video activities without source speed data, derive speed from GPS point distance and time when enough reliable points exist.
- For GoPro/video activities, default to speed display in the active unit system when sport is ambiguous; the general `View as` and chart controls then allow speed or pace for any loaded activity.
- After the GoPro extraction milestone is complete, add a later overlay milestone that can generate telemetry overlays from local video plus extracted activity/sensor data.
- Let users preview synchronized telemetry overlays on top of the selected video without uploading the video or telemetry.
- Let users export overlay-only assets, such as transparent or chroma-key video/image-sequence overlays, so they can use them in external video editing applications.
- Let users create standalone visual overlays from a normalized activity without requiring a video, starting with GPX-backed activities and a route-map graphic on a transparent background.
- Evaluate browser-side burned-in video export where the generated overlay is integrated into the source video and downloaded as a new video file.
- In a later map video milestone (M10), let users turn an activity into an animated map video on a page of its own, in the manner of Relive and MapDirector: a camera following the route over a 2D or 3D map, the route drawing behind a moving marker, figures and photos along the way, exported as MP4 or WebM from the browser.
- Add FIT support after the GPX vertical slice validates the domain model and UI contract.
- Keep all activity-file parsing, normalization, calculations, and privacy-sensitive processing in the browser.
- Make the app installable as a PWA once the first useful viewer experience exists.

## 3. Non-Goals

- No backend upload or server-side activity processing.
- No user accounts.
- No cloud sync.
- No social sharing.
- No activity history database.
- No Strava/Garmin/Apple Health integrations in the initial scope.
- No AI analysis in the initial scope.
- No offline map tile support in the initial scope.
- No editing/exporting activity files in the first vertical slice.
- No export workflow before the viewer has a stable normalized activity model and chart/map focus behavior.
- No direct conversion to formats that are not supported by the exporter registry yet.
- No claim that every KML feature can become activity data; polygons, image overlays, 3D models, tours, styles, and remote resources are outside the initial KML activity-conversion scope.
- No KMZ/archive import in the first KML milestone (the KML layers page opens KMZ since TD-116, `AV-1501`); compressed containers require separate archive limits and security handling.
- No promise of lossless conversion when the target format cannot represent all normalized fields; expected loss must be reported.
- No server-side video upload, transcoding, telemetry extraction, or FFmpeg service for GoPro files.
- No full video playback/editing suite in the GoPro telemetry milestone; the scope is extracting and visualizing embedded telemetry.
- No server-side video rendering, overlay rendering, transcoding, or cloud export queue for telemetry overlays.
- No promise that burned-in video export is feasible for large files until a browser encoding feasibility spike is complete.
- No full nonlinear video editor; overlay work should stay focused on telemetry gauges, maps, metrics, timing, styling, preview, and export.
- No turn-by-turn navigation engine, cloud route optimization, routing API dependency, or account-synced route library in the first Route Builder milestone.
- No server-side map video rendering, tile proxy, bundled or streamed music library, or publishing to social networks from the map video page; the user downloads the file.
- No use of a tile provider for map video rendering against its usage policy; the OpenStreetMap tile servers are not used for rendering videos.
- No automatic road snapping or map-provider routing until a separate privacy/product decision is made.
- No attempt to support every activity format before GPX is solid.
- No standalone settings page in the target navigation model.
- No file upload controls on the homepage beyond navigation to the viewer/process page.
- No assumption that draft Terms and Conditions copy is production-legal without review.
- No SEO, analytics, or preview metadata that includes user file names, route coordinates, timestamps, device identifiers, athlete metadata, or activity-derived values.

## 5. Privacy and Security Constraints

### Hard Constraints

- Activity files must never be uploaded to an application backend.
- Video files used for GoPro telemetry extraction must never be uploaded to an application backend.
- Parsing must happen locally using browser APIs such as `File`, `Blob`, `FileReader`, `ArrayBuffer`, and `DOMParser`.
- GoPro video telemetry extraction, if implemented, must happen locally from the selected MP4/MOV file using browser-side byte-range/blob reads and parser code that runs in the page or a Web Worker.
- Handoff from the GoPro extraction page to the viewer must keep extracted activity data client-side, preferably in memory-owned app state. It must not require persistence, account state, backend storage, or a telemetry upload.
- Handoff from the viewer to Route Builder must pass an editable copy of the normalized route client-side. It must not upload route points, file contents, or planned tracks.
- Route Builder imports, edits, appended tracks, generated tracks, and exports must remain local to the browser unless the user explicitly downloads a file.
- Telemetry and activity overlay preview, overlay-only export, and burned-in video export must keep source activity files, source video, extracted telemetry, generated overlay frames, and rendered output local to the browser.
- Map video rendering must keep the activity, photos, audio, project files and output local to the browser; the only network requests are map tiles for the chosen basemap, and route-only rendering makes none. Photo EXIF metadata must not reach the exported video.
- If browser-side video rendering requires temporary blobs or object URLs, they must be revocable and must not be persisted without explicit user download.
- The app must not log raw file contents.
- The app must not send route coordinates, timestamps, device IDs, athlete metadata, or sensor streams to analytics services.
- KML parsing must not automatically fetch `NetworkLink`, icon, image-overlay, model, or other external resource URLs found in the document.
- Device serial numbers, product IDs, and other stable identifiers should be treated as sensitive metadata and hidden by default unless there is a clear user-facing reason to expose them.
- Error reporting, if added later, must be opt-in or scrubbed of activity data.

### External Map Tiles

Initial MapLibre usage may fetch external map tiles. This means tile providers may receive tile requests that imply approximate viewed areas. This is separate from uploading the activity file, but it is still privacy-relevant.

The UI should eventually make this clear and offer privacy-oriented options:

- Use external online map tiles.
- Use no basemap, route-only mode.
- Later: use offline map packs or self-provided tile sources.

### File Handling

- Do not store full file contents in local storage.
- Do not persist activities automatically.
- If recent-file persistence is added later, store only user-approved derived metadata and document what is stored.
- Object URLs should be revoked when no longer needed.
- Large files should be parsed with attention to UI responsiveness.

## 18. Early Scope Guardrails

The early implementation should stay intentionally small:

- One activity loaded at a time.
- Main homepage is descriptive and does not own activity-processing state.
- Homepage may link to the GoPro/video telemetry page and explain the feature, but it must not own video-file selection, telemetry extraction, or loaded extracted activity state.
- Viewer/process page owns the activity-file workflow.
- Terms and Conditions is a read-only informational page; it must not own activity-processing state.
- Settings are modal and session-scoped — with the theme the one exception, remembered between visits; opening settings must not reset loaded activity data.
- Theme is an app-wide session preference available from Settings; it applies to homepage, viewer/process page, Terms and Conditions, and the settings modal itself.
- The global header should use the OpenTrack Viewer brand/title as the home link, place a `Tools` dropdown beside the title with `File viewer` linking to the viewer/process page and future tool entries such as GoPro video telemetry extraction, avoid a duplicate Home nav button, omit header subtitles, and always show an icon-only Settings control.
- GPX only until route rendering and summary stats are solid.
- One map view.
- One responsive loaded-activity layout: max-width content, optional large-screen section sidebar, overview first, separate device card when available, map second, charts later.
- Sport-specific overview metrics should prefer average pace for running and average speed for cycling, while allowing a per-activity `View as` override for every source sport.
- GoPro/video telemetry activities should use the same general activity display-type override and chart visibility controls as every other normalized activity.
- Route Builder is later than the stable viewer/export flow. Its first scope is manual route/track editing and export, not cloud route generation or navigation.
- Route Builder should support starting from an existing viewed track, creating a new track, deleting points/sections, adding points, appending another imported track, and exporting the result.
- One chart panel with sport-aware defaults and user-selectable visibility. Sport recommends the initial set; normalized data decides whether each chart can exist.
- Pace and speed may be enabled for any activity type when distance/time or reliable speed data supports them; running cadence and pedal cadence remain separate data-dependent charts.
- Unavailable chart panels should not render placeholder titles or messages; they should be omitted from the chart list.
- Laps are displayed only when lap data exists; missing laps should not create empty layout noise.
- No empty map/chart/stat placeholders before a valid activity is loaded.
- One selected chart range at a time.
- Range selection is an inspection/focus tool, not an activity edit or crop operation.
- Export is Stage 3+ work, not part of the first GPX viewer slice.
- Route editing/export is a separate later milestone and should not complicate the first viewer, chart, or GoPro extraction slices.
- Telemetry overlay generation is post-GoPro-extraction work and should not block GPX/FIT/TCX viewing, conversion, or extraction.
- Overlay-only export should be planned before burned-in video export because it is more likely to be feasible in the browser and useful with existing video editors.
- No persistence.
- No user settings beyond what is needed for the current session.
- SEO should focus on static public pages and app capabilities, not loaded activity content.
- No backend.
- No account work.
- No cloud import/export.

Any proposal that requires a backend, account, database, queue, cloud object storage, or external activity API should be deferred unless it directly supports the browser-only viewer and does not handle activity-file contents.

## 20. Suggested README Positioning

The README should state the privacy model in the first screen:

> This app opens activity files locally in your browser. GPX, FIT and TCX parsing and calculations happen on your device. The app does not upload your activity file to a backend.

Also document the map tile caveat:

> The initial map view may request tiles from the configured map provider. Offline map support is planned separately.

The public SEO description should reinforce the same privacy promise:

> Open GPX, FIT, TCX, and KML activity routes locally in your browser. OpenTrack Viewer does not upload your activity file to a backend.

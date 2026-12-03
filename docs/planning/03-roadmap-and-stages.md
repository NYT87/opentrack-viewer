# Roadmap and Stages

## 10. Milestones

### M0: Project Foundation

Goal: Create the app shell and engineering baseline.

Outcome:
- Vite React TypeScript app runs locally.
- Core lint/test scripts exist.
- Basic UI shell has homepage and viewer/process routes.
- Terms and Conditions route exists with draft content and stable links.
- Header brand/title links to the homepage, with no duplicate Home button and no header subtitle.
- Header places a `Tools` dropdown beside the title, with `File viewer` linking to the viewer/process page.
- Header `Tools` dropdown can grow to include later browser-only tools such as video telemetry, overlays, and Route Builder.
- Settings exists as a modal available from the global header on every page, not as a standalone page.
- Settings opens from an icon-only header control on the homepage, viewer/process page, Terms page, and future tool pages.
- Settings modal includes theme mode options: system, dark, and light.
- Basic SEO metadata exists for homepage, viewer/process, and Terms and Conditions without exposing activity data.
- Homepage has a place for future tool information so GoPro/video telemetry can be surfaced after the dedicated page exists.
- Viewer/process page has an upload-focused empty state.
- Map, chart, summary, and metadata regions are not visible before an activity is successfully loaded.
- Loaded viewer content uses a max-width layout with an optional large-screen section sidebar.

### M1: GPX Route Vertical Slice

Goal: Local GPX file selection/drag-drop renders the first activity view with details and route map.

Outcome:
- Browser reads `.gpx`.
- GPX parser extracts track points.
- Parser returns normalized `Activity`.
- GeoJSON adapter returns route `FeatureCollection`.
- MapLibre displays the route and fits bounds.
- Ready viewer renders an activity data overview box first.
- Ready viewer renders the map in a separate box below the overview.
- Large-screen layout includes a compact left sidebar linking to viewer sections.
- Medium/small/mobile layout hides the left sidebar.
- Charts appear below the map area.

### M2: Summary Stats

Goal: Show useful first-stage activity details and optional activity metadata for GPX routes.

Outcome:
- Distance, Time, Moving Time, Elapsed Time, start/end, and elevation gain displayed where available.
- Running activity overview displays average pace instead of average speed as the primary performance metric.
- Cycling activity overview displays average speed as the primary performance metric.
- Laps display when the activity includes lap data.
- On large screens, laps display to the left of the map.
- On medium/small/mobile screens, laps display after the map.
- Device information is displayed in a separate card when available.
- Missing device information is handled quietly.
- Stats handle missing time/elevation fields.
- Units are consistent and test-covered.

### M3: Chart Panel and Elevation Chart

Goal: Add the chart panel, elevation visualization, and chart x-axis selection.

Outcome:
- Chart shows elevation over distance or time.
- User can switch the chart x-axis between distance and time when both are available.
- Y-axis labels have enough spacing/gutter to render cleanly.
- Distance x-axis renders orientation tick marks every 1 km where space permits.
- Time x-axis renders orientation tick marks every 5 minutes where space permits.
- Chart falls back gracefully when either distance or time is unavailable.
- Chart handles missing/partial elevation.
- Route rendering remains stable.

### M3.5: Activity-Aware, User-Configurable Charts

Goal: Provide useful activity-type defaults while allowing the user to override the display type and visible chart set.

Outcome:
- Run activities can show pace when time and distance data are sufficient.
- Run activities can show cadence when cadence data exists, labeled and modeled as strides per minute.
- Cycling activities can show speed when speed or time/distance data is sufficient.
- Cycling activities do not show the running-oriented pace/cadence chart set by default.
- Non-run and non-cycling activities do not show sport-specific charts by default.
- Any loaded activity can be temporarily viewed as any supported activity type without mutating parsed metadata.
- Users can select or deselect every technically capable chart.
- Pace can be enabled for cycling and speed can be enabled for running when data supports them; activity type controls defaults, not capability.
- Running cadence and pedal cadence can be enabled outside their usual activity type when their distinct normalized streams exist.
- Unavailable chart sections are omitted without placeholder messages.

### M4: Map/Chart Synchronization

Goal: Hovering chart/map highlights corresponding route point, and selected chart ranges focus both chart and map.

Outcome:
- Shared selected/hovered point index state.
- Shared selected point range state.
- Chart hover highlights map marker.
- Map hover/click highlights chart position.
- Chart click-drag-release can select a range.
- Chart panel redraws as if the selected range is the only visible data.
- Map focuses and fits bounds to the selected route section.
- User can use a visible Reset View button to clear the selection and return to the full activity.

### Stage 3: Client-Side Export

Goal: Export normalized activities from the browser without uploading files.

Outcome:
- Export controls can serialize the full activity to GPX where supported.
- Export controls can serialize the full activity to FIT where technically feasible and appropriately scoped.
- Export controls can convert an opened supported activity into another supported export format through the normalized `Activity` model.
- If a focused chart range is active, the user can export either the full activity or selected section.
- Export warnings explain fields that cannot be represented in the selected target format.
- Export happens through local browser download APIs only.

### M5: FIT Support

Goal: FIT files feed the same domain model and UI.

Outcome:
- `.fit` parser supports core records.
- GPS FIT routes render on the same map.
- HR/cadence/power fields are normalized when present.
- Non-GPS FIT files still show stats/charts where possible.

### Stage 4: TCX Import and Export

Goal: Add TCX as a first-class browser-side import and export format.

Outcome:
- TCX files can be imported and normalized into `Activity`.
- Normalized activities can be exported to TCX.
- TCX data feeds existing map, stats, charts, focused range, and export flows.
- TCX support remains entirely browser-side.

### Stage 5: KML Import and Cross-Format Conversion

Goal: Import activity-relevant KML data in the browser and convert it to every compatible format exposed by the existing exporter registry.

Outcome:
- `.kml` files are detected by extension and XML namespace/root, parsed locally, and normalized into the format-independent `Activity` model.
- Initial geometry support covers route `LineString`, timed `gx:Track`, multiple route segments through supported `MultiGeometry` content, and a documented policy for standalone `Point` placemarks.
- The viewer displays normalized KML route extent, summary data, and conversion warnings before export.
- Direct conversion dynamically offers GPX, FIT, TCX, and future registered exporters only when their requirements can be satisfied by the normalized KML data.
- Missing timestamps or unsupported target fields disable incompatible targets or produce explicit loss warnings; the converter never invents time or sensor data.
- KML styles, polygons, overlays, models, tours, folders, descriptions, and external resources are either mapped through a documented safe rule or reported as unsupported/lost.
- (KMZ on the KML layers page: see TD-116.) Other archive containers remain out of scope until archive size, entry-count, compression-ratio, and external-asset handling are designed separately.
- KML import and conversion remain entirely client-side and never fetch external references embedded in the source document.

### M6: Additional Formats and PWA Hardening

Goal: Expand format support and offline app-shell behavior.

Outcome:
- Evaluate GeoJSON/CSV based on user need after KML. Evaluated: **CSV** is now planned under M11 (import of data logs, issue #29) and M12 (per-frame CSV/JSON export, issues #36 and #37), so it is not a separate M6 task; **GeoJSON** has no issue and is not scheduled.
- App installability works.
- App shell caches offline.
- Offline maps remain a separate project.

### M7: GoPro Video Telemetry Extraction

Goal: Extract GPS and selected telemetry streams from local GoPro MP4/MOV files in the browser and feed the existing activity viewer/export pipeline.

Outcome:
- User can open a dedicated GoPro/video telemetry extraction page from the header `Tools` dropdown.
- Homepage describes the GoPro/video telemetry page and links to it once the page is available.
- User can select a local GoPro MP4/MOV file without uploading it.
- Browser-side code extracts the embedded GPMF telemetry track or enough raw GPMF payload/timing data to decode it.
- GPS samples normalize into `ActivityPoint[]` and feed the existing map, stats, chart, focus-range, and export flows.
- If a GoPro video has GPS points but no source speed stream, speed is derived from point distance and time where reliable.
- GoPro/video activities default to speed display in the active unit system and allow switching between speed and pace when sport is ambiguous or user-overridden.
- After extraction succeeds, the extraction page displays a button that opens the viewer with the extracted activity data loaded.
- Device/camera information is displayed only when safe and useful; stable identifiers remain hidden.
- High-frequency streams such as accelerometer, gyroscope, gravity, orientation, and camera/video settings are detected and surfaced in scoped UI or export warnings, not forced into the route model.
- Large video files are processed with bounded memory, progress feedback, cancellation, and Web Worker isolation where needed.
- The implementation strategy is chosen after evaluating `gopro/gpmf-parser`, `gopro-telemetry` plus raw GPMF extraction, and `telemetrik` as a reference/test oracle.
- GoPro video telemetry extraction remains entirely client-side.

### M8: Telemetry Video Overlays

Goal: Generate synchronized telemetry overlays from local video plus extracted activity/sensor data, with overlay-only export for external video editors and browser-side burned-in video export when feasible.

Outcome:
- User can open a dedicated telemetry overlay page from the header `Tools` dropdown after video telemetry extraction exists.
- Overlay page can receive a local video and extracted `Activity`/auxiliary telemetry from the GoPro extraction flow.
- User can preview synchronized overlays on the video timeline without uploading video, telemetry, generated frames, or output files.
- Initial overlay templates cover a small useful set: speed or pace, distance/time, elevation, route/map inset, and optional heart rate/cadence/power/sensor gauges when data exists.
- User can create a standalone activity overlay from a normalized activity, initially including GPX input, without selecting a video.
- The minimum standalone export is the activity route rendered as a downloadable image on a transparent background, with configurable output size, padding, route style, and optional start/end markers.
- User can choose basic styling/layout options such as position, size, colors, unit system, and visibility per overlay component.
- User can export overlay-only assets, such as transparent WebM where supported, chroma-key background video, or PNG/WebP frame sequences, for use in external video editing applications.
- Browser-side burned-in video export is implemented only after a feasibility spike confirms the encoding stack, browser support, memory profile, export duration limits, and quality are acceptable.
- Overlay generation remains entirely client-side and does not introduce a backend render queue.
- An activity can also be exported as an image of its map, seen from straight above, with its details in a panel below or placed freely over it (AV-1013).

### M9: Route Builder and Custom Track Export

Goal: Let users create, edit, combine, and export planned tracks locally so they can reuse routes on GPS watches, cycling computers, phones, and other compatible devices.

Outcome:
- User can open a dedicated Route Builder page from the header `Tools` dropdown.
- From a loaded activity in the viewer, a clear action such as `Create Custom Track` opens Route Builder with an editable copy of the current route.
- The original viewed activity remains unchanged; all edits happen against a draft planned track.
- User can create a new blank planned track from the Route Builder page.
- User can add points to the draft track on the map.
- User can remove individual points from the draft track.
- User can discard a selected section from the draft track.
- User can reorder or repair the draft only within scoped manual editing rules; automatic route optimization is out of scope.
- User can import another supported track while already editing, and the imported route points append to the end of the current draft so two saved sections can be joined.
- Appended tracks are parsed through the normal parser registry and normalized before they are added to the draft.
- Route Builder can preview the resulting track on MapLibre before export.
- User can export the planned track through the existing client-side exporter registry, starting with GPX and later FIT/TCX when appropriate.
- Exported planned tracks omit unsupported activity-only data or report clear warnings when target formats cannot represent draft metadata.
- Route Builder remains entirely client-side with no backend route storage, account, cloud sync, route optimization service, or automatic upload.

### M10: Animated Route Map Video

Goal: Turn an activity into a short animated map video, in the manner of Relive and MapDirector, rendered and encoded entirely in the browser.

Outcome:
- User can open a dedicated Map video page from the header `Tools` dropdown, or hand the loaded activity over from the viewer, Route Builder or the video telemetry page.
- The camera follows the route over the map, in 2D or 3D terrain, while the route draws itself behind a moving marker; an intro flies in from an overview and an outro pulls back to the whole route with a summary card.
- User can set the length, the size (landscape, portrait, square, 4K), the basemap or route-only, the route and marker style, and camera keyframes.
- Figures, gauges, the elevation profile (AV-1211, TD-075) and other overlay components from M8's custom canvas run alongside, bound to the map video's timeline.
- User can place local photos along the route by time or position; they pause the journey and show on the map.
- A privacy trim hides the start and end of the route.
- The video is rendered frame by frame, deterministically, and exported as MP4 or WebM with an optional local audio track, plus a poster image.
- The only network traffic is map tiles from a provider whose terms allow it, and the page says so. There is no server render, upload, account, or bundled music.

## 12. Start Here: Parallelizable First Tasks

Start with these tasks in parallel:

- Engineer A: AV-001, AV-002, AV-006, AV-007, AV-008, AV-009, AV-010, AV-011, AV-012, and AV-013, project scaffold, quality baseline, homepage/viewer/terms routes, settings modal shell, theme preference controls, compact header refactor, Tools dropdown, SEO, and global viewer layout.
- Engineer A2: AV-406, laps display using synthetic normalized activity data.
- Engineer B: AV-101, domain model types and conventions.
- Engineer C: AV-102 and AV-103, file intake and format detection.
- Engineer D: AV-201 and AV-203, GPX parser plus fixtures.
- Engineer E: AV-302, MapLibre map component with static sample GeoJSON.
- Engineer F: AV-501, AV-504, and AV-513, chart series adapter, x-axis switch contract, and cycling speed series using synthetic normalized activity data.
- Engineer G: AV-508 and AV-509, chart range-selection gesture and domain-to-point-range mapping using synthetic chart data.

Then converge on AV-304, the first vertical slice.

Later, after export and map interaction foundations are stable, Route Builder work can run in parallel:

- Engineer H: AV-1101 and AV-1102, route-draft model plus dedicated page/tool navigation.
- Engineer I: AV-1103 and AV-1104, map editing gestures for adding/removing points and discarding sections.
- Engineer J: AV-1105 and AV-1106, viewer-to-builder handoff plus append-import flow.
- Engineer K: AV-1107 and AV-1108, planned-track export and Route Builder tests.

The first meaningful demo should be:

> Open the homepage, navigate to the viewer/process page, drag a GPX file into the browser, see the route on the map, open settings as a modal without losing the loaded activity, and verify no activity file is uploaded.

## 19. Definition of Done for the First Vertical Slice

The first vertical slice is complete when:

- A user can open the app in a browser.
- A user lands on a homepage/main page with project description and privacy positioning.
- A user can navigate to the viewer/process page.
- A user can open Terms and Conditions from a stable link.
- The header brand/title links back to the homepage.
- The header does not show a duplicate Home button when the brand/title link is present.
- The header does not show a subtitle/description line.
- The header shows a `Tools` dropdown beside the title, and `Tools > File viewer` opens the viewer/process page.
- The viewer/process route is not duplicated as a separate top-level `Viewer` button.
- Settings opens from an accessible icon-only header control on every page.
- Public metadata describes OpenTrack Viewer and the current route without exposing loaded activity data.
- The viewer/process initial state shows the local file upload action and does not show the map area.
- A user can select or drag/drop a GPX file.
- The file is parsed in the browser.
- The parsed data is normalized into `Activity`.
- The route is converted into GeoJSON.
- The viewer layout appears only after successful processing.
- Loaded viewer content is constrained to a readable maximum width.
- Large-screen loaded viewer layout shows a compact left section sidebar.
- Medium/small/mobile loaded viewer layout hides the left section sidebar.
- Main loaded viewer content shows activity data overview first, separate device card when available, map second, and charts later.
- Laps display beside the map on large screens when lap data exists.
- Laps display after the map on medium/small/mobile screens when lap data exists.
- Activity details include Distance, Time, Moving Time, and Elapsed Time as separate fields where available.
- Running activity details show Average Pace when it can be calculated.
- Cycling activity details show Average Speed when it can be calculated.
- Charts appear below the map/laps section.
- MapLibre renders the route.
- The map fits the route bounds.
- Invalid or unsupported files show clear errors.
- Unit tests cover parser and GeoJSON conversion.
- A browser test covers loading a GPX fixture and rendering a route.
- Network inspection confirms the activity file is not uploaded.
- Settings opens as a modal from the viewer/process page without navigating away from or clearing the loaded activity.
- Theme defaults to system, resolves to OS/browser preference when possible, and falls back to light when system preference cannot be detected.

## 19.1 Definition of Done for Chart Range Focus

The chart range focus slice is complete when:

- A user can drag across a chart to select a range.
- The selected range is visibly represented on the chart.
- Releasing the pointer focuses chart data to the selected section.
- The map focuses to the matching route section.
- Focused stats are shown in their own clearly labeled panel, leaving the activity summary describing the whole activity (TD-022).
- The user can clear the selected range and return to the full activity.
- Reset View is visible while focused and restores chart, map, and summary to the full activity.
- The original normalized activity remains unchanged.
- Tests cover distance-axis selection, time-axis selection, reversed drag, tiny drag, no-location selected range, and clear-selection behavior.

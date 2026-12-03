# Engineering Tasks

## 11. Epics and Tasks

Task IDs are intentionally granular so multiple engineers can work independently.

### Epic E0: Project Setup

#### AV-001: Scaffold Vite React TypeScript App

Dependencies: none

Acceptance criteria:
- App starts in development mode.
- Production build succeeds.
- TypeScript strict mode is enabled or explicitly planned.
- Basic app shell renders without sample data.

#### AV-002: Establish Code Quality Baseline

Dependencies: AV-001

Acceptance criteria:
- `npm test` or equivalent runs unit tests.
- `npm run typecheck` validates TypeScript.
- `npm run lint` exists, even if rules are minimal initially.
- CI-ready commands are documented in README.

#### AV-003: Add Minimal App Layout

Dependencies: AV-001

Acceptance criteria:
- App has a homepage/main page for project description.
- App has a viewer/process page for local file upload and activity processing.
- App has a Terms and Conditions page for legal and usage terms.
- Homepage has a clear action to open the viewer/process page.
- Viewer/process initial state has a local file upload button and/or drop/select area.
- Viewer/process initial state may show external/static supporting information that currently belongs outside the loaded viewer.
- Viewer/process initial state does not render the map area.
- Viewer/process initial state does not render summary, chart, or activity metadata panels.
- Empty viewer/process state does not imply file upload or cloud processing.
- Layout has a clear place for processing and error feedback near the upload control.

#### AV-006: Implement Homepage and Viewer Routes

Dependencies: AV-003

Acceptance criteria:
- `/` or equivalent hash route renders the homepage/main page.
- `/viewer` or equivalent hash route renders the activity viewer/process page.
- `/terms` or equivalent hash route renders the Terms and Conditions page.
- Unknown routes fall back to a useful page instead of a blank screen.
- Homepage describes the project, privacy model, and supported/planned formats.
- Homepage links to Terms and Conditions.
- Homepage does not own or display loaded activity state.
- Viewer/process page owns file selection, parsing, map, details, charts, focused ranges, and export controls.
- Header/navigation lets users reach the viewer/process page from the homepage.

#### AV-014: Add GoPro Video Telemetry Information to Homepage

Dependencies: AV-006, AV-907

Acceptance criteria:
- Homepage includes a clear section, card, or feature row for the GoPro/video telemetry page once that route is implemented.
- Homepage copy explains that users can extract GPS and telemetry from local GoPro MP4/MOV files on the dedicated video telemetry page.
- Homepage includes a link or action to open the dedicated GoPro/video telemetry page.
- Copy clearly states the privacy boundary: videos and extracted telemetry stay in the browser and are not uploaded.
- Copy does not imply GoPro videos can be processed inside the generic file viewer.
- If the GoPro/video telemetry page is not ready in the deployed milestone, homepage copy either omits the action or labels the feature as planned/coming soon without a broken link.
- Homepage layout remains focused and does not become a dashboard; the primary activity file viewer action remains clear.
- Tests cover homepage rendering, link routing to the video telemetry page when available, planned/unavailable state if used, and privacy copy.

#### AV-008: Add Terms and Conditions Page

Dependencies: AV-006

Acceptance criteria:
- Terms and Conditions is implemented as a routed informational page, not a modal.
- Page has a stable route such as `/terms` or static-hosting-safe equivalent.
- Page is reachable from the homepage and footer/global legal links.
- Page does not mount file upload, map, chart, or activity-processing components.
- Page content covers browser-only activity processing, no backend upload, map tile/provider caveat, no warranty, no medical/training advice, user responsibility for files, and supported format limitations.
- Page clearly marks draft/legal-review-needed content until final legal copy is approved.
- Opening Terms and Conditions does not clear in-memory activity state unless the user intentionally leaves/reloads the app.
- Tests cover route rendering and navigation links.

#### AV-004: Implement App Layout State Gating

Dependencies: AV-003, AV-006

Acceptance criteria:
- App has explicit empty, reading/processing, error, and ready states.
- Map, chart, summary, and metadata components mount only in the ready state.
- Failed parsing keeps the user in upload/error layout and does not reveal the viewer layout.
- Successful parsing transitions to the viewer layout.
- Loading/progress feedback appears near the upload control while processing.
- User can select another file from both upload/error and ready states.

#### AV-005: Implement Ready Viewer Responsive Layout

Dependencies: AV-004

Acceptance criteria:
- After successful processing, ready viewer content is constrained to a readable maximum width.
- Main viewer content renders the activity data overview first.
- Main viewer content renders the map in its own section/box below the overview.
- Charts render below the map/laps area, not beside the overview.
- Layout does not render the map in empty, processing, or error states.
- Text and map controls do not overlap at supported viewport sizes.

#### AV-011: Add Loaded Viewer Section Sidebar and Boxed Flow

Dependencies: AV-004, AV-005, AV-010

Acceptance criteria:
- Loaded viewer uses a centered max-width content container.
- Large-screen layout includes a compact left sidebar with in-page links to major sections such as Overview, Map, Laps when available, and Charts.
- Sidebar links scroll or jump within the current viewer page without reloading, navigating away, or clearing loaded activity state.
- Sidebar is hidden on medium, small, and mobile screens.
- Main content order is activity data overview box, separate device card when available, map box, then chart section.
- Activity overview is a first-class content box for summary/activity metadata; it does not copy unrelated content from reference screenshots and does not include device metadata.
- Device metadata has its own card when available and should not be nested inside the summary/activity overview card.
- Map has its own content box and remains large enough to inspect the route.
- Charts remain below the map/laps section.
- Responsive layout avoids overlapping text, sidebar links, map controls, laps content, and chart controls.
- Tests cover large-screen sidebar visibility, small-screen sidebar absence, section-link behavior, max-width content container, and content order.

#### AV-007: Convert Settings Page to Modal

Dependencies: AV-006

Acceptance criteria:
- Settings is opened as a modal dialog, not a routed page.
- Opening settings does not change the current route.
- Opening settings does not unmount the viewer/process page.
- Opening settings does not clear the loaded `Activity`, focused range, chart x-axis choice, basemap setting, or unit setting.
- Settings entry is available from the global header on every page, including the homepage, viewer/process page, Terms and Conditions page, and future tool pages.
- Modal has accessible dialog semantics, keyboard close behavior, focus trapping, and focus return to the opener.
- Existing settings controls continue to be session-scoped and are not written to disk. *(Superseded for the theme alone by the §17 answer in `06-decisions-and-open-questions.md`: the theme is remembered between visits. Every other setting is still session-scoped.)*

#### AV-009: Add Theme Mode Setting

Dependencies: AV-007

Acceptance criteria:
- Settings modal offers exactly three theme options: system, dark, and light.
- Default theme mode is system.
- System mode follows OS/browser `prefers-color-scheme` when available.
- If system preference cannot be detected, system mode resolves to light.
- Explicit dark mode forces dark theme regardless of system preference.
- Explicit light mode forces light theme regardless of system preference.
- Theme applies globally across homepage, viewer/process page, Terms and Conditions page, and Settings modal.
- Theme changes apply immediately without page reload, route change, file reprocessing, or clearing loaded activity state.
- Theme choice is session-scoped unless a later persistence task explicitly changes that behavior. *(The §17 answer did: it now persists under `opentrack-viewer:theme`.)*
- UI exposes the control as a clear single-choice option set, not independent toggles.

#### AV-010: Refactor Header Navigation and Settings Icon

Dependencies: AV-006, AV-007

Acceptance criteria:
- Header left brand/title text displays `OpenTrack Viewer` and links to the homepage route.
- Header no longer renders the descriptive subtitle/tagline under the brand/title.
- Header no longer renders a separate Home button/nav item when the brand/title link is present.
- Viewer/process and Terms and Conditions navigation remains reachable without relying on a duplicate Home button.
- Settings entry is rendered as an icon-only button/control on the right side of the global header on every page.
- Settings icon button has accessible name `Settings`, keyboard support, visible focus state, and tooltip/title or equivalent affordance.
- Settings icon opens the settings modal without route navigation.
- Opening or closing the settings modal from the icon does not clear loaded activity, focused chart range, x-axis mode, unit setting, basemap setting, or theme setting.
- Header layout remains compact and responsive across desktop and mobile widths.
- Tests cover brand-link navigation, absence of duplicate Home button, absence of header subtitle, Settings icon visibility on every route, and settings icon modal behavior.

#### AV-012: Move Viewer Navigation Into Tools Dropdown

Dependencies: AV-006, AV-010

Acceptance criteria:
- Header renders a `Tools` dropdown beside the `OpenTrack Viewer` title on the left side.
- `Tools` dropdown contains a `File viewer` option.
- Selecting `File viewer` routes to the existing viewer/process page.
- Dropdown implementation supports future tool entries without layout churn, including GoPro video telemetry extraction when `AV-907` lands.
- The current top-level `Viewer` button/link is removed when `File viewer` exists in the `Tools` dropdown.
- Dropdown opening and closing does not clear loaded activity state, focused chart range, x-axis mode, unit setting, basemap setting, theme setting, or settings modal state.
- Dropdown has accessible button/menu semantics, keyboard support, Escape close behavior, outside-click close behavior, and visible focus styles.
- Active/current state is clear when the user is already on the viewer/process page.
- Dropdown remains usable on small screens without overlapping the title, settings icon, or page content.
- Tests cover dropdown rendering beside the title, opening/closing behavior, `File viewer` routing, removal of the standalone `Viewer` button, and keyboard accessibility.

#### AV-013: Implement Privacy-Safe SEO Metadata

Dependencies: AV-006, AV-008

Acceptance criteria:
- `index.html` includes a strong default title and meta description for OpenTrack Viewer.
- Homepage sets route-specific title and description for a browser-only GPX/FIT/TCX activity file viewer.
- Viewer/process page sets route-specific title and description for the generic file viewer, not the currently loaded activity.
- Terms and Conditions page sets route-specific title and description for legal and usage terms.
- Open Graph tags include title, description, type, URL, and preview image when available.
- Twitter/X card tags include title, description, card type, and preview image when available.
- Canonical URL handling is documented and implemented once the production deployment URL is known.
- Static `robots.txt` and `sitemap.xml` are added when the public deployment URL is known, or the task explicitly documents the placeholder/deployment dependency.
- SEO metadata never includes user file names, route coordinates, timestamps, device identifiers, athlete metadata, sensor values, or derived activity stats.
- Metadata updates on route changes without page reload.
- Tests verify route titles/descriptions and confirm loaded activity data is not written into SEO tags.

### Epic E1: Domain Model and File Intake

#### AV-101: Define Activity Domain Types

Dependencies: AV-001

Acceptance criteria:
- `Activity`, `ActivityPoint`, metadata, stream flags, warnings, and derived stats types exist.
- Types support GPX route data and future FIT sensor streams.
- UI imports domain types from a stable module.

#### AV-102: Implement File Intake Component

Dependencies: AV-003

Acceptance criteria:
- User can select a local file.
- User can drag/drop a local file.
- Component rejects unsupported files with clear UI feedback.
- Component does not upload files or create network requests.

#### AV-103: Implement Format Detection

Dependencies: AV-101, AV-102

Acceptance criteria:
- `.gpx` files are detected by extension and XML root.
- Unknown files produce a typed error.
- Detection API is async so FIT signature/header checks can be added later.

### Epic E2: GPX Parsing

#### AV-201: Implement Basic GPX Parser

Dependencies: AV-101, AV-103

Acceptance criteria:
- Parses GPX XML in the browser.
- Extracts `trk/trkseg/trkpt` latitude, longitude, elevation, and time.
- Returns normalized `Activity`.
- Emits warnings for missing optional fields.

#### AV-202: Support GPX Metadata

Dependencies: AV-201

Acceptance criteria:
- Extracts activity name when available.
- Extracts creator/device hints where available.
- Sets source format to `gpx`.
- Populates `ActivityMetadata.device` when GPX creator or extensions expose useful device information.
- Does not require device information for successful GPX parsing.

#### AV-203: Add GPX Parser Fixtures

Dependencies: AV-201

Acceptance criteria:
- Includes simple valid GPX fixture.
- Includes GPX with elevation.
- Includes malformed GPX.
- Unit tests cover parser success and failure paths.

### Epic E3: GeoJSON and Map Rendering

#### AV-301: Convert Activity to GeoJSON

Dependencies: AV-101, AV-201

Acceptance criteria:
- Converts points with valid `lat/lon` into a LineString feature.
- Skips invalid points safely.
- Returns useful empty result for activities without location.
- Unit tests cover normal and partial data.

#### AV-302: Add MapLibre Map Component

Dependencies: AV-003

Acceptance criteria:
- MapLibre map initializes in the browser.
- Map style is configurable.
- Component accepts GeoJSON route data.
- Route line renders when data is present.

#### AV-303: Fit Map Bounds to Route

Dependencies: AV-301, AV-302

Acceptance criteria:
- Map fits route bounds after GPX load.
- Single-point or very small routes do not crash.
- Empty/invalid routes show a clear non-blocking state.

#### AV-304: First Vertical Slice Integration

Dependencies: AV-004, AV-005, AV-006, AV-007, AV-102, AV-103, AV-201, AV-301, AV-302, AV-303

Acceptance criteria:
- User can drag/drop a GPX file.
- App parses it locally.
- App normalizes it into `Activity`.
- App converts it to GeoJSON.
- Viewer layout appears only after parsing and validation succeed.
- First viewer section uses the requested details/map layout.
- Route appears on MapLibre without page reload after successful processing.
- Invalid or unsupported files keep the map hidden.
- No activity file upload occurs.

### Epic E4: Summary Stats

#### AV-401: Implement Distance Calculation

Dependencies: AV-101, AV-201

Acceptance criteria:
- Calculates route distance from GPS coordinates using haversine or equivalent geodesic approximation.
- Uses source distance when reliable and documented, otherwise derives it.
- Handles missing/invalid coordinates.
- Unit tests cover known-distance fixtures.

#### AV-402: Implement Duration and Time Bounds

Dependencies: AV-101, AV-201

Acceptance criteria:
- Calculates start time, end time, primary time, moving time when reliable, and elapsed duration from points/source data.
- Handles missing or duplicate timestamps.
- Does not crash on unordered timestamps; emits warning or normalizes intentionally.
- Keeps `Time`, `Moving Time`, and `Elapsed Time` as separate display values even when some values are unavailable or initially equal.

#### AV-403: Implement Elevation Gain/Loss

Dependencies: AV-101, AV-201

Acceptance criteria:
- Calculates elevation gain and loss.
- Ignores missing elevation values.
- Applies a small noise threshold or documents why raw delta is used initially.
- Unit tests cover climbs, descents, and flat routes.

#### AV-404: Render Summary Panel

Dependencies: AV-401, AV-402, AV-403

Acceptance criteria:
- Shows Distance, Time, Moving Time, Elapsed Time, start/end, and elevation gain.
- Clearly indicates missing values.
- Displays units consistently.
- Does not expose raw parser internals.
- Uses the reference-style grouping for first-stage details: Distance section, then Timing section with the three timing values.

#### AV-405: Render Optional Device Information

Dependencies: AV-101, AV-202

Acceptance criteria:
- UI displays device information when `ActivityMetadata.device` has at least one user-friendly field.
- Display prioritizes manufacturer, model/name, and software or firmware version.
- Missing device information does not show an error.
- Sensitive stable identifiers, including serial number, are hidden by default.
- Device information display works independently from source format.

#### AV-408: Split Device Information Into a Separate Card

Dependencies: AV-011, AV-404, AV-405

Acceptance criteria:
- Device information renders in its own card/panel, separate from the summary/activity overview card.
- Summary/activity overview card continues to contain activity metrics and overview information only; it does not include manufacturer, model, device name, software version, firmware version, serial number, or other device fields.
- The separate device card is shown only when `ActivityMetadata.device` has at least one safe, user-friendly display field.
- Missing device information does not render an empty device card and does not create layout gaps.
- The device card follows the same responsive content width and spacing rules as the other ready-viewer cards.
- On mobile/small screens, the device card appears after the overview and before the map.
- On large screens, the device card may sit below or beside the overview, but it must remain visually distinct from the summary card.
- Tests cover device-present, device-missing, summary-without-device-fields, mobile ordering, large-screen layout, and redaction of stable identifiers.

#### AV-406: Render Activity Laps

Dependencies: AV-101, AV-005, AV-011

Acceptance criteria:
- UI displays laps when `Activity.laps` contains useful lap entries.
- Laps panel includes lap index/name when available, distance, duration, and other normalized lap metrics that exist without inventing missing values.
- Laps panel is hidden when no lap data exists.
- On large screens, laps display on the left side of the map within the map section.
- On medium, small, and mobile screens, laps display after the map.
- Long lap lists remain usable through scrolling or compact rows without shrinking the map into an unusable size.
- Selecting or hovering a lap may be deferred, but the display structure must not block future lap-to-map/chart highlighting.
- Tests cover lap-present, lap-missing, large-screen placement, and mobile placement states.

#### AV-407: Render Sport-Specific Primary Overview Metric

Dependencies: AV-401, AV-402, AV-404

Acceptance criteria:
- Running activities display Average Pace in the activity overview when distance and usable duration are available.
- Running activities do not display Average Speed as the primary overview performance metric when Average Pace can be calculated.
- Cycling activities display Average Speed in the activity overview when distance and usable duration are available.
- Cycling activities do not display Average Pace as the primary overview performance metric when Average Speed can be calculated.
- Average Pace uses duration per distance formatting, such as `min/km` or `min/mi`, according to the active unit system.
- Average Speed uses distance per duration formatting, such as `km/h` or `mph`, according to the active unit system.
- The duration source used for Average Pace and Average Speed is documented and consistent with the overview's primary `Time` value.
- Activities with unknown or unsupported sport default to Average Speed when distance and duration are sufficient, following `TD-030`; otherwise they fall back to neutral overview stats without inventing a value the data cannot support.
- Missing distance or duration shows an unavailable state rather than an incorrect average.
- Tests cover running, cycling, unknown sport, missing distance, missing duration, metric units, and imperial units.

### Epic E5: Chart Panel and Activity Metrics

#### AV-501: Build Chart Series Adapter

Dependencies: AV-101, AV-401, AV-403

Acceptance criteria:
- Converts `ActivityPoint[]` to elevation series.
- Supports x-axis by distance when available.
- Supports x-axis by time when timestamp data is available.
- Returns typed availability metadata when the requested x-axis cannot be built.
- Handles partial elevation data.

#### AV-502: Render Elevation Chart

Dependencies: AV-501

Acceptance criteria:
- Chart renders after GPX load.
- Chart has readable axes or labels.
- Y-axis labels have enough gutter and vertical spacing; labels must not appear pressed against the chart edge or plotted line.
- Chart plot area reserves enough left padding for the widest Y-axis tick label and unit formatting.
- Missing elevation omits the elevation chart from the chart panel.
- Chart is responsive.

#### AV-503: Add Chart Tests

Dependencies: AV-502

Acceptance criteria:
- Tests verify chart renders with elevation data.
- Tests verify missing elevation omits the elevation chart.
- Tests cover distance x-axis behavior.
- Tests cover time x-axis behavior.
- Tests cover disabled or unavailable x-axis states.
- Tests cover Y-axis label layout/gutter so labels are not clipped or visually cramped.
- Tests cover distance tick generation at 1 km intervals.
- Tests cover time tick generation at 5 minute intervals.

#### AV-504: Add Chart X-Axis Switch

Dependencies: AV-501, AV-502

Acceptance criteria:
- Chart panel exposes a switch for `distance` and `time`.
- Selected x-axis mode applies consistently to all visible charts.
- Switch disables or explains unavailable x-axis modes for the loaded activity.
- The default x-axis is distance when cumulative distance is available; otherwise time when timestamps are available.
- Switching x-axis mode does not re-parse the source file.

#### AV-514: Correct Chart Axis Spacing and Tick Marks

Dependencies: AV-501, AV-502, AV-504

Acceptance criteria:
- Y-axis labels are readable and not visually pressed against the chart plot area.
- Chart layout computes or reserves a stable Y-axis label gutter based on the widest rendered label.
- Y-axis labels are not clipped at the top, bottom, or left edge of the chart container.
- Distance x-axis mode generates tick marks at every 1 km interval for metric display.
- Time x-axis mode generates tick marks at every 5 minute interval.
- X-axis tick labels can be thinned or hidden responsively if the viewport is too narrow, but tick generation remains based on 1 km and 5 minute intervals.
- Endpoint labels remain visible when they do not conflict with interval tick labels.
- Axis rendering works in light, dark, and system themes.
- Visual/component regression tests cover the cramped Y-axis case shown in the reference screenshot.

#### AV-505: Build Pace Series

Dependencies: AV-101, AV-401, AV-402, AV-501

Acceptance criteria:
- Pace series is technically available for any activity when distance and time data are sufficient.
- Pace is derived from normalized points, not parser-specific GPX or FIT structures.
- Pace units are consistent with the app unit system, such as min/km or min/mi.
- Implausible or zero-duration intervals are filtered or represented as gaps.
- Running presentation shows pace by default; other presentation types may leave it hidden initially without preventing the user from enabling it.

#### AV-506: Build Cadence Series for Running Activities

Dependencies: AV-101, AV-501

Acceptance criteria:
- Running cadence chart is available whenever `runningCadenceSpm` is present, independent of source or effective activity type.
- Cadence chart is hidden when cadence data is absent.
- Running cadence labels use strides per minute, not RPM.
- FIT-derived running cadence and GPX-extension running cadence can feed the same chart adapter after parser mapping normalizes them to `runningCadenceSpm`.

#### AV-515: Standardize Running Cadence as Strides Per Minute

Dependencies: AV-101, AV-506

Acceptance criteria:
- Domain model uses a running-specific cadence field such as `runningCadenceSpm` instead of `cadenceRpm` for running activities.
- Existing parser mappings that represent running cadence populate `runningCadenceSpm`.
- Running cadence chart label and axis unit display `strides/min`, `spm`, or an agreed equivalent, never `rpm`.
- Code and tests avoid generic `cadenceRpm` naming for running cadence.
- If future cycling cadence is added, it uses a separate cycling-specific field such as `cyclingCadenceRpm`.
- Fixtures or synthetic activities cover running cadence display in strides per minute.
- Documentation and user-facing copy consistently describe running cadence as strides per minute.

#### AV-507: Add Chart Availability Rules

Dependencies: AV-101, AV-501, AV-505, AV-506, AV-513, AV-515

Acceptance criteria:
- A central chart capability function returns which chart kinds can be built from the current activity's normalized data.
- Elevation availability depends on elevation data.
- Pace capability depends on usable time/distance data, not sport.
- Speed capability depends on usable speed or time/distance data, not sport.
- Running cadence capability depends on `runningCadenceSpm`; pedal cadence capability depends on `cyclingCadenceRpm`. Neither is blocked solely by sport.
- A separate default-visibility policy recommends pace/running cadence for running and speed/pedal cadence for cycling.
- The UI does not hard-code source format checks for chart visibility.

#### AV-516: Hide Unavailable Chart Sections

Dependencies: AV-507, AV-502, AV-505, AV-506, AV-513

Acceptance criteria:
- Chart panel renders only capable chart kinds; after AV-518, it further restricts rendering to the user's selected capable chart set.
- Unavailable charts do not render a title, explanatory message, empty chart, disabled chart, or reserved vertical space.
- Non-running activities do not render placeholder messages for Pace or running Cadence.
- Non-cycling activities do not render placeholder messages for cycling Speed or Pedal cadence.
- Activities without heart rate, power, temperature, or other optional streams do not render no-data chart messages for those streams.
- If no charts are available at all, the entire charts section is omitted or replaced by a single compact page-level fallback only if product copy explicitly requires it; do not show one message per unavailable chart.
- Chart count/order remains stable for selected capable charts, with elevation first and performance/sensor charts after it.
- Tests cover a running activity, cycling activity, activity with elevation only, activity with no optional sensors, and an activity with no chartable data.

#### AV-517: Add User-Selected Activity Display Type

Dependencies: AV-101, AV-407, AV-507, AV-908

Acceptance criteria:
- The loaded viewer exposes a compact `View as` selector with `Auto` plus every meaningful user-facing `ActivitySport` presentation option: running, cycling, hiking, walking, swimming, skiing, rowing, and other. Internal `unknown` state is represented by `Auto`, not presented as a user choice.
- `Auto` uses the sport parsed from the source activity and remains the default.
- When `Auto` resolves to unknown or unsupported sport, the presentation defaults to speed when derivable and otherwise keeps only neutral overview metrics; the user can still choose another explicit presentation type.
- The selector is available even when the source explicitly declares a sport; a file marked as running can be viewed as cycling, walking, or any other supported option.
- The effective display type controls presentation defaults such as Average Pace versus Average Speed and the initially recommended chart set.
- Changing display type does not mutate `Activity.metadata.sport`, reparse the source file, change exported sport metadata, or discard chart/map range focus.
- The override belongs to the currently loaded activity and resets to `Auto` when that activity is closed or replaced.
- The control is keyboard accessible, responsive, and does not resize surrounding layout when its value changes.
- Tests cover every option, explicit running-to-cycling and cycling-to-running overrides, Auto restoration, overview changes, unchanged source metadata, unchanged export metadata, and no source reparse.

#### AV-518: Add Per-Chart Visibility Controls

Dependencies: AV-507, AV-516, AV-517

Acceptance criteria:
- The chart panel provides an accessible selector of known chart kinds using checkboxes or toggles, not a single mutually exclusive choice.
- Capability is determined only by normalized data. Activity type selects recommended defaults but never makes an otherwise derivable chart impossible.
- Running defaults to pace and running cadence when capable; cycling defaults to speed and pedal cadence when capable; shared charts such as elevation, heart rate, power, and temperature follow their documented defaults.
- Unknown or unsupported `Auto` presentation recommends speed when capable, preserving the neutral default established for ambiguous GoPro and untyped activity files.
- A user can enable speed for running, pace for cycling, and either pace or speed for walking, hiking, other, or another display type when sufficient data exists.
- Pace and speed may be displayed at the same time.
- Running cadence and pedal cadence remain separate options and may be enabled for any display type only when the corresponding normalized stream exists.
- Incapable options are disabled or omitted from the selector with an accessible reason; they never render an empty chart, placeholder message, or reserved chart space.
- Deselecting a chart removes only that chart. It does not discard the activity, selected range, map focus, x-axis mode, or other chart selections.
- Selections apply to the currently loaded activity and reset to recommendations when that activity is closed or replaced; changing `View as` reapplies recommendations only until the user explicitly customizes chart visibility.
- The control remains usable on mobile and with a long list of sensor charts without causing overflow or layout shifts.
- Tests cover sport-aware defaults, cross-sport pace/speed enabling, simultaneous pace and speed, cadence stream distinctions, select/deselect behavior, all-charts-hidden state, focused-range preservation, activity replacement, keyboard access, and responsive layout.

#### AV-513: Build Speed Series

Dependencies: AV-101, AV-401, AV-402, AV-501

Acceptance criteria:
- Speed series is technically available for any activity when speed data or sufficient distance/time data exists.
- Speed is derived from normalized points, not parser-specific GPX or FIT structures.
- Source `speedMetersPerSecond` is used when available and reliable; otherwise speed can be derived from distance/time intervals.
- Speed units are consistent with the app unit system, such as km/h or mph.
- Implausible or zero-duration intervals are filtered or represented as gaps.
- Cycling presentation shows speed by default; other presentation types may leave it hidden initially without preventing the user from enabling it.

#### AV-508: Add Chart Range Selection Gesture

Dependencies: AV-502, AV-504

Acceptance criteria:
- User can press on a chart, drag horizontally, and release to select a range.
- Selection works with both distance and time x-axis modes.
- Very small drags are treated as clicks or ignored, not accidental zooms.
- Reverse drags normalize start/end correctly.
- The selected range is visually indicated before release and after selection.
- Touch and pointer events are considered so the interaction can work on tablets and phones later.

#### AV-509: Map Chart Range to Activity Point Range

Dependencies: AV-501, AV-508

Acceptance criteria:
- Selected chart x-axis domain maps to `ActivityPointRange`.
- Mapping works for distance x-axis.
- Mapping works for time x-axis.
- Missing distance/time points are handled through nearest valid point lookup or a documented fallback.
- Unit tests cover normal, reversed, partial-data, and out-of-bounds selections.

#### AV-510: Derive Focused Activity Slice

Dependencies: AV-101, AV-509

Acceptance criteria:
- A focused activity view can be derived from the original `Activity` and selected point range.
- Original activity object is not mutated.
- Focused points are reindexed or retain original indexes according to a documented decision.
- Derived stats for the focused range can be recalculated without overwriting full-activity stats.
- Empty or invalid ranges return a typed error or no-op state.

#### AV-511: Redraw Charts for Selected Range

Dependencies: AV-510, AV-502, AV-504, AV-507

Acceptance criteria:
- When a range is selected, visible charts render only the selected activity section.
- X-axis labels and extents update to the focused range.
- Pace/cadence/speed/elevation availability is recalculated for the focused range.
- User can clear the selected range and restore the full chart through Reset View.
- The UI makes the focused range state clear without implying the original file was edited.

#### AV-512: Add Reset View Control

Dependencies: AV-510, AV-511

Acceptance criteria:
- A Reset View button is visible when the UI is focused on a selected chart range.
- Clicking Reset View clears `ActivityFocusState.selectedRange`.
- Clicking Reset View restores all visible charts to the full activity data.
- Clicking Reset View restores full-activity summary stats.
- The button is hidden or disabled when the app is already showing the full activity.
- The button label is consistent and uses the exact user-facing text `Reset View`.

### Epic E5.5: Stage 3 Client-Side Export

#### AV-550: Define Exporter Registry

Dependencies: AV-101, AV-510

Acceptance criteria:
- Export registry exposes supported output formats from normalized `Activity` data.
- Export API accepts either full activity or selected focused range.
- Export API returns a `Blob`, file name, MIME type, and warnings.
- Exporters do not read from or upload to any backend.
- Unsupported export formats return typed errors.

#### AV-551: Export Activity to GPX

Dependencies: AV-550, AV-201, AV-401, AV-402, AV-403

Acceptance criteria:
- Browser can export a normalized activity to a `.gpx` file.
- Exported GPX includes track points with latitude, longitude, elevation, and time when available.
- Exported GPX includes safe metadata such as name and creator when appropriate.
- Exporting a selected range writes only the selected activity section.
- Exported GPX can be re-imported by the app and render the same route shape.
- Export warnings identify normalized fields that GPX cannot represent cleanly.

#### AV-552: Evaluate FIT Export Strategy

Dependencies: AV-550, AV-701

Acceptance criteria:
- Decision records whether FIT export will be implemented with a browser-compatible library, a small internal encoder, or deferred.
- License, bundle size, browser compatibility, and correctness risks are documented.
- Minimal supported FIT export profile is defined before implementation.
- FIT export scope does not block GPX export.

#### AV-553: Export Activity to FIT

Dependencies: AV-550, AV-552

Acceptance criteria:
- Browser can export a normalized activity to a `.fit` file if AV-552 confirms a viable strategy.
- Exported FIT supports the agreed minimal profile, including records for time, location, distance, elevation, and available core sensors.
- Exporting a selected range writes only the selected activity section.
- Exported FIT can be parsed by the app or a known FIT validator.
- Export warnings identify fields that are omitted or approximated.
- If FIT export is not viable in the chosen stage, the task produces a documented deferral and a UI-disabled state rather than a broken export option.

#### AV-554: Add Export Controls

Dependencies: AV-550, AV-551

Acceptance criteria:
- Ready viewer layout includes export controls only after a valid activity is loaded.
- User can choose supported export format.
- If a chart range is selected, user can choose full activity or selected section export.
- Export controls show warnings before or after download when data loss is expected.
- Export controls are absent from empty, processing, and error layouts.

#### AV-555: Add Direct Format Conversion

Dependencies: AV-550, AV-551, AV-553, AV-554

Acceptance criteria:
- After a user opens any supported input format, the ready viewer offers download/export options for the other supported output formats available in the exporter registry.
- Conversion is implemented as `input file -> parser -> normalized Activity -> selected exporter`; it does not use parser-specific source-to-target shortcuts.
- The source format is not shown as the primary conversion target unless the UI labels it as a same-format rewrite/export.
- Conversion works for full activity export and for selected chart-range export when a selected range is active.
- Conversion warnings identify target-format limitations, omitted fields, approximations, and privacy removals such as device serial numbers.
- Conversion downloads through browser `Blob`/object URL APIs only and never uploads the source file, normalized activity, or converted file.
- Unsupported or unavailable target formats are hidden or disabled with a typed reason, not shown as broken controls.
- Round-trip tests cover at least GPX-to-FIT and FIT-to-GPX once both exporters are available.

### Epic E6: Map and Chart Synchronization

#### AV-601: Define Interaction State

Dependencies: AV-302, AV-502, AV-504, AV-508

Acceptance criteria:
- Shared state can represent hovered point index and selected point index.
- Shared state records the active chart kind and active x-axis mode when needed.
- Shared state can represent selected point range and whether the UI is showing the full activity or selected range.
- State is independent from parser format.
- State reset behavior is defined when a new file is loaded.

#### AV-602: Chart Hover Highlights Map

Dependencies: AV-601

Acceptance criteria:
- Hovering chart updates active point index.
- Map displays active point marker.
- Marker position is stable and performant.

#### AV-603: Map Interaction Highlights Chart

Dependencies: AV-601

Acceptance criteria:
- Hovering or clicking route/point updates active index.
- Chart displays corresponding active point.
- Interaction remains usable for dense tracks.

#### AV-604: Selected Chart Range Focuses Map

Dependencies: AV-303, AV-509, AV-510, AV-511, AV-512

Acceptance criteria:
- Selecting a chart range updates the map route to emphasize or display only that route section.
- Map fits bounds to the selected route section.
- If the selected section has insufficient location data, the map shows a clear non-blocking message.
- Reset View restores the full route and full bounds behavior.
- Selection state stays consistent when switching chart x-axis between distance and time.

#### AV-605: Focused Range Summary Stats

Dependencies: AV-404, AV-510, AV-512

Acceptance criteria:
- Summary stats can indicate whether values describe the full activity or selected range.
- Focused range stats include distance, duration, elevation gain, and start/end for the selected section when available.
- Reset View restores full-activity summary stats.
- Missing values in the selected range use the same display conventions as full-activity missing values.

### Epic E7: FIT Support

#### AV-701: Select FIT Parsing Library or Strategy

Dependencies: AV-101

Acceptance criteria:
- Decision recorded with tradeoffs.
- Browser compatibility verified.
- Bundle-size impact estimated.
- License is acceptable.

#### AV-702: Implement FIT Parser Adapter

Dependencies: AV-701

Acceptance criteria:
- Reads `.fit` files as `ArrayBuffer`.
- Extracts records into normalized `ActivityPoint[]`.
- Supports time, lat/lon, elevation, distance, HR, cadence, and power when available.
- Extracts device information from FIT metadata messages when available.
- Avoids displaying or logging sensitive stable identifiers by default.
- Emits warnings for unsupported FIT messages.

#### AV-703: FIT Fixtures and Tests

Dependencies: AV-702

Acceptance criteria:
- Includes at least one GPS FIT fixture.
- Includes at least one non-GPS FIT fixture if available.
- Unit tests confirm normalized output feeds existing stats/map/chart adapters.

#### AV-704: Sensor Summary and Chart Extensions

Dependencies: AV-702, AV-502, AV-507

Acceptance criteria:
- HR/cadence/power availability is detected.
- UI can show sensor summaries when data exists.
- Chart architecture can add additional series without rewriting GPX logic.
- FIT cadence feeds the same cadence chart used by GPX extensions or future parser inputs.

### Epic E7.5: Stage 4 TCX Import and Export

#### AV-750: Define TCX Scope and Mapping

Dependencies: AV-101, AV-550

Acceptance criteria:
- TCX import/export field mapping is documented against the normalized `Activity` model.
- Mapping covers activity sport, laps, track points, time, position, altitude, distance, heart rate, cadence, and calories when available.
- Known TCX limitations and data-loss cases are documented.
- TCX support remains browser-only.

#### AV-751: Import TCX Files

Dependencies: AV-750, AV-103

Acceptance criteria:
- `.tcx` files are detected by extension and XML root.
- Browser parses TCX without backend processing.
- TCX activities normalize into `Activity`.
- TCX route data feeds existing map, stats, chart, and focus-range flows.
- Parser tests cover valid TCX, missing optional data, and malformed TCX.

#### AV-752: Export Activity to TCX

Dependencies: AV-750, AV-550

Acceptance criteria:
- Browser can export a normalized activity to `.tcx`.
- Exported TCX includes activity, lap, track point, time, position, altitude, distance, and supported sensor data when available.
- Exporting a selected range writes only the selected activity section with coherent lap/time handling.
- Exported TCX can be re-imported by the app.
- Export warnings identify fields that TCX cannot represent cleanly.

#### AV-753: TCX Fixtures and Round-Trip Tests

Dependencies: AV-751, AV-752

Acceptance criteria:
- Includes at least one TCX fixture with GPS route data.
- Includes at least one TCX fixture with HR or cadence when available.
- Round-trip tests cover import TCX, export TCX, and re-import exported TCX.
- Tests confirm TCX data feeds existing summary, chart, and map adapters.

### Epic E7.6: Stage 5 KML Import and Cross-Format Conversion

#### AV-760: Define KML Activity Mapping and Conversion Scope

Dependencies: AV-101, AV-550

Acceptance criteria:
- Document supported KML 2.2/2.3 namespace handling and the Google `gx` extension elements required for timed tracks.
- Define mappings for `Placemark` names, `LineString` coordinates, `gx:Track` time/coordinate pairs, supported `MultiGeometry` members, altitude, route segments, and standalone `Point` placemarks.
- Decide whether standalone points extend the normalized domain as waypoints or are reported as unsupported until a format-independent waypoint model exists.
- Define deterministic behavior for multiple placemarks/tracks, mismatched `gx:Track` time and coordinate counts, missing altitude/time, invalid coordinates, and antimeridian-crossing routes.
- Publish a compatibility matrix for normalized KML data against each registered exporter, including required fields and expected loss.
- Explicitly exclude or warn for polygons, image/ground overlays, 3D models, tours, visual styles, arbitrary description HTML, and remote resources in the initial scope.
- Record `.kmz` and archive ingestion as out of scope for this milestone rather than accepting compressed files without archive-specific safety limits.

#### AV-761: Implement Safe KML Detection and Parser Adapter

Dependencies: AV-103, AV-760

Acceptance criteria:
- `.kml` files are detected by extension plus a valid KML XML root/namespace; MIME type alone is not trusted.
- Browser parses KML with structured XML APIs and normalizes supported route, timing, altitude, segment, name, and waypoint data according to `AV-760`.
- Standard `<coordinates>` tuples use longitude, latitude, optional altitude; `gx:Track` aligns `<when>` with space-separated `<gx:coord>` values.
- Multiple supported geometries preserve deterministic source order and segment boundaries without drawing fabricated connector lines.
- Parser rejects malformed XML, DTD/entity declarations, non-finite/out-of-range coordinates, and files with no usable activity geometry using typed errors or warnings.
- `NetworkLink`, icons, overlays, models, and all other external references are never fetched or evaluated.
- Parsed KML feeds the existing viewer map, summary, focused-range, Route Builder handoff, overlay, and export paths through normalized `Activity` only.

#### AV-762: Add KML Conversion Review and Target Selection

Dependencies: AV-555, AV-760, AV-761

Acceptance criteria:
- After KML import succeeds, the viewer shows route extent/preview, available summary information, and a concise list of conversion losses or unsupported source features.
- Export controls list every currently registered target whose validator accepts the normalized activity, including GPX and later FIT/TCX when their exporters are available and requirements are met.
- Incompatible targets remain disabled or omitted with an accessible reason; for example, an untimed `LineString` is not converted to a timestamp-required target by inventing times.
- Conversion follows `KML -> Activity -> selected exporter`; no KML-specific target serialization shortcuts are introduced.
- The source KML format is not offered as an output until a KML exporter is separately implemented and registered.
- Downloaded files use the normal exporter filename, warning, Blob, object-URL, and cleanup behavior.
- Homepage format status and viewer/SEO capability copy include KML only when KML import is available; they do not claim that KML export exists.

#### AV-763: Add KML Fixtures, Security Tests, and Conversion Coverage

Dependencies: AV-761, AV-762

Acceptance criteria:
- Add small synthetic fixtures for basic `LineString`, timed `gx:Track`, multiple segments/placemarks, `MultiGeometry`, optional altitude, and the chosen standalone-point behavior.
- Add malformed and hostile fixtures covering invalid coordinate tuples, mismatched track arrays, DTD/entity declarations, description markup, `NetworkLink`, and external icon/overlay/model URLs.
- Tests verify no embedded URL is requested and no KML description markup is executed or inserted as unsanitized HTML.
- Conversion tests cover KML to GPX and each other available compatible exporter; generated output is re-imported where an importer exists and compared at the normalized route level.
- Tests verify incompatible targets, field loss, unsupported geometry, and empty usable geometry produce clear warnings/errors without crashing.
- Browser tests cover drag/drop or file selection, map review, target selection, download, and no POST/PUT requests.

### Epic E8: PWA and Offline App Shell

#### AV-801: Add Web App Manifest

Dependencies: AV-001

Acceptance criteria:
- App has name, icons, theme color, and display mode.
- Install prompt works where supported.

#### AV-802: Cache App Shell

Dependencies: AV-801, AV-304

Acceptance criteria:
- App shell loads offline after first visit.
- Activity files are not cached automatically.
- Map tile offline behavior is explicitly documented as out of scope.

#### AV-803: Route-Only Offline Mode

Dependencies: AV-302, AV-802

Acceptance criteria:
- If map tiles fail, route can still render on a neutral background.
- User sees a clear map tile/network message.
- No activity data is sent to compensate for tile failure.

### Epic E9: GoPro Video Telemetry

#### AV-901: Evaluate GoPro Telemetry Extraction Strategy

Dependencies: AV-101, AV-304

Acceptance criteria:
- Evaluate `https://github.com/gopro/gpmf-parser` as the authoritative GPMF payload parser reference, including whether compiling to WebAssembly is practical for browser use.
- Evaluate `https://github.com/juanirache/gopro-telemetry` and its raw GPMF extraction dependency path for TypeScript/browser compatibility, bundle size, maintenance, and license fit.
- Evaluate `https://github.com/kmatzen/telemetrik` as a reference implementation or fixture oracle, while noting that pure Python is not a direct browser dependency for this app.
- Document how the browser will locate and read the GoPro metadata track from MP4/MOV without uploading or fully loading unnecessary video bytes into memory.
- Decide the first supported GoPro camera/video scope, expected metadata streams, and unsupported-file behavior.
- Record license, bundle-size, Web Worker, memory, and performance tradeoffs before implementation begins.

#### AV-902: Extend Format Detection for GoPro Video Files

Dependencies: AV-103, AV-901

Acceptance criteria:
- File intake recognizes candidate GoPro MP4/MOV files by extension and container/header sniffing.
- Detection distinguishes generic unsupported video from video that appears to contain GoPro/GPMF telemetry when possible.
- Unsupported video files fail with a clear typed error, not a generic parser crash.
- Detection reads only the minimum bytes needed for identification.
- Existing GPX, FIT, and TCX detection behavior is unchanged.

#### AV-903: Extract Raw GPMF Metadata in the Browser

Dependencies: AV-901, AV-902

Acceptance criteria:
- Browser-side code locates the MP4/MOV metadata track and extracts raw GPMF payloads plus timing information.
- Extraction uses `Blob.slice`, `ArrayBuffer`, streaming/ranged reads, or equivalent browser APIs to avoid loading full multi-GB videos into memory.
- Extraction runs behind an async API that can move to a Web Worker or already runs in a Worker.
- UI receives progress and supports cancellation for large files.
- No video bytes, raw telemetry payloads, file names, or extracted coordinates are uploaded.

#### AV-904: Normalize GoPro GPS Telemetry Into Activity

Dependencies: AV-101, AV-903

Acceptance criteria:
- GPS samples such as `GPS5`/`GPS9` normalize into `ActivityPoint[]` with time, latitude, longitude, altitude, speed, and quality metadata where available.
- GPS quality fields such as fix type and dilution/precision are used to drop or warn about unreliable points.
- Normalized GoPro activities feed existing stats, GeoJSON, MapLibre, chart, focus-range, and export flows without GoPro-specific UI branches.
- Missing GPS produces a useful no-route/unsupported-telemetry message while preserving other detected telemetry where useful.
- Device/camera metadata is parsed only into safe display fields; serial numbers and stable identifiers are not rendered.

#### AV-905: Surface Additional GoPro Telemetry Streams

Dependencies: AV-901, AV-903, AV-904

Acceptance criteria:
- Detects available non-GPS streams such as accelerometer, gyroscope, gravity vector, camera orientation, image orientation, temperature, ISO, shutter speed, white balance, audio level, and highlights when present.
- Defines which streams are displayed in the activity viewer, which are hidden initially, and which are exposed only through export/download.
- High-frequency streams use downsampling or windowing so charts remain responsive.
- Stream labels include units and sample rates when available.
- Unsupported streams are summarized in warnings rather than silently ignored.

#### AV-906: GoPro Telemetry Fixtures and Browser Tests

Dependencies: AV-903, AV-904

Acceptance criteria:
- Includes a small synthetic or redistributable GoPro/GPMF fixture with GPS telemetry.
- Includes at least one fixture or generated payload with missing/unreliable GPS to test warnings.
- Unit tests cover MP4/GPMF extraction, GPS normalization, quality filtering, and safe metadata handling.
- Browser tests confirm a local GoPro video fixture can be opened without upload and mapped through the same viewer pipeline.
- Performance tests or benchmarks cover a large-video simulation without requiring a large committed fixture.

#### AV-907: Add GoPro Video Telemetry Tool Page and Viewer Handoff

Dependencies: AV-012, AV-901, AV-903, AV-904

Acceptance criteria:
- Add a dedicated GoPro/video telemetry extraction route such as `/video-telemetry`; extraction does not happen inside the generic file viewer page.
- Add a `Tools` dropdown option named `Video telemetry`, `GoPro telemetry`, or similar that routes to the extraction page.
- The extraction page owns MP4/MOV file selection, drag/drop if used, extraction progress, cancellation, warnings, and extraction result summary.
- Before extraction succeeds, the page does not render the full activity viewer, map, chart panels, or export controls.
- After extraction succeeds, the page displays a clear button such as `Open in viewer` or `View activity`.
- Selecting that button navigates to the viewer and displays the extracted video telemetry as a loaded `Activity` through the existing viewer UI.
- The handoff uses client-side state only. It must not upload the video, extracted GPMF payloads, coordinates, device metadata, or normalized activity to a backend.
- If the user reloads or opens the viewer without handoff state, the viewer falls back to its normal empty upload state with a useful message if appropriate.
- Tests cover `Tools` routing to the extraction page, successful extraction-page state transition, post-success button visibility, viewer navigation with loaded extracted activity, and reload/empty-state fallback.

#### AV-908: Derive GoPro Video Speed and Add Speed/Pace Display Mode

Dependencies: AV-401, AV-402, AV-407, AV-501, AV-904, AV-907

Acceptance criteria:
- When a GoPro/video activity has reliable GPS coordinates and timestamps but no usable source speed, derive per-point or segment speed from neighboring point distance and elapsed time.
- Derived speed ignores invalid coordinates, duplicate timestamps, zero-duration intervals, paused/gap segments, and implausible jumps using the same validation philosophy as existing stats and chart series.
- Default GoPro/video activity performance display is speed, formatted in the active unit system such as km/h or mph.
- If distance and time are sufficient, the viewer lets the user switch GoPro/video performance display between speed and pace.
- Pace is formatted with the active unit system, such as min/km or min/mi.
- The switch is available for GoPro/video activities when sport is missing, ambiguous, or user-overridden because videos may represent running, walking, cycling, driving, or another movement type.
- If a sport is confidently classified as running, the existing running pace default may apply; if confidently classified as cycling, the existing cycling speed default may apply.
- Switching between speed and pace does not re-read or re-parse the video; it uses normalized points and derived metrics already in memory.
- Overview metric, chart availability, tooltip labels, and export/overlay consumers use the selected display mode where appropriate without mutating the original `Activity`.
- Tests cover source-speed present, source-speed absent with derived speed, insufficient GPS/time data, metric units, imperial units, ambiguous sport toggle, running default, cycling default, and no video reparse on toggle.

### Epic E10: Telemetry Video Overlays

#### AV-1001: Evaluate Browser Overlay and Video Export Strategy

Dependencies: AV-907

Acceptance criteria:
- Evaluate browser APIs and libraries for overlay preview and export, including Canvas/OffscreenCanvas, WebCodecs, MediaRecorder, ffmpeg.wasm, WebGL/WebGPU where useful, and plain frame-sequence export.
- Decide the first supported export modes: overlay-only transparent video, chroma-key video, image sequence, project/config JSON, and/or burned-in video.
- Document browser support, memory requirements, expected export duration limits, codec/container constraints, mobile limitations, and fallback behavior.
- Confirm whether burned-in video export is feasible without server-side transcoding for realistic GoPro clips.
- Record a phased recommendation that implements overlay-only export before burned-in video export unless feasibility results justify doing both together.

#### AV-1002: Add Telemetry Overlay Tool Page

Dependencies: AV-012, AV-907, AV-1001

Acceptance criteria:
- Add a dedicated route such as `/overlays`; overlay generation does not happen inside the generic viewer or extraction page.
- Add a `Tools` dropdown option named `Overlays`, `Telemetry overlays`, or similar that routes to the overlay page.
- Overlay page accepts handoff state from GoPro extraction containing the local video reference where still available, normalized `Activity`, auxiliary telemetry streams, timing metadata, and safe warnings.
- Overlay page also supports selecting a local video and compatible activity/telemetry data manually when handoff state is not available.
- Direct entry or reload without required local state shows a clear empty state and asks the user to select the needed local files again.
- Tests cover routing from `Tools`, handoff entry, reload fallback, and no accidental rendering of viewer-only map/chart panels before overlay data exists.

#### AV-1003: Define Overlay Timeline and Template Model

Dependencies: AV-101, AV-905, AV-1001

Acceptance criteria:
- Define a format-independent overlay timeline model that maps video time to normalized activity points and auxiliary telemetry samples.
- Define reusable overlay component types for text metrics, gauges, route/map inset, progress markers, and sensor charts.
- Template configuration includes component visibility, position, size, unit mode, style tokens, and data-source binding.
- The model supports missing data gracefully; unavailable metrics are hidden or warned instead of rendering broken placeholders.
- Unit tests cover time-to-sample interpolation, missing telemetry, activity/video offset handling, and template serialization.

#### AV-1004: Build Overlay Preview and Synchronization

Dependencies: AV-1002, AV-1003

Acceptance criteria:
- Overlay page previews the local video with a synchronized overlay layer.
- Preview supports play, pause, seek, and timeline scrub while keeping overlay values aligned to the current video time.
- User can adjust an activity/video time offset when telemetry and video are not aligned.
- Overlay rendering is responsive and does not block playback for realistic preview sizes.
- Tests cover seek synchronization, offset adjustment, visible overlay updates, and missing-data states.

#### AV-1005: Implement Overlay Template Controls

Dependencies: AV-1003, AV-1004

Acceptance criteria:
- Provide a small initial template set focused on activity videos: compact HUD, route/map inset, and metric strip.
- Let users enable/disable supported components such as speed/pace, distance, time, elevation, route/map inset, heart rate, cadence, power, and selected sensor gauges when data exists.
- Let users adjust basic layout and visual style controls without needing a full design editor.
- Controls use existing app theme/design conventions and remain usable on desktop and mobile.
- Tests cover template switching, component visibility, style persistence for the session, and unsupported metric warnings.

#### AV-1006: Export Overlay-Only Assets

Dependencies: AV-1001, AV-1003, AV-1004, AV-1005

Acceptance criteria:
- Export overlay-only output without modifying the source video.
- Support at least one editor-friendly output path from the feasibility decision, such as transparent WebM, chroma-key video, or PNG/WebP frame sequence.
- Export respects video duration, frame rate selection, resolution, unit settings, template settings, and selected telemetry offset.
- Export runs locally with progress, cancellation, and clear failure messages for unsupported browsers/codecs.
- No video frames, telemetry, generated overlay frames, or output assets are uploaded.
- Tests cover short fixture export, cancellation, unsupported-browser fallback, and generated output dimensions/duration metadata where practical.

#### AV-1007: Implement Burned-In Video Export When Feasible

Dependencies: AV-1001, AV-1004, AV-1006

Acceptance criteria:
- Implement only if `AV-1001` confirms a browser-side encoding path that is acceptable for target browsers and realistic clip sizes.
- Composite source video frames and overlay frames entirely in the browser.
- Export a downloadable video file with the overlay integrated into the image.
- Provide progress, cancellation, estimated constraints, and clear messages when the video is too large or the browser lacks required APIs/codecs.
- Preserve the original source video file; rendering produces a new user-downloaded file only.
- Tests cover a short fixture render, audio handling decision, cancellation, and no-upload privacy behavior.

#### AV-1008: Overlay Export Fixtures and Regression Tests

Dependencies: AV-1003, AV-1004, AV-1006

Acceptance criteria:
- Add small redistributable or synthetic video/telemetry fixtures suitable for automated overlay tests.
- Add deterministic render tests for overlay components at fixed timestamps.
- Add browser tests for opening the overlay page, previewing overlays, and exporting a short overlay-only asset.
- Add performance checks for longer timeline simulation without committing large videos.
- Add privacy regression tests to ensure no network requests contain video bytes, telemetry samples, rendered frames, file names, or output metadata.

#### AV-1009: Export Standalone Activity and Route Overlays

Dependencies: AV-101, AV-201, AV-1002, AV-1003, AV-1005

Acceptance criteria:
- The overlay tool accepts a normalized `Activity` through viewer handoff or local supported-file intake without requiring a source video; GPX is the first required input format.
- User can preview a static activity overlay using the same reusable template/style model as telemetry video overlays where applicable.
- User can select a route-only template and export the complete activity route on a transparent background.
- The minimum required output is a transparent PNG with configurable dimensions or preset aspect ratio, padding, route color, route width, and optional start/end markers.
- Transparent route export renders route geometry directly and does not bake external basemap tiles, provider attribution, or an opaque canvas background into the image.
- The route is fitted within the export bounds without clipping; single-point, antimeridian-crossing, empty-route, and invalid-coordinate inputs are handled explicitly.
- Export uses the complete activity by default and can use the viewer's focused activity slice when that slice is intentionally handed off.
- Generated overlays and source activity data remain in the browser; no file contents, coordinates, preview pixels, or exported images are uploaded.
- Unit tests cover route projection/bounds, transparent pixels, styling options, deterministic dimensions, and error handling; browser tests cover GPX selection or viewer handoff, preview, and download.

#### AV-1010: Customize Static Overlay Image Layout, Text, and Activity Stats

Dependencies: AV-1003, AV-1005, AV-1009

Acceptance criteria:
- The static (no-video) overlay export lets the user choose where each element sits on the image: the route, each stat, and each text block. Position is set by direct placement on the preview and by keyboard-accessible controls (nudge, snap to edge or corner, numeric offset); elements stay inside the frame and the layout does not depend on dragging alone.
- The user can add free text blocks with editable content, size, colour, alignment and weight, and remove them again.
- Stat elements available: pace or speed (the user picks which, in the reader's units), distance, duration, and date. Duration offers elapsed time and moving time where the activity has both.
- Date and time elements let the user choose a format (for example `2026-09-24`, `24 Sep 2026`, `24/09/2026`, long weekday form, with or without time), rendered in the activity's own time zone or the reader's, stated on the control.
- An element whose value the activity lacks is offered disabled with the reason, never drawn as a blank or `NaN`.
- Layout, text and format choices are part of the same serializable overlay configuration used by the video overlays where the model allows, so a layout round-trips through project JSON.
- Export stays transparent PNG with configurable dimensions; text is drawn with the canvas, not baked from a remote font, and no activity data, text or image leaves the browser.
- Unit tests cover placement clamping, each stat's value and unit formatting, each date format, missing-value handling, text escaping, and configuration round-trip; browser tests cover placing, nudging, adding text, changing a date format and downloading, with a pixel check that elements land where placed.

#### AV-1011: Build a Custom Video Overlay on a Free Canvas, With or Without a Source Video

Dependencies: AV-1003, AV-1004, AV-1005, AV-1006, AV-1007, AV-1010

Acceptance criteria:
- The overlay page offers a **custom canvas** mode for building a telemetry video overlay from an activity alone or from an activity and a source video; a video is optional, and without one the canvas is the whole output.
- The user chooses the output resolution: presets (for example 1920x1080, 1080x1920, 1080x1080, 3840x2160) and a custom width and height within stated limits. The preview keeps the chosen aspect ratio, and the layout is stored in fractions of the frame so it survives a change of resolution.
- Components are placed and moved freely on the canvas by direct manipulation, with keyboard-accessible equivalents (select, nudge, numeric position, size, layer order, duplicate, delete). Components stay inside the frame, and selection, move and resize are undoable.
- Available data components, each bound to the activity timeline (TD-041) so it changes as the video plays: speed gauge, distance display, time display (elapsed and moving), pace display, and the ones AV-1010 already defines. Each has a label, unit and number format, and is disabled with a reason when the activity lacks the data.
- Available **shapes**, as in a card behind the figures: rounded rectangle, rectangle, ellipse and line. Each has fill colour, fill transparency, border width, border colour, border transparency and, where it applies, corner radius. A shape can sit behind or in front of other components and can hold or group components so they move together.
- Text blocks and the static elements of AV-1010 are available on the same canvas, and share one placement model, so a layout made for the static image opens here and the reverse.
- The whole layout, including shapes, resolution and component bindings, is the serializable overlay configuration (project JSON), can be saved and reopened, and a layout from a built-in preset can be taken as the starting point.
- The preview renders the chosen layout over the video with the same renderer the export uses, so what is seen is what is written.
- Export goes through the existing overlay exporters at the chosen resolution: transparent PNG sequence and transparent VP9 WebM where supported (AV-1006), and burned-in video where supported (AV-1007). Without a video, the transparent exports render the timeline across the activity's duration at a chosen frame rate.
- Everything stays in the browser: no activity data, video, layout or output leaves it.
- Unit tests cover placement and resize clamping, resolution change keeping the layout proportional, shape styling and transparency, binding each data component to the timeline, a missing-data component, layout round-trip, and the shared model with AV-1010; golden renders cover each shape and each data component; browser tests cover choosing a resolution, placing and moving components, styling a shape, previewing with and without a video, and exporting, including a pixel check that components land where placed.

#### AV-1012: Export the Overlay as a Transparent VP9 WebM Where the Browser Keeps Alpha

Dependencies: AV-1001, AV-1006, AV-1011

Acceptance criteria:
- The overlay export panel offers a transparent VP9 WebM beside the PNG sequence, for the template overlays and the custom canvas alike, with or without a video.
- It is offered only where a probe at export time shows `MediaRecorder` keeps the canvas's alpha (TD-039): a short transparent clip is recorded, played back over magenta and read. Elsewhere the choice is shown disabled with the reason, and the PNG sequence stays.
- The overlay is drawn by the export's renderer on a page canvas, one frame every 1/fps seconds on the clock, so the recording takes as long as the overlay; the panel says so before it starts and asks for the tab to stay in front.
- A recording that cannot stay in step — the tab hidden, or more than a second behind — stops with the reason and keeps nothing. A stop keeps nothing.
- The finished file states its duration: the recorder leaves it out, and it is written into the segment's Info without reading the file into memory whole, moving the segment size, SeekHead and cue positions it shifts. A file that cannot be patched is still offered, with a note.
- The size is bounded by a bitrate ceiling scaled with the picture, and a recording larger than a tab can hold is refused before it starts.
- Everything stays in the browser.
- Unit tests cover the duration patch on recorder-shaped files (unknown-size clusters, block groups, a known-size segment with SeekHead and Cues, an existing Duration), the real-time loop (pacing, the last frame's length, a hidden tab, falling behind, a short hitch, a stop, a frame that fails), the plan, the capability check and the panel; a browser test records the overlay of the committed clip, checks the file's length is finite and as planned, and plays it over magenta to check what is clear stayed clear.

#### AV-1013: Export an Activity as an Image of Its Map, With the Details Below or Placed Over It

Dependencies: AV-1009, AV-1010, AV-1011, AV-1209, AV-1211

GitHub issue #14. The overlay page's still image (AV-1009, AV-1010) is drawn on a transparent background and never bakes in a basemap; the map video's still (AV-1209) has a real map but only as a frame of the video. This is the picture between them: the activity on a real map, with its details, as one image.

Acceptance criteria:
- **Where it lives:** a third thing to make on the overlay page with an activity and no video, beside the still image and the custom canvas: *A map image*. The viewer hands the open activity to it, as it does for the route overlay.
- **Basemap:** OpenFreeMap's styles or route only, said before any map is drawn (TD-064, TD-068). Never the OpenStreetMap tile servers, and not MapTiler, whose terms forbid saving its map as an image (TD-079). The provider's credit is drawn in the image.
- **The map is always seen from straight above.** It starts fitted to the route with a margin, north up, and can then be moved, zoomed and turned to any heading, never tilted; there is no 3D terrain. The route uses the map video's styles (colour, width, edge, colour by speed, elevation or heart rate) and is drawn whole, with start and finish marked.
- **Two layouts:**
  - *Map and panel:* the map on top and a panel of a chosen colour below it, holding the details the reader picks: the activity's name, the date, distance, moving time, elapsed time, elevation gain, average speed or pace, average heart rate, and the elevation profile. A detail the activity lacks is offered disabled with the reason. The panel's height follows from what is picked and the image's shape, so it is never a fixed box with empty space or crowded text.
  - *Free canvas:* the map fills the image, and the custom canvas editor (TD-062) places what goes over it, as the map video hosts it (AV-1207): shapes, text, figures for the whole activity, the date and the elevation profile, with its layout file.
- **Size and output:** landscape, portrait, square and social presets (1080 × 1350, 1200 × 630 among them) or a custom size within stated limits; a PNG, or a JPEG.
- **Privacy and requests:** the privacy trim hides the start and end from the fit, the route and the profile. Rendering waits for every tile; a failed tile is tried again and then the export stops rather than save a picture with a hole. Requests go through the export's queue, four at a time and each tile once (TD-076). Nothing is uploaded, and a route-only image asks for nothing.
- **Tests:** unit tests for the panel's layout (its height for each set of details and each image shape), the fit, and the framing at a heading; a browser test over fixture tiles that exports each layout and checks pixels (the basemap, the route's colour, the panel's colour and its text, the credit); privacy: only the chosen map host is asked, by GET, nothing of the activity is sent, and route only asks for nothing.

#### AV-1014: One File Input on the Overlay Page, Opening in the Mode That Fits

Dependencies: AV-1002, AV-1009, AV-1011, AV-1013, TD-059, TD-081

GitHub issue #16. The overlay page has a slot for the video and another for the activity, each with its own drop zone, so the reader has to know which file goes where. This task replaces them with **one input** that takes either kind, or both at once, works out what each file is, and opens the page in the mode that fits.

Acceptance criteria:
- **One input:** a single labelled drop zone and picker, *Files*, taking MP4 and MOV videos and GPX, FIT, TCX and KML activities, one or several at a time. It says what it wants from what the page holds: a video or an activity, or both, when empty; the activity when a video without telemetry is held; a video when only an activity is (and *Add a video* was asked for). Its test id is `overlay-file-input`.
- **What a file is:** decided from its first bytes where they say (an ISO base media box is a video; the FIT signature or a GPX, TCX or KML root is an activity), else from its extension. A file that is neither is refused with the reason, as the drop zone refuses one now. The video's telemetry and the activity's format are then read exactly as before (`useVideoTelemetryRead`, `parseActivityFile`).
- **Several files at once:** one pick or drop may hold one video and one activity. Two or more of one kind are all refused with a reason naming them ("Choose one video at a time: a.mp4 and b.mp4 are both videos."); a file of the other kind in the same drop is still taken. A video dropped while another is being read is refused with the reason, until that read finishes or is cancelled.
- **Opens in the mode that fits:**
  - A video with telemetry: the template overlay over the video, with its own activity, and Sync first.
  - A video without telemetry: the video held, its note beside it, and the input asking for its activity.
  - An activity only: the still image, or the mode last chosen this session under *What to make*, as now.
  - A video and an activity, together or one after the other: the template overlay (or the custom canvas, if chosen), with Sync first.
- **Each file held keeps its own line:** under the input, the video's line and the activity's line, each with its name, the details it shows now, *Choose another video* / *Choose another activity* (a picker of that kind only, test ids `overlay-video-replace` and `overlay-activity-replace`) and *Remove*, so one can be changed without the other. A new video replaces the video and keeps an activity chosen by hand; a new activity replaces the activity and keeps the video; a video's telemetry never replaces a hand-picked activity (TD-040). With both held, the drop zone gives way to the two lines.
- **Status:** a video being read shows its progress and Cancel; an activity being read says so; a failure is shown with its file's name and reason, and takes nothing else down; focus moves to what went wrong. Each is announced as the slots announce it now.
- **Handoffs unchanged:** the viewer's *Create route overlay*, *Create a map image* and *Create custom track*, and the extraction page's *Create overlays*, open in the mode they ask for.
- **Layout (TD-059):** the input never moves or is drawn anew while a file is read, so a file dropped mid-read is never lost. In the still image and map image, *Add a video* brings back the input, taking videos only; the activity is changed by Start over, as now.
- **Tests:** unit tests for what a file is (by content, by extension, neither); component tests for each row of *Opens in the mode that fits*, several files in one drop (one of each, two of a kind, a refused one), replacing and removing each, a video dropped while one is read, the input's wording in each state, and focus on a failure; the browser tests moved from `overlay-video-input` and `overlay-activity-input` to the one input.

#### AV-1015: Style a Figure's Label and Value Apart, With Spacing, Alignment, a Halo of Its Own and a Switch to Hide the Label

Dependencies: AV-1011, AV-1207, TD-059, TD-062

GitHub issue #17. A live figure on the custom canvas (a text or gauge component) is drawn as a label over a value. Both lines share one colour and one size scale, at fixed proportions, always left-aligned, with a fixed dark halo when the background is under 30 %. This task styles the two lines apart. The extras in gpx2video's reference comment on the issue are not part of this task: the unit as a third part, an icon, font weights, italic, vertical alignment, a shadow, and side-by-side layouts. Fonts are #26.

Acceptance criteria:
- **Settings per figure:** set in the canvas editor for a text or gauge component, and saved in its layout file:
  - **Show the label:** a switch. Off, only the value is drawn, centred in the box's height. The label's text is kept, so switching it back on restores it.
  - **Label size (%)** and **Value size (%)**, in place of the one *Text size (%)*.
  - **Label colour** and **Value colour**, in place of the one *Text colour*.
  - **Spacing** between the label and the value, as a share of the frame's width, so it scales with the picture.
  - **Alignment:** left, centre or right, for both lines.
  - **Halo colour** and **Halo (%)** for the halo drawn under the text on a clear background. 0 % means no halo.
- **Older layouts draw exactly as before:**
  - The value takes the existing text colour, and a missing label colour falls back to it.
  - Missing sizes, spacing, alignment and halo take today's values: the label at 0.55 em and 75 % opacity, the value at 1.1 em bold, today's gap, left-aligned, and today's halo (black at 80 %) where the background is under 30 %.
  - The label is shown.
  - No new template version: the new fields are optional within version 2.
- **One renderer:** the canvas preview and every export (PNG sequence, transparent WebM, burned-in video) draw the new settings, and so do the map video's figures, through the same renderer.
- **The box grows to fit:** when a change in the editor makes the text need more room than the box has, the box grows to hold it.
  - It grows right and down, and stops at the frame's edges: it never grows or moves past them.
  - Text that still doesn't fit is cut at the box, which is inside the frame. Nothing past the frame's edge is drawn in the preview or any export.
  - The box never shrinks by itself.
- **Tests:**
  - template round trips of the new fields, an older layout keeping its colour and defaults, and the fields within version 2;
  - renderer tests: each line's size and colour, the spacing, the alignment, the label hidden, the halo's colour and transparency, no halo at 0 %, an older layout drawing the same pixels as before, and text past the frame's edge not drawn;
  - editor tests for each control, the box growing to fit, and stopping at the frame's edge;
  - a browser test that reads an exported frame's pixels for the two colours and the halo.

#### AV-1016: Predefined Overlay Components for Cycling and Running, With Smoothing, and a Starting Layout per Sport

Dependencies: AV-1011, AV-1015, TD-080

GitHub issue #18. The canvas editor offers each figure and gauge on its own, with nothing designed for a sport. This task adds a **registry of predefined components** that can be dropped in by sport, **smoothing** for figures that jump second to second, and a starting **layout per sport**.

It builds only what can be drawn today. These entries wait for their own drawing pieces and are not offered until those land:
- dials, charts, the gradient glyph and colour, and the compass (#21);
- zones (#20);
- splits (#22);
- average-so-far figures (#39).

Acceptance criteria:
- **Registry:**
  - `src/overlay/predefined.ts` holds the entries as plain data. Each has an id, a name, a sport (`cycling`, `running` or `any`), the data it needs, and a builder that makes ordinary components with a default look, size and smoothing.
  - Adding a sport later means adding entries, not changing the editor.
- **Offered in the editor:** the *Add* list gets *Cycling*, *Running* and *Any sport* groups. An entry the activity can't supply is offered disabled with the reason, as figures are now.
- **Once added, an ordinary component:** saved in the layout file, edited with the usual controls (including AV-1015's), and drawn by the one renderer in the preview, every export and the map video.
- **Entries available now:**
  - **Cycling:** speed (figure and bar gauge, ranged from the activity's top speed), power, power 3 s average, cadence (rpm), gradient (%, smoothed), climb so far, elevation profile.
  - **Running:** pace (smoothed), heart rate, running cadence (spm), distance of the total.
  - **Any sport:** elevation profile, progress bar, route inset.
- **Climb so far:** a new live metric, the elevation gained up to this moment. It uses the same rule as the summary's elevation gain, so at the end it equals the summary's figure. It holds through a stop.
- **Smoothing:**
  - Any live figure or gauge can show the trailing average of its value over a window of 0 to 30 s. 0 is off, and a component saved without a window is off.
  - Pace is smoothed through speed, then turned back into pace.
  - The preview and every export compute it from the same timeline, so they agree, and it holds through a stop (TD-080).
  - Predefined entries set a default window: power 3 s, pace 5 s, speed 2 s, gradient 5 s, cadence 3 s. The reader can change it or turn it off per component.
- **Starting layouts:** *Cycling* and *Running* join *Start from* in the canvas editor. Each is built from the registry's entries and laid out for the frame's shape (landscape or portrait), using only entries the activity can supply.
- **Layout files:** the new fields stay within template version 2, and older layouts open unchanged.
- **Tests:**
  - every registry entry builds valid components, and one the activity lacks is disabled with its reason;
  - smoothing: the window, off, a stop, pace through speed, and the same values in the preview's and the export's renderer;
  - climb so far: rising, falling and the end equalling the summary's figure;
  - the starting layouts in both shapes, and with a missing stream;
  - a browser test that adds a predefined entry and reads its smoothed value in an exported frame.

#### AV-1017: A Documented Contract for Overlay Components, and Why Remotion Is Not Used

Dependencies: AV-1011, AV-1015, AV-1016

GitHub issue #19, first part. The issue asks for readers' own overlay components, using Remotion, and lists three blockers to settle first.

Two of them rule Remotion out (TD-085):
- its browser rendering sends a telemetry event on every render, with the IP address and the page's origin, and it "cannot be disabled";
- its terms forbid services that let end users bring their own Remotion code.

The issue's fallback stands: the app's own renderer, with a documented component contract.

This task writes that contract and its documentation. **Loading and running a reader's own component is not part of it.** Running someone else's code needs a sandbox and a change to the page's CSP, which is a security decision left to the maintainer on the issue.

Acceptance criteria:
- **Remotion decision recorded:** TD-085 quotes the pages read on 2026-11-12 for telemetry, the licence and the terms, says why each rules Remotion out for this app, and names what would have to change to look again.
- **Contract types:** in `src/overlay/contract.ts`, as TypeScript types and JSON-serialisable props, one section per kind of component:
  - **Live figures:** the value in stored units (m/s, s/km, m, bpm, W, rpm, %, s), the unit system chosen, the formatted text and label, the style including AV-1015's figure settings, the smoothing window, the box in pixels, the frame size and the video time.
  - **Gauges:** the above plus the range and the fraction within it.
  - **Along the route:** the route's shape in the box's 0..1 space, the position, the progress, and the elevation profile.
  - **Whole activity:** the summary figures, the date, and the activity's name where the file states one.
  - **Zones:** reserved and documented as coming with #20.

  Missing data is absent, never a placeholder. A draw function's signature is `(ctx, props) => void`, drawing on a 2D canvas context inside its box only.
- **One adapter:** `contractProps(...)` builds each section's props from what the renderer already resolves. A test checks that every built-in component, in every state the renderer draws, maps to valid props of its section.
- **Documentation:** in `docs/components/`, a README covering what a component is, the rules (no network, no storage, nothing outside the box, the same picture for the same props) and the status (loading readers' components is not built yet, and why). Then a page per section with a props table, units, how often props change, and a minimal example draw function. The examples are real files that a test typechecks and runs against a recording context. The canvas editor links to the README.
- **Tests:** the adapter for every built-in; props that survive `structuredClone`; absent rather than placeholder data; the examples run.

#### AV-1018: A Customisable Zones Component for Heart Rate and Power

Dependencies: AV-1015, AV-1016, AV-1017, TD-080

GitHub issue #20. A component showing which heart rate or power zone the activity is in at each moment. Its zones can be customised, and it is drawn by the one renderer everywhere. It also fills #18's zone entries and the reserved zones section of the contract (#19).

Acceptance criteria:
- **Sources:** heart rate (bpm) and power (W). The model allows other bounded figures later.
- **Zones:**
  - 2 to 10 zones, 5 by default for heart rate and 7 for power.
  - Each zone has a name, a colour and a lower bound. The bounds are absolute values, or a % of a reference: the maximum heart rate for heart rate, the FTP for power.
  - **Default heart rate zones:** 50–60, 60–70, 70–80, 80–90 and 90–100 % of the maximum.
  - **Default power zones:** Coggan's seven zones of FTP. The bounds start at 0, 56, 76, 91, 106, 121 and 151 %.
  - A value under the first zone's lower bound counts in zone 1, and one over the top counts in the last zone.
- **Shapes:** a horizontal bar, a vertical bar, a segmented arc, and a single coloured figure. Each can also show:
  - the zone's number and name;
  - the value, in bpm or W;
  - the time in each zone so far, counted as moving time is (TD-058), from the unsmoothed values.
- **Smoothing:** AV-1016's smoothing window applies to the value the zone is read from. The default is 3 s for power and 0 s for heart rate.
- **Through a stop:** the zone holds as the figure does (TD-080), so power at zero falls in zone 1. Missing data is not drawn.
- **Personal figures:**
  - The maximum heart rate and FTP are the reader's own. They are kept **in memory for the session only**, as the overlay settings are (TD-040), and never written to device storage: the theme stays the only thing this app stores.
  - A layout file includes them only if the reader ticks *Include my maximum heart rate and FTP*; the box is unticked by default.
  - A layout file that holds them offers to use them when it is opened.
- **Needs your figures:**
  - A zone set measured in % of a reference the reader hasn't entered isn't drawn. The editor says which figure it needs and offers the activity's highest value as a starting point, labelled as such.
  - Absolute bounds need no reference.
- **Editor:**
  - the source, the reference and its value, the number of zones, and each zone's name, colour and bound;
  - the shape, what to show, and smoothing;
  - the usual position, size, colours, text sizes and halo (AV-1015).
- **Everywhere:** the canvas preview, the PNG sequence, the transparent WebM, the burned-in video, the map video and the map image draw it through the one renderer. The personal figures go to the export workers with the request, and nowhere else.
- **Registry and contract:**
  - *Heart rate zones* (cycling and running) and *Power zones* (cycling) are added to AV-1016's registry.
  - The contract's zones section and `docs/components/zones.md` are written, with an example.
- **Layout files:** a new optional field within version 2. Older layouts open unchanged.
- **Tests:**
  - zone lookup at the bounds, for each source and custom bounds;
  - defaults from the maximum heart rate and FTP, and the needs-your-figures state;
  - smoothing;
  - time in zone, counted as moving time is;
  - layout round trips, with and without the personal figures;
  - a renderer test per shape;
  - the privacy guard: no storage;
  - a browser test reading an exported frame's zone colours.

#### AV-1019: Dial Gauge, Line Chart With a Cursor, Gradient Indicator and Compass

Dependencies: AV-1015, AV-1016, AV-1017, AV-1018, AV-1211, TD-080

GitHub issue #21. Four new component types, drawn by the one renderer, so the canvas preview, the PNG sequence, the transparent WebM, the burned-in video and the map video all show them alike. Each is placed, sized and saved like any other, with AV-1015's colours, text sizes and halo where it draws text.

Acceptance criteria:
- **Dial gauge** (`dial`): an arc of ticks with a needle or a marker, and the value and label in the middle.
  - For speed, pace, cadence, power, heart rate or any figure with a range.
  - **Settings:** the sweep (180° to 300°, default 240°); the range, which defaults to the activity's own range for that figure rounded to a sensible step, or can be set by hand; the major tick step and the minor ticks per major; needle or marker; the track, fill and needle colours.
  - Values beyond the range pin at its ends.
  - Smoothing (AV-1016) applies.
- **Line chart with a cursor** (`chart`): a figure against time or distance, with a cursor at the moment shown.
  - **Sources:** any live metric or camera stream with values.
  - **Settings:** the x axis (time or distance); the window (the whole activity, or N seconds or metres either side of now, with the cursor in the middle); the line and fill colours; axis labels on or off (the y range's ends, and the x window).
  - A gap in the data is a gap in the line.
  - **The elevation profile becomes a case of the chart.** Both are projected by one series projection, extended from `projectProfile`. Existing `elevationProfile` components keep their type and draw the same pixels.
- **Gradient indicator** (`gradient`): the current slope in %, with an up or down glyph and a colour by steepness.
  - **Settings:** the colour bands (editable, with defaults for descents, flat, and four climbing bands) and the glyph on or off.
  - **Grade source:** the file's recorded grade where it has one. Otherwise it is derived from elevation over the last 50 m of distance, so most GPX and FIT files have a gradient. The plain *Gradient* figure gains the derived grade too.
- **Compass / heading** (`compass`): the direction of travel.
  - **Rose style:** a rose that turns so the heading is up, with a fixed marker.
  - **Needle style:** a fixed north-up rose with a needle pointing along the heading.
  - **Settings:** the style, labelled cardinal points on or off, and the colours.
  - **The heading:** a new live metric, `heading`, the bearing from the point about 20 m back along the route to the current position.
    - It is smoothed with a circular mean (never a plain average across 0°/360°).
    - It holds through a stop (TD-080), and is absent until the activity has moved 20 m.
  - **Display:** written as a figure, in degrees with a cardinal letter.
- **Missing data is not drawn**, as for other figures.
- **Registry and contract:**
  - **AV-1016's registry gains:** *Speedometer* (cycling, a dial); *Cadence dial* (cycling); *Speed against time* (any sport, a chart); *Heart rate against time* (any sport, a chart); *Gradient indicator* (cycling, replacing the plain gradient entry); *Compass* (any sport).
  - **AV-1017's contract gains** sections or props for the four types, with docs pages and examples.
- **Layout files:** new optional fields within version 2. Older layouts open unchanged, with the elevation profile's pixels unchanged.
- **Tests:**
  - **Renderer:** the needle's angle at the range's ends and beyond; the chart cursor's position for each axis and window; a gap in the chart; the gradient's colour bands at their bounds; the compass at the four cardinal headings and across 359°/1°.
  - **Heading:** the bearing, the circular smoothing, holding through a stop, and absent before 20 m.
  - **Derived grade:** up, down, flat, and none without elevation.
  - **Editor:** each control.
  - **Layout files:** round trips.
  - **Browser:** an exported frame read for a dial and a chart.

#### AV-1020: The Answers on Issues #17 to #21: a Shape Grows With Its Figure, Reasons Grouped, the Contract Only, Start Over Clears the Figures, and Dials and Chart Windows in the Reader's Units

Dependencies: AV-1015, AV-1016, AV-1017, AV-1018, AV-1019, TD-088

GitHub issues #17, #18, #19, #20 and #21: the answers given on 12 November 2026 to the questions each build left open. What the answers kept as built is not repeated here.

Acceptance criteria:
- **A shape grows with the figure it holds (#17).** When a live figure grows to fit its label and value (AV-1015) and it is held by a shape, the shape grows right and down with it so the figure stays inside, keeping the gap the figure had from the shape's right and bottom edges, and never past the frame's edges. The shape never moves and never shrinks, its other members are untouched, and the figure and the shape change in one step that one Undo takes back. A figure that is not held, and a plain resize by hand, behave as before.
- **"Not in this activity" is grouped by reason (#18).** In the custom canvas (and so on the map video and the map image) and in the still image, each reason is written once, after the names of everything it rules out, in the order the Add list has them: "Heart rate, Heart rate zones, Heart rate against time: This activity has no heart rate." An entry with a reason of its own is a line of its own, as now.
- **The contract only (#19).** Nothing loads a reader's code at runtime. The status section of `docs/components/README.md` says this is decided, not pending: components are added to the app's code by pull request. TD-085 says so too.
- **Start over clears the maximum heart rate and FTP (#20).** The overlay page's Start over lets them go with the files, and its Undo puts them back with the files. The undo message says the figures were let go only when there were any. Nothing else clears them, and they are still never stored on the device.
- **Dials in the reader's units (#21).**
  - A dial's major ticks carry numbers, in the units the dial's figure is shown in (the component's own units, or the reader's): km/h or mph, min/km or min/mi as m:ss, bpm, W, rpm, spm.
  - The range and the major step are typed in those units, and a range found from the activity, and an automatic step, are rounded in those units, so a speed dial reads 0, 10, 20 … km/h or 0, 5, 10 … mph, not steps of a whole m/s.
  - What is stored stays in the stored units (m/s, s/km …), so a layout opens the same in either system and the contract is unchanged; switching units moves the numbers, not the needle.
  - The numbers use the dial's text colour and size and its halo, sit inside the ticks, and are left out when the dial is too small for them to be read, rather than overlapping.
- **A chart's window follows the unit system (#21).** On a distance axis the window is typed in feet when the chart's units are imperial and in metres when metric, stored in metres; a new window starts at 500 m or 1,500 ft. The window on a time axis stays in seconds.
- Tests: the shape growing with a held figure (and not otherwise, and at the frame's edge), one Undo; the grouped list in both editors; Start over and its Undo with and without figures; tick values, labels and rounding in metric and imperial for speed and pace, a typed range and step round-tripping through the stored units, labels left out on a small dial, a golden render of a labelled dial; the chart window's field in feet and metres.

#### AV-1021: A Splits Component, From the File's Laps or Every Kilometre or Mile

Dependencies: AV-1015, AV-1016, AV-1017, AV-1018, AV-1020, TD-058, TD-080

GitHub issue #22, split out of #18. A new component type, `splits`, drawn by the one renderer, so the canvas preview, the PNG sequence, the transparent WebM, the burned-in video and the map video all show it alike. It is placed, sized and saved like any other, with AV-1015's colours, text sizes and halo.

Acceptance criteria:
- **What it shows:**
  - the current split's number and its time so far;
  - the last finished split's time, with how it compares to the one before it: faster or slower, in a colour of each, compared by pace (time per distance) so splits of different lengths compare fairly; equal to the second is neither;
  - optionally a list of the last N finished splits (0 to 10, default 0), newest first, each with its number, time and the faster/slower colour;
  - optionally the pace or the average speed of the current and of each finished split, in the component's units; pace by default for running, speed otherwise.
- **Where splits come from:**
  - **The file's laps** (`activity.laps`, read from FIT lap messages and TCX `<Lap>`) where there are at least two with a start time, each lap starting at its start time;
  - **otherwise every kilometre or mile** in the component's units, or a distance the reader sets (0.1 to 100 of those units);
  - the reader chooses either when the file has laps; laps are the default then.
  - Unavailable, with the reason, when the activity has no time, or (for distance splits) no distance.
- **Rules:**
  - Split time counts moving time (the default, as the stats do: TD-058) or elapsed time, the reader's choice.
  - Through a stop (TD-080) the current split's clock follows that choice: elapsed keeps running, moving holds.
  - A split boundary is where the activity's distance along (or a lap's start time) crosses it, interpolated between points; a split cut by a segment break, or by the map video's privacy trim, is still counted and numbered by the distance along the whole activity. The last split may be short and is compared by pace.
  - The splits are found once per timeline, in O(n), and a frame costs a binary search, as the zones' time in zone is (TD-086, TD-088).
- **Customisable:** what is shown (above), the number of past splits listed, the faster and slower colours, the source and distance, the time counted, plus the usual position, size, colours, text sizes and halo.
- **Everywhere:** in the custom canvas's Add list, and as *Splits* in the Running and Cycling predefined groups (AV-1016); drawn on the map video; not offered on the map image (a still, like the dial and chart: AV-1020). Its props are a section of the component contract (`SplitsProps`, AV-1017) with a docs page and a runnable example.
- **Tests:** distance splits at the boundaries in metric and imperial and at a set distance; laps from a TCX fixture and from a FIT fixture with lap messages; elapsed and moving split times through a stop; a segment break inside a split; the faster/slower comparison including a short last split and a tie; the editor; a golden render; the contract adapter; and a browser test that exports a frame and reads the split's region.

#### AV-1022: A Privacy Trim for the Overlay's Route: Hide a Share of the Start and End, by Slider or Percentage

Dependencies: AV-1004, AV-1009, AV-1010, AV-1011, AV-1013, TD-068, TD-079

GitHub issue #24. The video overlay's route, the still image's route and the route image draw the whole route, both ends included, often at home. This hides a share of each end from everything drawn of *where* the activity went. It is the trim #23's moving map will use.

Acceptance criteria:
- **One trim for the overlay**, not one per component: *Hide from the start (%)* and *Hide from the end (%)*, each 0 (the default, nothing hidden) to 45 %, as shares of the route's distance.
  - Set with a range slider with two handles along the route and two percentage inputs, kept in step both ways: moving a handle updates its input, and typing a value moves its handle. Each handle and input is labelled and works by keyboard.
  - The distance each share hides is written beside it, in the reader's units ("8 % — 1.2 km").
  - Offered where the route is drawn: the template overlay's controls, the custom canvas, the still image and the route image.
- **What it hides:**
  - the route inset's line and marker, in the overlay preview and every export (PNG sequence, transparent WebM, burned-in video);
  - the still image's route and the route image's line and start and end markers;
  - while the moment is in a hidden stretch, the inset shows the kept route with no marker.
  - The figures (speed, distance, heart rate …) are not places and keep showing.
- **The route is cut before anything is built from it**, by the map video's own cut (`trimRoute`, TD-068): the ends are interpolated exactly that far in, and the projection, the fit and the simplification see only the kept part, so in the whole-route view the inset fits only what is kept and the hidden ends cannot be guessed from an empty margin. A segment break inside a kept part stays a break.
- **Too little left:** only a route with no length (one place) is not drawn, and the control says why. The map video's 100 m floor (`MIN_TRIMMED_ROUTE_METERS`) does not apply: shares cap at 45 % an end, so a tenth is always kept (TD-098).
- **Saved** in the layout file (and the template) as the two shares, never as places. A layout without one opens with none, within template version 2.
- **The other trims:** the map video's and map image's trims stay in metres, as their projects save them, and now show the share they hide beside them. One cut serves all three.
- Tests: the cut at chosen shares, at 0 %, at both ends at once, on a route with a segment break, and too little left; the fit using only the kept part; no marker in a hidden stretch; the editor's slider and inputs in step both ways and by keyboard; the layout round trip; the share beside the map video's and map image's trims; and a browser test whose exported frame has no line or marker in the hidden stretches.

#### AV-1023: The Route Inset as a Real Map: Styles, a Chosen Zoom Following the Position, and Heading-Up or North-Up

Dependencies: AV-1004, AV-1011, AV-1022, AV-1201, AV-1205, AV-1209, AV-1013, TD-064, TD-068, TD-076, TD-077, TD-079, TD-091

GitHub issue #23. The route inset (`routeInset`) is only the line, fitted whole and north up. It gains a view that follows the position, heading-up or north-up, and optionally a basemap drawn by the map video's own MapLibre path. The privacy trim of AV-1022 applies to all of it.

Acceptance criteria:
- **View** (per inset, every inset, with or without a map):
  - **Whole route** (today's fit of the kept route, north up), the default, so older layouts draw as before;
  - **Follow:** a zoom the reader picks (10 to 18, default 15), the position held in the centre and the route moving under it.
  - **Orientation when following:** north up, or heading up (the direction of travel up), from the timeline's smoothed heading (AV-1019), so it does not swing on GPS noise, and held through a stop (TD-080).
  - The route and marker are drawn by the renderer in Web Mercator at the camera's centre, zoom and bearing, the same projection MapLibre uses, so a line drawn over a map lies on its roads.
- **Shape and line:** square or round, a border (width and colour), the trail behind (all of it, or the last 1 to 60 minutes) and the route ahead (shown, dimmed or hidden), and the line colour and width.
- **Map** (off by default):
  - None (the line only, as today), or a basemap from the providers the map video already uses: OpenFreeMap's styles, and MapTiler's with the reader's key, the latter only for video exports (the transparent WebM and the video with the overlay drawn in), never the PNG sequence, whose frames are static images its terms forbid (TD-079).
  - No other provider is offered. Those raised on the issue (OpenStreetMap's tile servers, OpenTopoMap, Thunderforest/OpenCycleMap, Stadia, Esri, Google, Bing and IGN) have their terms read and recorded in the decision with whether each could be offered and how; none is added here.
  - Where the map is turned on, the page says that tile requests reveal the area to the provider, and how many tiles the export will ask for before it starts (the map video's count and limits, TD-076, TD-077).
  - The map's credit is drawn in the inset whenever a provider's map is shown.
  - At most two map insets in one overlay.
  - Not offered inside the map video's and map image's canvas, which are maps already; the view and orientation are.
- **Drawing:**
  - **Export:** the inset's map is drawn on the page by the map video's offscreen map and request queue (`openExportMap`, TD-064), every tile waited for before a frame is written. For each frame the worker asks the page for each map inset's picture, gets it as an `ImageBitmap`, and draws it in the inset's box under the line, the marker and the rest of the overlay. One frame at a time in memory.
  - This one path serves the PNG sequence and the video with the overlay drawn in; the transparent WebM, recorded in real time, first loads every tile its plan needs, and a frame that still cannot be drawn in time stops the recording with the reason, as now.
  - **Preview:** a live MapLibre map in the inset's box, under the overlay, moved to the same camera each frame without waiting for tiles; the page says the export waits for every tile and the preview does not.
- **Privacy trim (AV-1022):** only the kept route is drawn or framed; while the moment is in a hidden stretch the camera holds at the kept route's nearest end and no marker is drawn, so no tile is asked for a hidden stretch.
- **Saved** in the layout as the inset's settings, within template version 2; older layouts open as a whole-route, line-only inset.
- Tests: the camera (centre held while following, zoom, heading-up from the smoothed heading, held through a stop, across 359°/0°); the Mercator projection against MapLibre's at known points; the trail and the route ahead; the trim (camera held, no marker, no tile for a hidden stretch); providers per export kind (MapTiler never for the PNG sequence); the editor's controls; at most two map insets; the layout round trip; golden renders of a following, heading-up line-only inset; and browser tests over fixture tiles (never a live provider): an exported frame's pixels show the map, the route and a centred marker, every tile asked once, by GET, with nothing of the activity, and none for the trimmed ends.

#### AV-1024: Clean Up the Telemetry: an Outlier Filter, Pause Detection and Smoothing Methods

Dependencies: AV-1016, TD-058, TD-080

GitHub issue #43. A clean-up that is a **view** of the activity, never a change to the file: it drops impossible points (counted and said), detects pauses with one shared setting, and smooths the derived series with a chosen method. The same cleaned data feeds the viewer's charts and stats, the overlay, the map video and the exports.

Acceptance criteria:
- **Off by default.** With the clean-up off every figure, chart, stat and export is exactly what it is today. The settings live for the session in memory only (nothing but the theme is stored).
- **Outlier filter:**
  - A point is dropped when the position implies a speed from the previous kept point above the sport's ceiling (cycling 35 m/s as `MAX_PLAUSIBLE_CYCLING_SPEED_MPS`; running 12 m/s; walking, hiking and unknown sports use the cycling ceiling), or when its elevation is a spike (differs by more than 50 m from both neighbours, which agree within 10 m).
  - Never silent: the count dropped per reason is said beside the setting, in the activity's warnings (`cleanup_points_dropped`, info) and in every export that holds cleaned data.
  - Dropped points are removed from the cleaned activity's `points`; segments, laps and events stay consistent.
- **Pause detection:** one setting, a speed threshold (default 0.5 m/s, today's) and a minimum duration (default 0 s, today's behaviour), read by moving time (TD-058), the stops (TD-080) and the overlay's auto-pause gaps, so the three cannot disagree. A stop shorter than the minimum is counted as moving.
- **Smoothing methods** for the derived series (speed, grade, vertical speed, heading): *None*, *Moving average* and *Kalman* (a constant-velocity filter on position and speed), with a strength setting (a window of 0 to 30 s, or the Kalman's process noise). Per-component smoothing (AV-1016) still applies on top.
- **Viewer:** a *Clean-up* panel with the three settings, the count dropped, and a before/after table of distance, moving time, average and maximum speed (and elevation gain) from the raw and the cleaned activity. Reachable by keyboard, announced politely when the counts change.
- **Same data everywhere:** the viewer, the overlay page, the map video page and the exports read the one cleaned activity when the clean-up is on.
- **Exports** state in their warnings whether they hold cleaned or raw data.
- **The file is never changed**, and the raw activity stays in memory for the before view and so that turning the clean-up off restores it exactly.
- Tests cover: outliers removed from fixtures with known spikes and the count said; pause detection against a known stop, and that moving time, TD-080's stops and the overlay's gaps agree; each smoothing method against synthetic noise (error reduced, lag bounded); stats consistent with the cleaned series; off means identical output; settings kept in memory only; a component test for the panel; and exports stating cleaned or raw.

#### AV-1025: Live Figures So Far: Max and Average, Vertical Speed, Altitude Min and Max, Stopwatch and Clock

Dependencies: AV-1016, AV-1024, TD-058, TD-080, TD-081

GitHub issue #39. More live figures for the overlay, computed from the activity up to the moment shown, each a figure with label, units and decimals like the others and each a registry entry (AV-1016).

Acceptance criteria:
- **Max so far** of speed, heart rate and power.
- **Average speed so far** (over elapsed time) and **average moving speed so far** (over moving time, TD-058); **average pace so far** and **average moving pace so far** for running, written as pace.
- **Vertical speed:** the rate of ascent, smoothed, in m/min (ft/min in imperial); zero through a stop.
- **Altitude lowest and highest:** so far, and of the whole activity (as distance can be shown of the total, TD-080).
- **Stopwatch:** time from a moment, by default the start of the cut (TD-081) and otherwise the activity's start, or a moment the reader sets; it reads 0:00 before that moment.
- **Clock:** the wall-clock time at the moment shown, in the reader's time zone, UTC, or an offset the reader enters (a file carries UTC only, and no service is asked); 24-hour or 12-hour, with seconds or without, and optionally the date.
- **Through stops** the figures hold (TD-080); averages over moving time do not count stops, and use the shared pause rule (AV-1024).
- **Same values everywhere:** the preview and every export (PNG sequence, transparent WebM, burned-in video, the map video's figures) read the same values.
- **Missing data:** a figure the activity cannot supply is offered disabled with the reason, in the Add list, and in the registry the new figures are entries by sport (cycling: max speed, average speed so far, vertical speed; running: average pace so far; any: max heart rate, altitude lowest and highest, stopwatch, clock).
- A layout holding the new figures opens in an earlier build with those components left out and a warning, and the version stays 2.
- Tests cover each figure against a hand-computed fixture including through a stop and a segment break, vertical speed's smoothing, the stopwatch's start (cut, activity, chosen), the clock in two time zones and both formats, the registry entries and their reasons, the layout round trip, and a golden render of a figure with a stopwatch and a clock.

#### AV-1026: Timecode in the Overlay Exports

Dependencies: AV-1002, AV-1003, TD-081

GitHub issue #35, part of M12. The exports carry the source video's timecode, so an editor places the overlay exactly over the clip without nudging. The MOV exports (#34) and the editor guides (#38) are not built yet; this task covers the exports that exist.

Acceptance criteria:
- **Read the source's timecode** from its timecode track (`tmcd`) in the same pass that reads the telemetry, with its exact frame rate and whether it is drop-frame, as the source states it. A source with no timecode track uses the container's creation time (time of day), marked as such; a source with neither has none, and says so.
- **PNG sequence:** the metadata file holds the start timecode, the exact frame rate (as a fraction), drop-frame or not, where the timecode came from, and the cut's start (TD-081) already added in. An option numbers the frame files by source frame (`frame_012345.png`) instead of from 1, offered only where the export's frame rate is the source's.
- **Video with the overlay drawn in and the transparent WebM:** each says in its panel what timecode the picture starts at (the cut's start added). Where the container library cannot write a timecode track, the panel says the file does not hold it rather than implying it.
- **Rules:** drop-frame counting at 29.97 and 59.94 as the source states it; the start timecode moves with the cut; a source with no timecode exports none and says so, in the metadata file and the panel.
- **Privacy:** the timecode stays in the reader's own export; nothing is sent anywhere.
- Tests cover: timecode read from fixture clips (with a `tmcd` track, without one, drop-frame and non-drop), drop-frame arithmetic against known values, the start moving with the cut, the metadata file's fields, frame naming by source frame and its refusal at another frame rate, and the panels' wording.

#### AV-1027: Time-Lapse and TimeWarp Footage: Video Time Mapped to Activity Time by a Factor or the Camera's Own Timing

Dependencies: AV-1004, TD-059, TD-080, TD-081, TD-098

GitHub issue #42. Today video time maps to activity time one to one plus an offset (TD-059), so a 10× time-lapse shows the activity ten times too slow. References read for ideas only (gpx2video is GPL-3.0; no code copied).

Acceptance criteria:
- **One mapping.** Video time maps to activity time as `anchor − offset + warp(t)`, where `warp(0) = 0` and `warp` is the identity (real time), a fixed factor (`k · t`), or the camera's own timing (piecewise linear, so a TimeWarp speed ramp is followed). The preview, the sync bar, every export (PNG sequence, transparent WebM, burned-in video) and the contract adapter use this one function; a test pins that the preview and an export sample the same activity moment at the same video time under a factor and under a ramp.
- **Detection from the camera.** For a GoPro video with GPS dates, the telemetry's GPS time (real) against its sample times (video) gives the timing. When real time runs at least 1.25× video time over the clip, the video is time-lapse or TimeWarp and its timing is used, ramps included; otherwise it is real time and nothing changes (a normal video's mapping is exactly today's). Without GPS dates nothing is detected.
- **The reader's factor.** In the sync section, a *Video speed* control: *Real time*, *N× faster* (a number from 1 to 1000, with "1 second of video = N seconds of activity" said beside it) and, where detected, *From the camera's timing* (with its overall factor, e.g. "about 10×, TimeWarp ramps followed"), which is the default then; otherwise *Real time* is. Kept for the session with the offset, and cleared when another video is loaded.
- **Figures stay real.** Speed, pace, distance, elapsed time, the stopwatch and the clock are the activity's, at the mapped moment; stops (TD-080) are found in activity time. Smoothing windows stay in seconds of video (they steady what is on screen), and the docs say so.
- **Sync and cut** (TD-059, TD-081) work in video time: the video's lane spans its mapped length in activity time, steps and drags are held by that span, the cut is set in video seconds, and the sync line says the speed ("The video runs 10× faster than real time.").
- Tests cover: a fixed factor; a ramp from timing data; sync with a factor; figures unchanged by the factor (speed at a moment is the activity's); detection from a fixture whose telemetry runs 10× faster than its video, and none from the HERO7 fixture at real time; the control's choices and defaults; the browser test that sets a factor and sees the sync bar and the preview follow.

#### AV-1028: Move a Template's Components by Hand: Open Its Layout on the Custom Canvas

Dependencies: AV-1003, AV-1011, AV-1016

GitHub issue #69. A built-in template's components cannot be moved (template mode has no dragging by design), and switching to the custom canvas starts from nothing or from a template at its default settings, so the reader's layout is lost.

Acceptance criteria:
- **Edit on the canvas.** In template mode, beside the template's controls, a button *Move and resize on the canvas* opens the custom canvas holding the template's components as the reader set them: the same places and sizes at the canvas's frame, the template's style (accent and text colours, background opacity, text size) carried onto each component, the units, the components switched on and off, and the privacy trim. The canvas's frame is the video's size (else the canvas's current size). Its first frame looks the same as the template preview's at the same moment (a test compares the two renderers' drawn pixels or their resolved components).
- **Nothing lost.** The template's own controls are not changed, so going back to template mode shows the template as it was. A canvas that already held a layout is replaced as one Undo step, so Undo brings that layout back.
- **Then as the canvas.** Every component can be dragged, resized, nudged with the arrow keys and edited, as on any canvas; sync, speed (TD-099) and cut (TD-081) carry over, as they are the page's.
- **Said where it is missed.** The template preview says in its hint line that the components are moved on the canvas, next to the button.
- Tests: the conversion (each preset, style carried, components off left out, the trim carried); the button replacing a held layout in one Undo step; the template controls unchanged; a browser test that picks a template, opens it on the canvas, drags a figure and exports a PNG frame where it has moved.

#### AV-1029: Overlay Components Shown for Part of the Video, With Fades

Dependencies: AV-1011, TD-081, TD-099

GitHub issue #40. Every component is shown for the whole video. References read for ideas only (gpx2video is GPL-3.0; no code copied).

Acceptance criteria:
- **The window.** A component may carry `visibility: { from?, to?, fadeIn?, fadeOut? }`, in seconds of the video (the output's own time on the map video, and the overlay's time with no video). Absent means always shown. `from`/`to` are clamped to 0 and above with `to > from`; fades are 0 to 10 s and no longer than the window. A cut (TD-081) does not move the window, since it is in video time.
- **One rule for drawing.** The renderer draws a component at video time t only within [from, to), at an opacity that rises linearly over `fadeIn` after `from` and falls over `fadeOut` before `to`, multiplied into everything it draws. The preview and every export (PNG sequence, transparent WebM, burned-in video, map video) use it, so the same frames show it; a test pins the frame boundaries.
- **The editor.** On the canvas, a *Shown* group per component: *Always*, *From … to …* (two time fields in the video's m:ss.s, each with *Set to the playhead*), or *For N seconds from …*, and *Fade in* / *Fade out* in seconds. Outside its window the selected component is drawn faded (about 30 %) with a dashed outline on the canvas only, never in an export, and its window is marked on the canvas's time slider.
- **Layouts.** Saved in the layout file within template version 2; an older layout opens with every component always shown, unchanged.
- Tests: the window at frame boundaries, both fades and their clamps, a cut leaving the window where it is, the layout round trip and an older layout unchanged, the editor's fields and the playhead buttons, and a browser test exporting two PNG frames, one inside and one outside a figure's window.

#### AV-1030: An Image Component: Logos and Badges, With Fit Modes

Dependencies: AV-1011, AV-1029

GitHub issue #41. The overlay can draw no picture of the reader's own. References read for ideas only (gpx2video is GPL-3.0; no code copied).

Acceptance criteria:
- **Loading.** *Image* in the canvas's Add list takes a PNG, JPEG, WebP or SVG file from the device, of at most 2 MB. It is read on this device and never uploaded. A file of another kind, too large, or that fails to decode is refused with the reason.
- **In the layout.** The image is embedded in the component as a data URL, so the layout file carries it and opens it anywhere; no file path and no browser storage. A layout whose image cannot be decoded opens with a placeholder box saying so, and the export refuses to start until it is replaced or removed.
- **Fit and look.** *Contain*, *Cover* (cropped to the box), *Stretch* and *Original size* (centred, clipped to the box), and an opacity of 0 to 100 %. Otherwise an ordinary component: position, size, layer order, held by a shape (TD-062), and the timed window (AV-1029).
- **Safe.** An SVG is only ever drawn as an image (decoded through an `<img>` or `createImageBitmap`), never put into the page, so its scripts and links cannot run; it is rasterized on the page at the box's output size before it reaches an export worker.
- **The same everywhere.** The preview and every export draw the same picture, decoded before the export starts (each image once per export, handed to the worker as an `ImageBitmap`).
- Tests: each fit mode's geometry, the opacity, the refusals (type, size, decode), an SVG with a script drawn with nothing run, the layout round trip, a layout with a broken image, and a browser test reading an exported frame for the image's pixels.

#### AV-1031: The Overlay's Font: for the Layout or per Component, Bundled or the Reader's Own, Optionally Kept in the Browser

Dependencies: AV-1010, AV-1011, AV-1015

GitHub issue #26. Every text is drawn in the system font, so a layout looks different on another computer.

Acceptance criteria:
- **Choosing.** A *Font* for the whole layout (on the canvas, beside the frame) and one per text-bearing component overriding it; *System font* stays the default. Weight stays the existing bold switch.
- **Bundled fonts.** A small set served from the app itself, loaded only when chosen: Inter, Roboto Condensed, JetBrains Mono and Oswald (regular and bold, Latin subset, WOFF2), each with its licence file shipped beside it (SIL Open Font License) and listed in the app. No request to a font service; the CSP is unchanged.
- **The reader's fonts.** Load a TTF, OTF, WOFF or WOFF2 of at most 10 MB; it is read on this device, registered with `FontFace` from its bytes, and offered under its own name. A file that fails to load is refused with the reason. *Keep loaded fonts in this browser* is off by default; on, the font's bytes are kept in IndexedDB (at most 50 MB in all), listed, and each can be removed; the page says they stay in this browser only.
- **The same everywhere.** The preview, the PNG sequence, the transparent WebM, the burned-in video, the still image and the map video draw with the chosen font: the export workers register it from the same bytes (`self.fonts`) before the first frame, and an export never draws a frame in a fallback font. Boxes that grow to fit (TD-086) and the still image's layout are measured in it.
- **Layouts** save the font's name, never its file, within template version 2. A layout naming a font not available here draws in the system font and says which font is missing, with a way to load it; older layouts open unchanged.
- Tests: resolution (component over layout over system); a missing font's fallback and message; loading good, corrupt and too-large files; keeping, listing and removing, and nothing kept with the switch off; the worker registering the font before drawing; a measurement changing with the font; layout round trips and an older layout unchanged; a browser test exporting a frame with a fixture font whose text pixels differ from the system font's, with no request for a font beyond the app's own.

#### AV-1032: Still Image: the Reader's Own Captions, Values and the Date's Language

Dependencies: AV-1010, AV-1015

GitHub issue #25. The still image writes English captions and dates and the app's own values.

Acceptance criteria:
- **Caption.** Each summary figure on the still image has a *Caption* field replacing its words (empty keeps the app's), shown or hidden as now.
- **Value.** *Decimal places* (app default, 0, 1, 2), so 9.99 km can be written 10 km. *Write my own value* turns the value into a text field pre-filled with the app's value; while on, the editor marks the figure *edited by hand* and offers *Use the activity's value*. A hand-written value is never recalculated, and when the activity changes the editor says which figures were written by hand.
- **Date.** *Language* (the browser's by default, and a list of common languages) writes month and day names through `Intl.DateTimeFormat` with that locale, in each existing format; *Write my own text* does for the date what it does for a value.
- **Safe text.** Captions and hand-written values and dates are the reader's text: drawn as text only, cleaned and length-limited as free text is (`sanitizeLabel`).
- **Layouts** keep all of it within template version 2; older layouts open unchanged (the app's captions and values, English dates). The map image's panel keeps its English captions for now (a follow-up).
- Tests: a caption replaced and hidden; decimal places (9.99 → 10); a hand-written value drawn as written, the mark and the way back; date names in es, fr, de and ja for each format; sanitising and the length limit; layout round trips and an older layout unchanged; a browser test reading the exported PNG for a replaced caption and value.

#### AV-1033: Data Exports for Video Editors: After Effects mgJSON, per-Frame CSV and JSON, Captions and Markers

Dependencies: AV-1004, AV-1021, AV-1026, AV-1027, TD-059, TD-081, TD-091

GitHub issue #36 (M12, #33). An editor's own graphics cannot use the overlay's data. References read for ideas only: the gopro-telemetry package's `toMgjson` (ISC) and its linked minimal example describe the mgJSON shape, since Adobe publishes no full specification.

Acceptance criteria:
- **One panel.** *Data for editors*, beside the overlay's exports whenever there is a video and an activity (template mode and the canvas). The reader picks the figures (from those the activity has: speed, pace, distance, elapsed and moving time, elevation, climb, heart rate, cadence, power, temperature, grade, heading), the units (the reader's), and *Include positions* (off by default). Each format is one download named after the video.
- **The same moments as the video.** Values are sampled at the video's frame times over the cut (TD-081), through the one timeline (offset TD-059, speed TD-099), at the rate the PNG export would use; a frame outside the activity has no value (an empty cell, an absent sample), never a made-up one.
- **After Effects mgJSON.** One file with a dynamic data stream per chosen figure (numbers, with their pattern and range) and, when included, latitude and longitude; sampled per frame, times in the file's own clock from 0. Longer than 3 hours, it is split into parts of at most 3 hours in a ZIP, each part's start said in its name. The shape follows the published examples; a test checks the structure against a fixture written from them.
- **CSV and JSON per frame.** Frame number, video seconds, the source timecode (AV-1026) when the video has one, and each value in stored units, the units stated in the header (CSV) or a `units` object (JSON).
- **Captions.** SRT and WebVTT, one cue per second of video (or less at the cut's end), each the chosen figures written as the overlay writes them, in the reader's units.
- **Markers** for the laps and the splits (every km or mile, AV-1021), placed at the video time where each falls (through the speed's inverse, TD-099) and only those inside the cut: FCPXML (Final Cut Pro, DaVinci Resolve), FCP 7 XML (Premiere Pro imports its markers) and a Resolve EDL of markers. A format that would hold no marker is offered disabled with the reason.
- **Privacy.** Positions only when *Include positions* is on, and then only the moments the privacy trim (TD-091) keeps; nothing else of the route is written. Everything is made on the device.
- Tests: values at frame times (with an offset, a cut and a factor); a frame outside the activity; the mgJSON structure and the 3-hour split; CSV and JSON headers and units; caption timing and text; each marker file read back (XML parsed, EDL lines), only markers inside the cut; positions absent by default and trimmed when on; a browser test downloading each format.

#### AV-1034: A Transparent MOV for Video Editors (PNG Frames), and an Editor Choice in the Export Panel

Dependencies: AV-1006, AV-1026, AV-1033

GitHub issue #34 (M12, #33). The PNG sequence works everywhere but is a ZIP of thousands of files; the WebM's alpha is not read by every editor.

Acceptance criteria:
- **A MOV with PNG frames.** A QuickTime file whose video track's samples are the overlay's PNG frames (`png ` sample entry, 32-bit depth, so alpha is kept), at the exact frame rate (23.976, 29.97, 59.94 as rationals, TD-059), over the cut, with a timecode track (`tmcd`) starting at the source's timecode when it has one (AV-1026). Written by a small MOV writer of our own (the muxing library has no PNG codec), streamed to the same archive storage as the PNG sequence (OPFS, else memory), its size estimated before it starts. No audio.
- **Read back.** A test reads the file with mp4box: the codec is `png `, the frame count and duration are exact, the timecode track's start is the source's, and a sample decodes to a picture whose transparent pixels are transparent.
- **An editor choice.** In the export panel, *For: Premiere Pro / After Effects / Final Cut Pro / DaVinci Resolve / Any editor*, which picks the format recorded for that editor (MOV, PNG sequence or WebM) and says why in one sentence; the format can still be picked by hand. The record is TD-106's table, written from each editor's documentation and marked **not yet checked in the editor** until someone imports the test files.
- Not done here, and said in TD-106: ProRes 4444 (no encoder in the browser within the app's size and licence limits), HEVC with alpha, QuickTime Animation.
- Tests: the MOV's boxes and timing at 23.976, 30 and 59.94; the timecode track; alpha read back in a browser test; the editor choice picking the recorded format.

#### AV-1035: A Guide per Video Editor for the Overlay's Exports

Dependencies: AV-1033, AV-1034

GitHub issue #38 (M12, #33). Readers must find out alone how to bring the overlay into their editor.

Acceptance criteria:
- **Four guides** (Premiere Pro, After Effects, Final Cut Pro, DaVinci Resolve), as pages in the app and as Markdown in `docs/guides/`: which export to choose (AV-1034) and why; importing it (PNG sequence frame rate and alpha interpretation, the MOV, the data of AV-1033: mgJSON in After Effects, markers and captions); placing it over the clip by timecode (AV-1026) or the cut's start; trimming and scaling; common problems (wrong frame rate, premultiplied alpha, a sequence imported as stills, variable frame rate phone footage).
- **Honest about checking.** Each guide names the editor version its steps were written for and says, at the top, that its steps come from the editor's documentation and have not yet been checked in the editor, until someone does; screenshots are added then.
- **Linked** from the export panel's editor choice and the data panel, and from the app's navigation where other guides or help pages are; every link resolves (a test).
- Tests: the routes render; the links from the panels resolve; a docs check that every guide names a version and carries the not-yet-checked note or its screenshots.

#### AV-1036: Climbs: Found in the Activity, With the Distance and Height Left to the Top

Dependencies: AV-1016, AV-1019, AV-1025, AV-1211, TD-087

GitHub issue #71, split from #18. The elevation profile shows the whole ride but says nothing of the climb the rider is on, and nothing in the app knows where a climb starts or ends.

Acceptance criteria:
- **Finding climbs.** One pure function finds the climbs of an activity from its elevation along its distance: a climb runs from a low point to the high point that follows, gaining at least 25 m at an average grade of at least 3 %; a dip of less than 10 m on the way up does not end it, and two rises with such a dip between them are one climb. A climb never spans a recording gap (a new segment), and points with no elevation or distance are skipped as the elevation gain skips them. Each climb has its start and top (index, distance, elevation), its length, its gain and its average grade.
- **Two live figures.** *Distance to the top* (the distance left to the current climb's top, in the reader's units) and *Height to the top* (the elevation left, m or ft). On a climb they count down to 0 at its top; between climbs, and on an activity with no climb, they have no value and the figure is not drawn. They are ordinary figures (label, units, decimals, smoothing does not apply), in the canvas's Add list and in the predefined registry (*Any sport*), offered disabled with the reason when the activity has no elevation or no distance.
- **On the elevation profile.** An option *Mark the climbs* (off by default; on for the predefined profile entries) shades each climb's stretch under the profile line; while the moment is on a climb, the profile writes "1.20 km · 85 m to the top" beside the cursor, in the reader's units.
- **The same everywhere.** The preview and every export draw it through the one renderer; the map video's profile too.
- **Layouts.** The option is saved with the component within template version 2; older layouts open unchanged (no shading, no text).
- Tests: detection on flat, rolling (no climb), one long climb, two climbs split by a real descent, a short dip inside a climb, noise, a gap between segments; the figures at a climb's start, middle and top and between climbs; units; the option's round trip and an older layout unchanged; a browser test reading an exported frame for the shading and the text.

### Epic E11: Route Builder and Custom Track Export

#### AV-1101: Define Route Draft Domain Model

Dependencies: AV-101, AV-301, AV-550

Acceptance criteria:
- Define a route-draft model for planned tracks that is separate from immutable loaded `Activity` objects.
- Draft model can represent a new blank track, a track copied from an existing activity, and a track created by appending imported routes.
- Draft points preserve order and include latitude, longitude, optional elevation, optional time, optional distance, source provenance, and edit metadata where useful.
- Draft operations are pure functions where practical and do not mutate the source `Activity`.
- Draft model can generate a normalized route-oriented `Activity` or exporter input for GPX/FIT/TCX export.
- Activity-only data such as heart rate, power, calories, detailed laps, and device metadata is either intentionally dropped from planned-track drafts or explicitly retained by documented policy.
- Unit tests cover blank draft creation, activity-to-draft copy, draft-to-activity/export conversion, point ordering, and source-activity immutability.

#### AV-1102: Add Route Builder Tool Page and Navigation

Dependencies: AV-012, AV-1101

Acceptance criteria:
- Add a dedicated route such as `/route-builder`; route editing does not happen inside the generic viewer page.
- Add a `Tools` dropdown option named `Route Builder`, `Route planner`, or an agreed equivalent.
- Route Builder page has an empty/new-track state with a clear action to start a blank planned track.
- Route Builder page can receive client-side handoff state from the viewer with an editable route draft.
- Reload or direct entry without handoff state does not crash and allows starting a new draft or importing a track.
- Route Builder page uses the app theme, global header, settings modal, SEO route metadata, and responsive layout conventions.
- Tests cover route rendering, `Tools` navigation, empty/new state, handoff entry state, reload fallback, and Settings modal behavior on the page.

#### AV-1103: Add Viewer Action to Create a Custom Track

Dependencies: AV-304, AV-1101, AV-1102

Acceptance criteria:
- Ready viewer exposes a clear action such as `Create Custom Track` when the loaded activity has enough valid location points to seed a planned route.
- The action is hidden or disabled with a typed reason when the activity has no usable route geometry.
- Selecting the action creates an editable route draft from the loaded activity and opens Route Builder through client-side state.
- The original loaded activity remains unchanged and can still be viewed if the user returns.
- The action does not upload activity data, persist route data, or require an account.
- Tests cover route-capable activity, no-location activity, handoff payload shape, navigation to Route Builder, and source-activity immutability.

#### AV-1104: Implement Manual Route Point Editing

Dependencies: AV-1101, AV-1102, AV-302, AV-303

Acceptance criteria:
- Route Builder renders the draft track on MapLibre and fits bounds to the current draft.
- User can add points to the draft track from map interactions or explicit controls.
- User can remove selected individual points.
- User can move or adjust selected points if this is included in the first editing scope; otherwise the omission is documented and the UI does not imply drag-to-move support.
- Point edits update the preview route immediately without recreating the original loaded activity.
- Invalid point coordinates are rejected with non-blocking feedback.
- Editing controls are keyboard-accessible where practical and remain usable on desktop and mobile.
- Tests cover add point, remove point, optional move point, invalid coordinate rejection, preview update, and source immutability.

#### AV-1105: Implement Section Discard and Draft Repair

Dependencies: AV-1101, AV-1104

Acceptance criteria:
- User can select a contiguous section of the draft route and discard it.
- Discarding a section joins the remaining before/after points in order unless the user explicitly chooses to keep a gap.
- The UI makes the destructive edit preview clear before or immediately after applying it and provides at least an undo or explicit confirmation if the interaction is easy to trigger accidentally.
- Draft distance and preview geometry update after the section is removed.
- Edge cases such as deleting the first point, last point, entire route, or a one-point route are handled without crashes.
- Tests cover forward and reverse section selections, deleting middle/start/end/all sections, undo or confirmation behavior, and route geometry after discard.

#### AV-1106: Append Another Imported Track to Current Draft

Dependencies: AV-102, AV-103, AV-1101, AV-1102, AV-1104

Acceptance criteria:
- While editing a draft, user can import another supported track file from the Route Builder page.
- The imported file is parsed through the existing format detector and parser registry, not through a route-builder-specific parser.
- The imported activity must have usable route points; otherwise it is rejected with a clear typed error.
- Imported route points append to the end of the current draft in their original order.
- The append operation can optionally insert a visible join/gap marker if the end of the current draft and start of the imported track are far apart.
- Appending does not overwrite the current draft unless the user explicitly starts over.
- Imported file contents and appended route points are not uploaded or persisted automatically.
- Tests cover GPX append initially, later FIT/TCX append as supported, unsupported file rejection, no-route rejection, far-gap warning, ordering, and no-upload privacy behavior.

#### AV-1107: Export Planned Track for External Devices

Dependencies: AV-550, AV-551, AV-553, AV-752, AV-1101, AV-1104, AV-1106

Acceptance criteria:
- Route Builder exposes export controls only when the draft contains enough valid route geometry.
- User can export the planned track through supported exporter-registry formats, starting with GPX.
- FIT and TCX export are offered only when the exporter registry can represent the planned track correctly and communicate known limitations.
- Exported file names clearly identify route-builder/planned-track output rather than original recorded activity exports.
- Export warnings explain omitted activity-only data, missing timestamps, lost sensor fields, device metadata removal, and target-format limitations.
- Export uses browser `Blob`/object URL/download APIs only.
- Exported planned GPX can be re-imported by the viewer and render the same route shape.
- Tests cover export availability, GPX export/re-import, disabled unavailable formats, warnings, file naming, and no-upload privacy behavior.

#### AV-1108: Route Builder E2E, Accessibility, and Performance Coverage

Dependencies: AV-1102, AV-1103, AV-1104, AV-1105, AV-1106, AV-1107

Acceptance criteria:
- Browser test covers viewer loaded with a route, `Create Custom Track`, Route Builder handoff, point edit, section discard, append imported track, and GPX export.
- Browser test covers direct Route Builder entry with a new blank draft.
- Accessibility tests cover navigation, buttons, menus, dialogs, map-adjacent controls, focus states, and keyboard-safe alternatives for core edit operations.
- Responsive tests cover desktop layout and mobile layout without the large-screen sidebar.
- Performance checks cover editing and previewing drafts with large point counts, including append operations.
- Privacy regression tests confirm route-builder import, edit, append, and export flows do not upload route points, file contents, draft metadata, or exported files.

#### AV-1109: Merge Several Track Files Into One Timed Activity With Pauses

Dependencies: AV-102, AV-103, AV-1101, AV-1106, AV-1107

Acceptance criteria:
- From Route Builder the user can combine two or more recorded track files (GPX first; FIT and TCX as the parsers allow) into **one** activity that can be exported as a single track, as a separate action from the untimed planned-track export (TD-054).
- The files are ordered by their own recorded start time, oldest first, whatever order they were chosen or dropped in and whatever their file names; the order is shown, and a file with no timestamps is refused from the merge with the reason rather than placed by guess.
- The merged activity is built as if it were one recording: one track, one segment run per source, original timestamps, elevation and any sensor fields the exporter supports kept, points strictly in time order.
- The gap between the end of one file and the start of the next is treated as a **pause**: it counts in elapsed time but not in moving or timer time, adds no distance across the jump, and produces no interpolated points. A gap with a large spatial jump is warned about, not joined.
- Overlapping files (the second starts before the first ends) are refused or trimmed by an explicit, stated rule, never silently interleaved.
- Totals (distance, elapsed time, moving time, elevation gain and loss, average speed or pace) are computed over the merged activity and equal the sum of the parts, with the pauses excluded from moving time.
- The merged activity can be viewed on the page, exported through the exporter registry (GPX first; FIT and TCX where they can represent the pause correctly) with a name that identifies it as merged, and re-imported by the viewer to the same points, times and totals.
- Fixture: the two Garmin Connect cycling files recorded on 2026-09-24 near Imabari, `activity_24573607104.gpx` (5,817 points, 23:55:51Z to 02:11:48Z) and `activity_24573607127.gpx` (10,465 points, 03:26:17Z to 07:36:36Z), which are a morning ride and a continuation 74 minutes later from about the same place. Merging them yields one ride of 16,282 points with a 74-minute pause; the test must give the same result whichever file is chosen first. Committed fixtures are trimmed or synthesized copies if the originals' size or location data should not be committed.
- Nothing is uploaded or stored; the merge happens in the browser.
- Tests cover ordering independent of selection order, the pause accounting, overlap handling, a file without timestamps, totals equal to the sum of the parts, GPX export and re-import, and the no-upload privacy behaviour.

### Epic E12: Animated Route Map Video

A page of its own that turns an activity into a short animated map video, in the manner of Relive and MapDirector: the camera flies over the map, the route draws itself behind a moving marker, figures run alongside, and the result is downloaded as a video file. It reuses the overlay renderer and the burned-in encoder (E10) for everything drawn on top of the map, and MapLibre for the map itself. Everything is rendered in the browser; the only network traffic is the map tiles, and the page says so.

#### AV-1201: Evaluate Map Video Rendering, Tile Sources and Their Terms

Dependencies: AV-302, AV-1001, AV-1007

Acceptance criteria:
- A spike renders a 10-second, 30 fps, 1920x1080 flyover of a fixture ride and records the result as a decision (TD) covering: how a frame is captured (a MapLibre map driven frame by frame with `jumpTo`, waiting for every tile of that frame before the canvas is read, not recorded in real time), how it is encoded (the Mediabunny path of TD-045, H.264 MP4 first, VP9 WebM where H.264 encoding is missing), memory and time per frame, and the longest video and largest size the page will accept.
- The rendered video must be deterministic: the same activity, settings and tiles give the same frames, whatever the speed of the machine or network. A frame is never written with a tile still loading.
- The decision chooses the basemaps offered and states each one's terms: street map, satellite imagery and terrain elevation (`raster-dem`) for 3D. The OpenStreetMap tile servers' usage policy does not permit bulk or video rendering, so the default for video must be a source whose terms allow it, or a user-supplied tile URL/style with a key, or route-only with no basemap. A source that needs a key never ships a key in the bundle.
- The decision states how many tile requests a typical render makes, and whether tiles are cached for the length of a render only (never persisted).
- The decision lists what the browsers in the test matrix can do (WebGL2, WebCodecs `VideoEncoder`, H.264 and VP9 encoding, `OffscreenCanvas`), and what the page offers where they cannot.
- Open questions in docs/planning/06 for the basemap, terrain and default length are answered or carried forward with a reason.

#### AV-1202: Add the Map Video Page and Navigation

Dependencies: AV-012, AV-1201

Acceptance criteria:
- A dedicated route, such as `/map-video`, and a `Tools` entry named `Map video` or an agreed equivalent. Map videos are not made inside the viewer, the overlay page or Route Builder.
- The page opens on its file slot: an activity file chosen or dropped, read through the existing format detector and parser registry. A file without usable route points is refused with the reason.
- The viewer, Route Builder (a merged activity, AV-1109) and the video telemetry page can hand the loaded activity over in memory with an action such as `Make a map video`; a reload or direct entry without handoff does not crash and shows the file slot.
- The page says, before any tile is fetched, that the map is drawn from an online tile provider which learns the area shown, and offers route-only rendering with no basemap.
- The page uses the app header, theme, Settings modal, route SEO metadata (no file names or activity values) and responsive layout conventions; the workspace layout follows the overlay page's (TD-059).
- Tests cover the route, `Tools` navigation, the empty state, file read and refusal, handoff entry, reload fallback, and that no tile is requested before the reader has an activity on the page.

#### AV-1203: Define the Map Video Model: Timing, Camera Path and Route Reveal

Dependencies: AV-1003, AV-1201

Acceptance criteria:
- A map video is a serializable project: the activity reference, output size and fps, length, basemap, camera settings, route style, overlay layout and intro/outro choices, versioned like the overlay layout file (TD-061), saved and reopened as JSON. Activity data is never written into it.
- Video time maps to activity progress by a stated rule the user chooses: by distance (an even pace along the route) or by recorded time with pauses shortened to a fixed short beat. The mapping is monotonic, starts at the first point and ends at the last, and is computed once, not per frame.
- The camera path is pure and computed from the route: a follow camera behind the marker with a set zoom, pitch (0 to 60 degrees) and a bearing that follows the heading, smoothed over a window so it never spins on GPS noise or hairpins. A north-up option keeps bearing 0.
- The route reveal for a frame is the route up to the marker's interpolated position, so the drawn line and the marker meet exactly; the rest of the route may be shown dimmed or hidden.
- An intro flies from an overview of the whole route to the start, and an outro pulls back to the whole route; each has a length, and either can be turned off.
- A privacy trim hides a chosen distance (for example 200 m) at the start and end of the route from the drawn line, the marker, the camera and the figures, so a video need not show where someone lives.
- Unit tests cover the time mapping both ways (including a long pause and a recording with gaps), camera smoothing on a hairpin and a noisy straight, bearing wrap-around at 0/360, reveal and marker agreeing, intro/outro boundaries, the privacy trim, and the project round-trip.

#### AV-1204: Build the Map Video Preview

Dependencies: AV-1202, AV-1203

Acceptance criteria:
- A MapLibre preview at the output's aspect ratio plays the video's timeline with play, pause and a scrubber, using the same model and camera path as the export.
- Changing a setting updates the preview without re-reading the file.
- The preview may skip frames to keep up; the export never does. The page says the preview is a guide and the export is exact.
- Route-only mode draws the route and marker on the page background with no tile requests.
- The preview is keyboard-operable (play/pause, step, scrub) and usable on a phone width.
- Tests cover play/pause/scrub, settings updates, route-only mode with no tile requests, and aspect changes.

#### AV-1205: Style the Map, the Route and the Marker

Dependencies: AV-1203, AV-1204

Acceptance criteria:
- Basemap choices as decided in AV-1201 (for example dark, light, satellite, route-only), with optional 3D terrain and an exaggeration control where a terrain source is available.
- Route style: colour, width, a casing, the unrevealed part shown dimmed or hidden, and optional colouring by speed, elevation or heart rate when the stream exists (disabled with the reason when it does not).
- Marker: a dot, an arrow pointing along the heading, or a sport icon, with size and colour; an optional fading trail ("comet") behind it.
- Start and finish markers, optionally hidden with the privacy trim.
- Output size presets matching the custom canvas (1920x1080, 1080x1920, 1080x1080, 3840x2160) and a custom size within the limits AV-1201 sets.
- Map attribution required by the chosen source is always drawn in the frame and cannot be turned off.
- Tests cover each style option, colour-by availability, the attribution, and the size limits.

#### AV-1206: Add Camera Keyframes

Dependencies: AV-1203, AV-1204

Acceptance criteria:
- Besides the automatic follow camera, the user can set keyframes on the timeline: at a moment, a camera position (centre, zoom, pitch, bearing) taken from the preview's current view, with the follow camera's values as the default between keyframes.
- Between keyframes the camera eases with a stated curve; a keyframe can be moved, edited by its numbers, and deleted; changes are undoable.
- A keyframe never points the camera away from the marker so far that it leaves the frame, unless the user chooses a fixed camera for that stretch.
- Keyframes are saved in the project.
- Tests cover interpolation, easing, ordering, editing and deletion, undo, and the round-trip.

#### AV-1207: Put Figures and Graphics on the Map Video

Dependencies: AV-1011, AV-1203, AV-1204

Acceptance criteria:
- The overlay components of E10 — live figures, gauges, the progress bar, the elevation profile with a moving cursor, text, shapes and still elements — can be placed over the map with the custom canvas editor and its layout file (TD-062), bound to the map video's timeline rather than a source video's.
- During the outro a summary card can show the activity's totals (distance, time, elevation gain, average speed or pace) using the still image's figures (TD-061).
- Figures during a shortened pause show the paused values, not interpolated ones.
- The preview and the export draw the figures with the same renderer, composited over the map frame.
- Tests cover binding to the map timeline, figures during a pause, the summary card, and a golden render of a composited frame with stubbed map pixels.

#### AV-1208: Place the Reader's Photos Along the Route

Dependencies: AV-1203, AV-1204

Acceptance criteria:
- The user can add local photos (JPEG, HEIC where the browser decodes it, PNG). Each is placed on the route by its EXIF time against the activity's clock (with a clock-offset control), or by its EXIF GPS position, or by hand at a point on the route.
- When the marker reaches a photo, the video pauses its progress for a set time and shows the photo over the map with a short transition, then continues.
- A photo's EXIF location and other metadata are never written into the exported video or the project file; the project refers to photos by name only and asks for them again on reopening.
- A photo the browser cannot decode, or one with no time, position or hand placement, is listed with the reason and left out.
- Tests cover placement by time, by position and by hand, the clock offset, the pause it adds to the timeline, an undecodable photo, and that no EXIF data reaches the output.

#### AV-1209: Export the Map Video

Dependencies: AV-1201, AV-1204, AV-1205, AV-1207

Acceptance criteria:
- Export renders every frame deterministically (AV-1201) at the chosen size and fps and encodes it in the browser to MP4 (H.264) where the browser can, or WebM (VP9), as the panel offers; a still poster frame (PNG) can be saved from any moment.
- An optional local audio file (for example music) can be added; it is trimmed or faded out to the video's length. No music is bundled or fetched.
- Progress shows frames done, time left and tile loading; the export can be stopped and keeps nothing when stopped. A tile that fails after retries stops the export with the reason rather than writing a blank frame.
- The export works while the tab is in the background where the browser allows; where it cannot, the panel says so before starting.
- The file name identifies the activity and that it is a map video; output uses `Blob`/object URL downloads and the generated-export storage rules of the 25 October 2026 review (OPFS with Web Locks where available).
- Tests cover the plan (frames, length, size), MP4 and WebM where supported, the poster frame, the audio track, stopping, a failed tile, and the file name.

#### AV-1210: Map Video Fixtures, E2E, Accessibility, Performance and Privacy Coverage

Dependencies: AV-1202 to AV-1209

Acceptance criteria:
- Browser tests run against locally served fixture tiles (a small committed tile set or generated solid tiles), never a live provider.
- An end-to-end test opens the page, loads a fixture ride, chooses a size and style, adds a figure, previews, exports a short MP4 (or WebM), and checks the file's length, size and pixels at known frames: the marker and route colour where the plan puts them, and the figure's text region.
- A route-only test renders and exports with no tile requests at all.
- Accessibility tests cover the page's controls, the timeline and keyframe editing by keyboard, and focus order; responsive tests cover desktop and phone widths.
- Performance checks cover a long activity (250,000 points, the import limit) in the timing, camera and reveal computations, and the memory of a 60-second 1080p export.
- Privacy tests confirm no activity data, photo, project or output is uploaded, that tile requests are the only network traffic and only for the basemap chosen, and that the privacy trim removes the trimmed points from every frame.

#### AV-1211: An Elevation Profile With a Moving Cursor, for the Overlay and the Map Video

Dependencies: AV-1011, AV-1207

The M10 review found the elevation profile named in AV-1207's criteria was never built (TD-073).

Acceptance criteria:
- An elevation profile element can be placed with the custom canvas editor and saved in its layout file: the activity's elevation against distance, with a cursor at the current moment.
- On the overlay page it follows the video's time; over the map video it follows the marker, and through a shortened stop the cursor holds still.
- Over the map video it draws the trimmed stretch alone, so it cannot show what the privacy trim hides.
- An activity without elevation leaves the element empty and says why in the editor.
- A layout using it opens in an earlier version with that element left out and a warning, as any element it does not know is.
- Tests cover the profile's shape and cursor, the trim, a layout round trip, and a golden render.

### Epic E13: Motorsport Telemetry

Milestone M11 (GitHub #27). Race-car and track-day logs, engine and driver channels, lap timing and motorsport gauges, all on the device.

#### AV-1301: Motorsport Sport and Channels in the Activity Model

Dependencies: AV-101, AV-501, TD-002

GitHub issue #28. The activity model has no motorsport, and no RPM, gear, throttle, brake, steering or G-force.

Acceptance criteria:
- **Sport.** `motorsport` in `ActivitySport`, read from a file that states it (FIT's motor-racing and driving sports), shown wherever a sport is, and settable by hand: the viewer's activity summary offers the sport as a choice that changes the open activity for the session (never the file), and every page that reads the sport follows it.
- **Channels** on `ActivityPoint`, format-independent (TD-002): engine RPM; gear (integer, 0 neutral, -1 reverse); throttle (0–100 %); brake pressure (bar) or brake on/off (a separate field); steering angle (degrees, signed, positive to the right); lateral and longitudinal G (g, signed: positive to the right and forwards). Each has its `has…` flag in `ActivityStreams`, set as the others are.
- **Derived G.** Where no G is recorded, lateral G is derived from speed and the change of heading (v·ω/g) and longitudinal G from the change of speed (dv/dt/g), both smoothed over a stated window and held to ±5 g; recorded G always wins. Derived values are marked derived wherever they are shown (charts, figures, readouts), so they are never taken for measured.
- **Formatting** in both unit systems: RPM; gear as R, N, 1, 2…; % for throttle; bar or psi for brake pressure, On/Off for the switch; degrees with L/R for steering; g with one decimal and a sign. Used by the charts, the readouts and the overlay's figures.
- **Charts.** The viewer charts each recorded channel, and derived G with its label, as it charts heart rate or power, and offers each disabled with the reason when absent.
- **Overlay.** Each channel is an overlay metric with availability (offered disabled with the reason when absent), so #31 can build on them; plain figures for each are in the canvas's Add list.
- **Exports.** GPX, TCX and FIT keep what they can hold and the export's preservation check names what each drops (none of the three holds these channels as standard fields).
- No importer here (AV-1302); fixtures build activities directly.
- Tests: formatting in both unit systems; availability; derived G against a synthetic circle at constant speed (lateral = v²/r) and a straight-line brake (longitudinal), within tolerance; recorded G winning; the derived label; charts of the new channels; the sport chosen by hand; the export preservation messages.

#### AV-1302: Import Motorsport Data Logs: CSV/TSV With Column Mapping, Racelogic VBO and NMEA 0183

Dependencies: AV-1301, AV-104, AV-907

GitHub issue #29 (its first three parts; the app and logger exports wait for sample files, see below). CSV is recognised by extension and not read; VBO and NMEA are not recognised.

Acceptance criteria:
- **Detection** by content first, then extension (`detectFormat`): VBO by its `[header]`/`[data]` sections, NMEA by `$GP…`/`$GN…` sentences with valid checksums, CSV/TSV by a header row and a consistent delimiter. A file that is none of them says what it looks like.
- **CSV/TSV with column mapping.** Opening one shows a mapping step before the activity loads: each column to time (absolute date-time, or seconds from the start), latitude, longitude, speed, elevation, distance, heart rate, or any #28 channel, or *ignore*, with the unit where there is a choice (km/h, mph, m/s; bar, psi; g, m/s²; %; degrees), the delimiter and decimal separator detected and changeable, a preview of the first rows as read, and a sport (motorsport preselected when an engine or driver channel is mapped). Common headers are pre-mapped by name. The mapping is remembered on this device (local storage) for the same header row, keyed by the header names only, never by any value, and offered again; it can be forgotten. The privacy page says so.
- **Racelogic VBO**, from Racelogic's published description of the format: the header, the channel units and column names, the data rows, UTC time of day and the file's date where stated, positions in minutes (longitude west-positive, converted), speed in km/h, and any of the #28 channels it names.
- **NMEA 0183**: RMC and GGA (date and time, position, speed over ground, altitude, fix quality), joined by time; sentences with a bad checksum or no fix are dropped and counted.
- **Time.** Absolute where the log states it, otherwise relative to its start, so the overlay syncs it as a video with no clock (TD-059).
- **Bad values.** Units converted on import; implausible values dropped and counted in a warning (positions out of range, speed over 140 m/s, RPM below 0 or over 25,000, throttle outside 0–100, G beyond ±10, gear outside -1–12).
- **Size.** Logs are read in a worker with progress and *Stop*, as the GoPro read is; a 100 Hz log of two hours reads without blocking the page.
- **Not here, said in the TD and the issue:** RaceChrono, TrackAddict, Harry's LapTimer, AiM, MoTeC and RaceCapture exports need a real sample each, kept as a fixture with its owner's permission; until then they open through the CSV mapping. Proprietary binary formats (MoTeC `.ld`, AiM `.xrk`) are refused with how to export CSV from that software.
- Nothing leaves the device.
- Tests: each format from fixtures (synthetic files written for these tests); detection by content and extension; the mapping step, its pre-mapping and its memory per header layout (and that no value is stored); unit conversions; missing and bad values with their counts; a large log in the worker with progress and stop.

#### AV-1303: Lap and Sector Timing: the Logger's Laps or Lines Drawn on the Map, Best and Theoretical Best, and a Predictive Delta

Dependencies: AV-1301, AV-1302, AV-503

GitHub issue #30. Laps can be read from a file but not timed on a circuit, and nothing measures sectors or the gap to a best lap.

Acceptance criteria:
- **Lines on the map.** In the viewer, *Lap timing* (for any activity with times and positions) lets the reader draw a start/finish line across the track on the map (two clicks, or two points placed with the keyboard, with a text alternative giving each end's coordinates), and up to 8 sector lines; each can be moved by its ends or removed. *Point to point* mode takes a start line and a separate finish line instead (a hill climb, an autocross).
- **Crossings.** Where the route crosses a line, the time is interpolated between the two points either side (in a local flat projection). A crossing counts only in the direction of the first crossing of that line, and start/finish crossings closer than 10 s to the previous one are ignored, so GPS jitter at the line makes no lap. Nothing is timed across a recording gap.
- **Logger laps.** A motorsport activity whose file states two or more laps with times is timed by them by default (*Laps from the file*); the reader can switch to their own lines. Sectors need lines.
- **Results.** A lap list: each lap's time and its sector times, the best lap and the best of each sector marked, the theoretical best (the sum of the best sectors), the out lap (before the first crossing) and in lap (after the last) shown untimed. Times to the millisecond, and the precision said beside them (± half the log's median interval, e.g. "±0.05 s at 10 Hz"). A lap can be selected to highlight it on the map and charts, as file laps are today.
- **Predictive delta.** One pure function gives, at any moment of a timed lap, the distance along the lap, the gap to the best lap at that distance (interpolated on the best lap's distance–time), and the predicted lap time (best lap + gap); exported for #31's overlay components, and shown in the viewer's readout while hovering a lap.
- **Saved lines.** Lines are kept on this device (local storage) with the place they mark, offered again when an activity's route crosses a saved start/finish line, and listed with *Remove*; the privacy page says so. They are never put in a file or sent anywhere.
- **The privacy trim** (TD-091) never changes timing, only drawing.
- Tests: crossings on synthetic laps (direction, a near miss, GPS jitter at the line, the 10 s rule, a recording gap); interpolated crossing times; sector sums and the theoretical best; out and in laps; point to point; the predictive delta against a known lap; logger laps preferred and switchable; lines saved, offered again by place, and removed; a browser test drawing a line on the map and reading the lap list.


#### AV-1304: Motorsport Overlay Components: Tachometer, Gear, Pedal Bars, Steering, G-Force Plot, Lap Timer, Sector Times, Delta Bar, Track Map, and a Motorsport Layout

Dependencies: AV-1301, AV-1303, AV-1016, AV-1019, AV-1023

GitHub issue #31. The channels (#28) and the lap timing (#30) exist, but nothing in the overlay draws them as a motorsport video needs.

Acceptance criteria:
- **Lap data in the overlay.** The overlay timeline takes the laps it times by: the file's laps for a motorsport log that states two or more (unless the viewer's *Lap timing* chose *My lines*), else the viewer's lines when the route crosses their start line, else the newest saved set whose start line the route crosses (TD-111). This is resolved on the page and passed to every timeline that draws a moment (the preview, the canvas, every export and its worker, the map video), so all of them agree; the layout file never stores lines. The overlay page says in one line where its laps come from, or that there are none and how to draw them.
- **Tachometer.** The dial (AV-1019) gains an optional red zone (from an RPM to the end, drawn red on the arc) and an optional shift light (a lamp that lights at an RPM the reader sets, in a colour the reader sets). The registry's tachometer is a dial of engine RPM with both set from the activity's range.
- **Gear.** A large gear figure (`N`, `R`, `1`…), the existing `gear` metric, as a registry entry.
- **Pedal bars.** The bar gauge gains a vertical orientation and an optional value; the registry's throttle (green) and brake (red; pressure, else the switch as 0 or 100 %) bars use them.
- **Steering.** A new component: a wheel turned by the steering angle (positive right), with the angle written optionally.
- **G-force plot.** A new component: a friction circle with rings every 0.5 g to its range (1 to 5 g), the current point, and a fading trail over a set number of seconds (0 to 10), axis labels in g; it says "derived" when either G is derived (TD-109).
- **Lap timer.** A new component: the current lap's number and running time, the last lap and the best lap so far; nothing for an out or in lap but "Out lap" / "In lap".
- **Sector times.** A new component: the current lap's sectors as they are completed, each against the best of that sector so far, coloured faster or slower, with the word as well.
- **Delta bar.** A new component: the predictive gap to the best lap (`predictiveDelta`, TD-111) as a bar from the centre (green when ahead, red when behind, a range the reader sets) with the signed figure ("−0.42"), and optionally the predicted lap time.
- **Track map.** The route inset gains *Mark the timing lines*: the start/finish (and finish) and sector lines drawn across the route.
- **Motorsport layout.** *Start from* gains *Motorsport*, laid out for landscape (16:9) and portrait (9:16): tachometer, gear, pedal bars, G plot, lap timer, delta bar and track map, the entries the activity cannot supply left out.
- **Every component** is customisable as the others are (position, size, colours, text sizes, halo, font), smoothing is offered where a source allows it (G, steering, throttle), all are drawn by the shared renderer (preview, PNG, WebM, burned-in MP4, map video), and the registry offers them under *Motorsport*, disabled with the reason when a channel or the laps are missing.
- Tests: renderer geometry for each component (needle and red zone, shift light, gear, bar levels both ways, the wheel's angle, the friction circle's point and trail, the delta's sign and colour, the lap timer and sectors at known moments); the lap source resolved in its three ways; registry entries and their disabled states; editor controls; the layout at 16:9 and 9:16 inside the frame without overlap; a browser test reading an exported frame for the tachometer, the G plot and the delta bar.

#### AV-1305: Lap Comparison: Two Laps of One Session or Two, Aligned by Distance, on the Map, on Charts and in the Overlay

Dependencies: AV-1303, AV-1304

GitHub issue #32. A lap list says which lap was quicker but not where the time went.

Acceptance criteria:
- **Alignment.** A pure function aligns two laps by distance along the lap from the start crossing, giving at each distance both laps' times, the time delta (compared lap minus reference lap: positive is slower), and their speed, throttle and brake where recorded.
- **Choosing.** In the viewer's *Lap timing*, *Compare laps* picks a reference lap (default: the best) and a compared lap (default: the selected lap, else the last timed lap that is not the best) from the lap list.
- **Map.** Both laps drawn over the route in two colours named in a legend, with a marker on each moving together at the cursor, by distance along the lap (default) or by time into the lap.
- **Charts.** Against distance along the lap: speed, throttle and brake (where either lap has them) and the time delta, the two laps in the same two colours, with one cursor shared by the charts and the map.
- **Two sessions.** *Compare with another session* opens a second file (held in memory only); its laps are timed by the same lines, and can be the compared lap. Allowed only while timing by lines; a session whose route does not cross the start line is refused with the reason.
- **Overlay.** A *Lap comparison* registry entry under *Motorsport*: the delta bar and the track map with a ghost marker where the best lap was at the same distance (the route inset's *Ghost of the best lap*), drawn by the shared renderer.
- **Privacy.** Nothing leaves the device and nothing new is stored.
- Tests: alignment of two synthetic laps by distance; the delta curve against a known time loss in one corner; markers moving together by distance and by time; the ghost marker's position in the renderer; two sessions with the same lines, and one refused; a browser test comparing two laps.

#### AV-1306: DriftBox Logs: a VBO Whose Time Is a Lap Timer, and the DriftBox `.brd` Export, With Their Laps and G

Dependencies: AV-1302, AV-1303

GitHub issue #29 (the app and logger exports, from the first real samples: a Racelogic DriftBox / VBOX Mini session exported as `.vbo` and `.brd`). The VBO opens but its laps fall out of order, and the `.brd` is taken for a CSV whose first row is a header.

Acceptance criteria:
- **A lap-timer time column.** A VBO whose time column falls back to near zero again and again (not a midnight wrap) is read as a lap timer (`mmss.s` since the lap began, as a DriftBox writes it): each fall starts a new lap, times run on from the lap's start, and the file's laps become `ActivityLap`s (the logger's laps of TD-111, so *Lap timing* times by them by default). The time is relative (the DriftBox states no UTC time), and the first lap's timer value at the first row is kept, so lap 1 starts at 0.
- **The `.brd` export.** Detected by its content (tab-separated rows of 25 fields: a lap number, an `mm:ss.ss` lap time, then numbers, with decimal latitude and longitude in fields 8 and 9) and its extension, before the CSV sniffer; parsed in the log worker with progress and Stop as the other logs: lap number and lap time to laps and a relative time, longitudinal G (field 3, positive forwards), lateral G (field 4, positive right), speed km/h (5), latitude (8), longitude (9), height in metres (10). The heading (field 6; the activity has no heading field, it is derived from positions), the yaw rate (7) and the unused fields are not read. Motorsport sport.
- **Laps.** A lap ends where the next lap's number begins; its time is its last row's lap time (the DriftBox's own lap time). The first and last laps are listed as the file states them.
- **Sector times** stated in the `.brd` (fields 20 to 24) are not imported (sectors need lines, TD-111), and the TD says so.
- **Nothing from the real samples is committed**: fixtures are synthetic files of the same shape, small, under the repo's fixtures folder.
- Tests: a lap-timer VBO with three laps (times, laps, order, a midnight wrap still read as one), a `.brd` with three laps (detection by content and extension, fields and signs, laps, relative time), the CSV sniffer no longer taking a `.brd`, and the viewer opening the `.brd` fixture to a lap list from the file (browser test).

### Epic E14: Track Session Page

Milestone M13 (GitHub #82). A page for motorsport and track-day sessions, laid out around the laps, built on M11's logs, lap timing, overlay components and lap comparison.

#### AV-1401: The Track Session Page: Its Own File, Laps First, a Large Track Map, Channel Charts Along the Lap, and Comparison

Dependencies: AV-1302, AV-1303, AV-1305

GitHub issue #79. The viewer shows a session as it shows a ride: summary first, laps in a box, charts against the whole activity. A track day wants the laps first and every channel against distance along one lap.

Acceptance criteria:
- **Route and its own file.** `/track-session` (*Track session*), with its own drop zone, progress and Stop, and its own open activity, independent of the viewer's: opening a file on one page never replaces the other's. Entry points: a home page card, the tools menu, and *Open as a track session* in the viewer for a motorsport activity or one with laps, which hands the viewer's activity over as a copy (the viewer keeps it).
- **Session header.** The file's name, laps (timed / all), best lap, theoretical best (where sectors give one), top speed, the timing precision ("±0.05 s at 19 Hz"), the device where stated, and the sport.
- **Track map.** Large; the timing lines, the selected lap highlighted, and *Colour by*: plain, speed (a legend with the range), or gap to the reference lap while comparing (a legend, ahead and behind in words as well as colour).
- **Lap table.** The *Lap timing* box (TD-111) as the page's main element, with every behaviour it has in the viewer (file laps, lines, sectors, saved lines, the predictive readout, comparison, another session).
- **Charts along the lap.** For the selected lap (default: the best), speed, throttle, brake, RPM, gear, lateral and longitudinal G (each where recorded, G also where derived with "(derived)"), against distance along the lap, with one cursor shared by the charts and the map (pointer and keyboard). While comparing, the reference lap is drawn on each chart in the comparison's colours, with the time delta chart.
- **Shared code.** The viewer keeps its *Lap timing* and comparison; the page uses the same components, not copies. A file that has no timed route says why and what to do (draw a start/finish line, or that the file has no times or positions).
- **Privacy.** Nothing leaves the device; nothing new is stored.
- Tests: the route and the entry points; the hand-over as a copy (the viewer keeps its activity, the page's file replaced independently); the header figures on a known session; *Colour by*; one cursor across the charts and the map; a file with no timed route; a browser test opening a motorsport log fixture to the lap table, selecting a lap, and reading the charts.


#### AV-1402: Track Session Analysis: a G-G Diagram, a Sector Grid, and Corners Found Along the Lap

Dependencies: AV-1401

GitHub issue #80. The Track session page charts channels along a lap; it does not yet say how the grip was used, where each sector was lost, or what happened in each corner.

Acceptance criteria:
- **Pure analysis.** Corner finding, corner figures, the sector grid and the G-G envelope are pure functions in `src/domain/laps/` (no DOM), on the aligned rows (`LapComparison`) and the `TimingResult`. Every threshold is a named, exported constant, stated in the TD.
- **Which laps.** The *reference* is the comparison's reference lap while two laps are compared, else the lap the page charts (the one picked in the lap table, else the best). The *other* lap is the compared lap while comparing, else none.
- **G-G diagram.** An SVG friction circle (the overlay G plot's geometry: `gPlotPoint`, `gRings`, lateral across, positive right; longitudinal up, positive forwards), the range the next whole g above the lap's largest G (at least 1 g). The charted lap's points (the compared lap while comparing, else the reference) shaded by speed in the map's speed palette, with the reference lap's outline (its envelope: the largest G in each of `GG_ENVELOPE_BINS` directions) while comparing. The point at the shared cursor is marked. "(derived)" in the title when either G is derived (TD-109). A text summary (the largest braking, acceleration and cornering G of each lap shown). Shown only where the laps have both G channels (recorded or derived).
- **Sector grid.** Shown when the timing has sector lines: rows of timed laps, columns of sectors, each cell its time and its gap to the column's best (`+0.31`), the column's best said "best" in words (not colour alone), a theoretical best row, and each lap's gap to the theoretical best. A missing sector reads "—".
- **Corners.** Found on the reference lap's speed along distance (smoothed over `CORNER_SMOOTH_METERS`): a local minimum whose speed is at least `CORNER_MIN_DROP_MPS` below the highest speed on each side before the next deeper minimum (its prominence), corners closer than `CORNER_MIN_GAP_METERS` merged into the slower. Numbered 1, 2, … along the lap. A lap without a speed channel has no corners, and says so.
- **Corner figures.** For each corner and each lap shown: entry speed (at the braking point, else at the speed maximum before the corner), braking point (metres along the lap where braking starts before the apex: from the brake channel, the start of the run above `BRAKE_ON_BAR` bar or `BRAKE_ON_PERCENT` %; else from longitudinal G, the start of the run below `-BRAKE_G`; else none, "—"), minimum speed, and exit speed (`CORNER_EXIT_METERS` after the apex, or the next corner's start if sooner). While comparing, the other lap's figures beside the reference's with the difference. In a table, the reader's units.
- **Selecting a corner** (a button per corner row, keyboard reachable, `aria-pressed`) zooms the map to that corner's stretch (`focusRoute`) and the charts along the lap to the same stretch of distance; *Whole lap* (and picking another lap or comparison) clears it. The shared cursor keeps working inside the stretch.
- **Privacy.** Nothing leaves the device; nothing new is stored.
- Tests: corners on a synthetic lap with known minima (and a shallow dip that is not one, two close minima merged); braking point from brake and from G, and none; entry, minimum and exit speeds; the sector grid's bests, gaps and theoretical best, and a missing sector; the G-G points, range and the reference envelope; the page showing each section only when its data is there; a browser test opening a motorsport fixture, selecting a corner, and reading the map's and charts' zoom (the charts' distance range) and *Whole lap*.


#### AV-1403: From a Track Session to an Overlay, a Map Video or an Exported Lap

Dependencies: AV-1401, AV-1304

GitHub issue #81. The Track session page shows a session; the tools that make something of it (the overlay, the map video, the exporters) are reached only from the viewer.

Acceptance criteria:
- **One box** on the page, *Use this session*, after the analysis: the three below, each saying in a sentence what it does and that nothing is uploaded.
- **Make an overlay.** Hands the session's activity (the whole of it) to the overlay page through the overlay store's own `setActivity(activity, 'hand')`, so a video already held there stays and is lined up with it; opens the canvas (`setCanvasMode(true)`), and asks for the *Motorsport* starting layout (`START_LAYOUTS` id `motorsport`), which the canvas applies once on arrival when its draft is empty (a canvas the reader has already built is not replaced: the *Start from* select shows *Motorsport* so one press applies it). The laps the overlay times by are the page's: the hand-over resolves them as the overlay would (`resolveOverlayLapSource` from the lap timing store and the saved sets) and hands them over with the activity (the overlay store's `handedLaps`, keyed by that activity object), because the *Lap timing* box lets its lines go when the page is left; `useOverlayLapSource` returns them while that activity is the overlay's, and any other activity resolves as before.
- **Make a map video.** The map video page's `MapVideoLink` with a new origin `trackSession` (labelled "From Track session"), for the whole session or, with *Only <lap name>* ticked, the selected lap (the lap picked in the lap table, else the best), sliced with `lapPointRange` / `sliceActivity`. A lap the map video would refuse gets the page's existing refusal (no button).
- **Export the selected lap.** The viewer's `ExportPanel` with the selected lap's point range as its section, under its existing rules; the section choice is labelled with the lap's name (an optional label prop; the viewer keeps "Selected section"). Exporting the lap writes only that lap.
- **Copies.** Every hand-over passes the activity (or the lap's slice) and leaves the page's own session open; activities are not mutated.
- **Privacy.** Held in memory only; nothing stored or sent.
- Tests: the overlay page opens with the session, the canvas and the *Motorsport* layout (and does not replace a built canvas); a log with its own laps timed by *My lines* arrives timed by the lines, and another activity resolves as before; the map video opens with the session, and with a lap; an exported lap holds only that lap's points; the page keeps its session after each hand-over; a browser test of each of the three.

### Epic E15: KML Layers and the Route Builder

Milestone M14 (GitHub milestone 4). The KML layers page (`/kml-layers`) opens KMZ as well as KML, deletes single items, hands picked tracks to the Route Builder, and both pages chart the elevation of what is picked or drafted.

#### AV-1501: The KML Layers Page Opens KMZ

Dependencies: none

GitHub issue #85. Google Earth and many apps save `.kmz`, a ZIP holding a `doc.kml`; the page opens `.kml` only.

Acceptance criteria:
- **Open.** `.kmz` is accepted by the page's picker and drop zone, alone or with other files, as `.kml` is. The archive's main KML (`doc.kml` at the root, else the first `.kml` at the root, else the first `.kml` anywhere) opens through `openKml` as that file's layers, the source named after the `.kmz` file.
- **No new dependency.** A small reader of the ZIP's central directory; deflated entries inflated with `DecompressionStream('deflate-raw')`, stored entries read as they are.
- **Safety.** The archive and the entry's inflated size are held to `MAX_ACTIVITY_FILE_BYTES` (inflation stops past it); encrypted, ZIP64, multi-disk and other compression methods are refused with a plain message; nothing in the archive but the chosen KML is inflated, and nothing is written out.
- **Plain errors** in the page's existing refused-file notes: "has no KML inside", "is damaged or not a KMZ", "is too large once unpacked", "uses a ZIP feature this app does not read".
- **Saving** stays KML; a note once per KMZ that holds other files (icons, images): they are not kept.
- **Privacy.** Read in the tab; nothing uploaded.
- Not in scope: the viewer opening `.kmz` as an activity.
- Tests: the reader on a KMZ fixture (deflated and stored entries) giving the same layers as its KML; no KML; a damaged archive; the size cap; an unsupported feature; a browser test dropping the KMZ fixture and reading its layers.

#### AV-1502: Delete a Single Item Inside a Layer

Dependencies: none

GitHub issue #86. A file or a layer can be deleted, and picked lines from *Tracks*, but not one item of an opened layer.

Acceptance criteria:
- **A delete button on every item row** of an opened layer, for every kind (line, point, other), the trash icon the layer and file rows use, labelled `Delete <item name>` with the title "Delete item".
- **One model operation.** It uses `deleteFeatures`: the item leaves the layer list, *Tracks*, the picks and the map. Deleting a layer's last item removes the layer, as `deleteFeatures` already does.
- **Focus.** After a delete the focus moves to the next item's delete button, else the previous one's, else the layer's own delete button, else the file's name field (not its delete button, which has no confirmation), so a keyboard reader is not dropped to the page's top.
- No confirmation, as the page's other deletes.
- Tests: the model (one item gone, the rest and their order kept, the last item removes the layer); the page (the button per kind, the focus); a browser test deleting a point and a line and saving the KML without them.

#### AV-1503: An Elevation Chart for the KML Layers Page's Picked Tracks and the Route Builder's Route

Dependencies: none

GitHub issue #88. Neither page shows elevation.

Acceptance criteria:
- **One chart.** An elevation profile against distance in the reader's units, built on the viewer's chart code (`buildSeries`'s elevation series on a distance axis, `ActivityChart`), not a copy, with the totals under it: distance, climb, descent, highest, lowest (the viewer's climb rule where one exists).
- **KML layers page.** With lines picked in *Tracks*, under the map: the picked lines in pick order, joined as *Join* follows them (`joinPieces`), each point's KML altitude as its elevation. Hover and keyboard on the chart show a marker at that place on the KML map (a new optional `KmlMap` marker prop).
- **Route Builder.** Under the map: the draft (`draftToActivity`), updating with every edit; the same hover marker on the map (the builder's `ActivityMap` `marker`).
- **No elevation.** Where no point has an altitude, or every altitude is 0 (as Google My Maps writes it), the chart's place says "These lines have no elevation" (KML) / "This route has no elevation" (builder) instead of a flat line. Where some points have one, what is there is charted and gaps are gaps.
- **No online lookup.** Only the altitudes the file or draft holds; no elevation service.
- **Accessibility.** A text summary of the figures for screen readers; the chart's keyboard cursor.
- Tests: the profile of a known line (distance, climb, descent, extremes); no altitude; all zeros; gaps; the KML page charting picked lines; the builder charting a draft and updating on an edit; browser tests on both pages.

#### AV-1504: Send the Picked Tracks to the Route Builder

Dependencies: AV-1503

GitHub issue #87. Picked lines can be joined, split or deleted on the KML layers page, not edited as a route.

Acceptance criteria:
- **"Open in Route Builder"** in *Tracks*, enabled with at least one line picked.
- **One track.** The picked lines in pick order, joined as *Join* does (`joinPieces`), each altitude kept as elevation, as one `Activity` (the same conversion AV-1503's chart uses), named after the first line (or "<first> and N more").
- **Hand-over.** Through the Route Builder's own import (`useRouteDraftStore().importTrack`), then navigation to `/route-builder`. If a draft is already open, a dialog asks first: *Replace the draft*, *Add to the end of the draft* (the store's append), or *Cancel*. Replacing goes through the store (`clear`/new draft), not around it.
- **The KML page is unchanged** by the hand-over (its project and picks stay in the page's state while it is mounted; leaving the page loses them as today, and the button's help text says the page's work is not kept).
- **Route Builder.** The route arrives as an imported route (its source labelled "KML layers"), editable and exportable as any other, with AV-1503's chart.
- Tests: picked lines to one activity (order, reversal, altitude kept, none); replace, append and cancel; a browser test picking two lines, opening them in the Route Builder and reading the route's distance and chart.

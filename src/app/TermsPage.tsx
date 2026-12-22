import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, GITHUB_URL } from '../components/SiteFooter';
import { ROUTES } from './routes';

/**
 * AV-008. Informational route. It mounts no upload, map, chart or processing
 * component, so visiting it cannot disturb a loaded activity — the store keeps
 * it in memory while this page is shown.
 */
export function TermsPage() {
  return (
    <main className="page">
      <div className="page__inner">
        <header className="page__header">
          <h2 className="page__title">Terms and Conditions</h2>
          <p className="page__intro">
            How OpenTrack Viewer handles your files, and what it does and does not promise.
          </p>
          <p className="notice" role="note">
            <strong>Draft.</strong> This text describes how the app actually behaves, but it has
            not been reviewed by a qualified legal professional. It must be reviewed before any
            production release.
          </p>
        </header>

        <section className="prose">
          <h3 className="prose__title">Your activity files stay on your device</h3>
          <p>
            Activity files you open are read, parsed and analysed entirely in your browser. They
            are not uploaded to a server, and this app has no backend, no account system and no
            database. Opened activities are held in memory and closing the tab discards that
            in-memory activity. Generated video and overlay exports may be written to temporary
            browser storage. They are deleted when discarded or when you leave their export panel;
            after a closed tab or crash, abandoned exports are reclaimed on your next visit where
            the browser supports safe cleanup. Settings also offers deletion of abandoned exports.
            Downloads still offered in another open tab are preserved. Copies you download are
            yours to manage separately.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Maps are the exception</h3>
          <p>
            When a map is shown, your browser requests tiles from a third-party tile provider:
            OpenStreetMap for the viewer, the Route Builder and KML layers; OpenFreeMap, or MapTiler with your
            own key, for the map video, the map image and the overlay&rsquo;s route inset; and
            terrain tiles hosted on Amazon Web Services for the map video&rsquo;s 3D terrain, and for
            the elevation of a KML layers track that has none, when it is opened in the Route Builder.
            Those requests reveal the approximate area you are looking at, and are subject to that
            provider&rsquo;s own terms and privacy practices. They never include your activity
            file, your route coordinates or any other data from it. You can turn the basemap off
            in Settings, which stops these requests. The map video page starts on route only when
            it is off, and asks before using an online map there. The{' '}
            <Link className="link" to={ROUTES.privacy}>Privacy Policy</Link> says what each
            provider sees and what the app keeps in your browser.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">No warranty</h3>
          <p>
            This software is provided &ldquo;as is&rdquo;, without warranty of any kind, express
            or implied. It may contain errors, may misread a file, and may be unavailable at any
            time.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Not medical or training advice</h3>
          <p>
            Distances, durations, elevation, pace, cadence and every other figure shown are
            derived from the file you opened and are approximations. Nothing here is medical
            advice, fitness advice or a training recommendation. Do not rely on it for decisions
            about your health, and consult a qualified professional instead.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Your files are your responsibility</h3>
          <p>
            You are responsible for the files you open and for keeping your own copies. This app
            does not store, back up or recover them, and it will not modify the file you opened.
            Only open files you have the right to use.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Supported formats</h3>
          <p>
            This build reads GPX, FIT, TCX and KML, and CSV, VBO, NMEA and DriftBox BRD data logs, and can write the first three back out; a
            KML file is read for viewing and conversion, not written. A file that
            cannot be read will be reported rather than partially interpreted, and an export names
            what the chosen format could not carry. Whichever format you open, the app can only
            show what a file actually contains: fields a device did not record cannot be
            reconstructed.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Licence</h3>
          <p>
            OpenTrack Viewer is open source under the MIT License: you may use, copy, change and
            share it, keeping the copyright and licence notice. The full text is in the{' '}
            <a className="link" href={`${GITHUB_URL}/blob/main/LICENSE`} target="_blank" rel="noopener noreferrer">
              LICENSE file
            </a>
            . The bundled fonts are under the SIL Open Font License, shipped beside each font, and
            map data belongs to its providers and contributors, credited on each map.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Contact</h3>
          <p>
            OpenTrack Viewer is made by nyt87. Questions about these terms:{' '}
            <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        </section>
      </div>
    </main>
  );
}

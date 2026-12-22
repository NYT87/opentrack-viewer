import { Link } from 'react-router-dom';
import { CONTACT_EMAIL } from '../components/SiteFooter';
import { ROUTES } from './routes';

/**
 * The privacy policy. Informational, like the terms (AV-008): it mounts no upload,
 * map, chart or processing component, so visiting it cannot disturb a loaded
 * activity. It says what the app actually does, which is little: no server, no
 * account, no cookies, no analytics; the only requests that leave the device are
 * map tiles, and what is kept in the browser is listed with how to delete it.
 */
export function PrivacyPage() {
  return (
    <main className="page">
      <div className="page__inner">
        <header className="page__header">
          <h2 className="page__title">Privacy Policy</h2>
          <p className="page__intro">
            What OpenTrack Viewer collects (nothing), what it keeps in your browser, and what the
            map providers see.
          </p>
          <p className="notice" role="note">
            <strong>Draft.</strong> This text describes how the app actually behaves, but it has
            not been reviewed by a qualified legal professional. It must be reviewed before any
            production release.
          </p>
        </header>

        <section className="prose">
          <h3 className="prose__title">Nothing is collected</h3>
          <p>
            OpenTrack Viewer runs entirely in your browser. It has no server of its own, no
            account system and no database. Your activity files, videos, photos, fonts and images
            are read on your device and are never uploaded. The app sets no cookies, and uses no
            analytics, advertising, tracking or error-reporting service. We cannot see who uses
            it or what they open.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">What is kept in your browser</h3>
          <p>Only these, and only on this device:</p>
          <ul>
            <li>
              <strong>Your settings:</strong> the colour theme and whether online maps are on,
              in the browser&rsquo;s local storage, so they are the same next time.
            </li>
            <li>
              <strong>Remembered column mappings:</strong> when you open a CSV data log and leave{' '}
              <em>Remember for files with these columns</em> on (it is on by default), which column
              is what, its unit, the delimiter and the sport are kept in the browser&rsquo;s local
              storage, found again by the column names. Never a value from the file, and not the
              file&rsquo;s name. The latest 50 are kept, and <em>Forget</em> in the step removes one.
            </li>
            <li>
              <strong>Saved timing lines:</strong> when you draw lap timing lines on the map, they
              are kept in the browser&rsquo;s local storage with the place they mark (the
              coordinates of each line&rsquo;s ends, nothing from the file), so they can be offered
              again when a route crosses the same start line. The latest 20 sets are kept, and{' '}
              <em>Remove</em> in <em>Saved lines</em> deletes one. They are never put in a file or
              sent anywhere.
            </li>
            <li>
              <strong>Fonts you choose to keep:</strong> only if you turn on <em>Keep loaded fonts
              in this browser</em> (off by default), in the browser&rsquo;s IndexedDB. Each can be
              removed from the font list.
            </li>
            <li>
              <strong>Exports being made:</strong> video and overlay exports may be written to
              temporary browser storage while they are made. They are deleted when discarded or
              when you leave their panel; abandoned ones are cleaned up on your next visit, and
              Settings can delete them.
            </li>
          </ul>
          <p>
            Opened activities are held in memory only and are gone when the tab closes. A
            MapTiler key you type is held in memory only, never stored. None of this is a cookie,
            and none of it needs your consent beyond the choices you make in the app. To delete
            everything at once, clear this site&rsquo;s data in your browser&rsquo;s settings.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">What map providers see</h3>
          <p>
            Maps are the one thing that leaves your device. When a map is shown, your browser asks
            a map provider for the map tiles of the area in view. The provider receives your IP
            address, your browser&rsquo;s usual request details and which tiles were asked for,
            which reveals the approximate area being looked at. It never receives your activity
            file, your route coordinates or anything else from it. The providers are:
          </p>
          <ul>
            <li>
              <strong>OpenStreetMap</strong>, for the maps in the viewer, the Route Builder and KML layers.
            </li>
            <li>
              <strong>OpenFreeMap</strong>, or <strong>MapTiler</strong> with your own key, for
              the map video, the map image and the overlay&rsquo;s route inset, when you choose
              one of them there.
            </li>
            <li>
              <strong>Terrain tiles hosted on Amazon Web Services</strong> (an open elevation
              dataset), for the map video&rsquo;s 3D terrain, when you turn it on, and for the
              elevation of a KML layers track that has none, when you open it in the Route
              Builder with online maps on.
            </li>
          </ul>
          <p>
            Each provider handles those requests under its own terms and privacy policy. You can
            turn online maps off in Settings, and the map tools work on the route alone without
            any of these requests. Links to GitHub and to the guides&rsquo; sources open those
            sites, which have their own policies.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Your rights</h3>
          <p>
            Because nothing about you reaches us, there is nothing we hold to show, correct or
            delete. What is kept in your browser is yours to delete at any time, as described
            above.
          </p>
        </section>

        <section className="prose">
          <h3 className="prose__title">Contact</h3>
          <p>
            Questions about this policy: <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            See also the <Link className="link" to={ROUTES.terms}>Terms and Conditions</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}

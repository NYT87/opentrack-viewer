import { Link, useParams } from 'react-router-dom';
import { GUIDES, guideBySlug } from '../guides/guides';
import { Markdown } from '../guides/Markdown';
import { ROUTES } from './routes';

/**
 * AV-1035 (TD-107). The editor guides: an index and one page per guide, rendered from
 * `docs/guides/*.md`. Informational, like the Terms page: nothing here touches a loaded activity.
 */
export function GuidesIndexPage() {
  return (
    <main className="page">
      <div className="page__inner">
        <header className="page__header">
          <h2 className="page__title">Guides for video editors</h2>
          <p className="page__intro">
            How to bring the overlay’s exports into your editor. Each guide says what its steps rest on
            and that they have not yet been checked in the editor.
          </p>
        </header>
        <ul className="prose">
          {GUIDES.map((guide) => (
            <li key={guide.slug}>
              <Link className="link" to={`${ROUTES.guides}/${guide.slug}`}>
                {guide.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}

export function GuidePage() {
  const guide = guideBySlug(useParams().editor);
  if (!guide) {
    return (
      <main className="page">
        <div className="page__inner">
          <h2 className="page__title">Guide not found</h2>
          <p>
            There is no guide by that name. <Link className="link" to={ROUTES.guides}>See all guides</Link>.
          </p>
        </div>
      </main>
    );
  }
  return (
    <main className="page">
      <div className="page__inner">
        <article className="prose guide">
          <Markdown source={guide.markdown} />
        </article>
        <p>
          <Link className="link" to={ROUTES.guides}>All guides</Link>
        </p>
      </div>
    </main>
  );
}

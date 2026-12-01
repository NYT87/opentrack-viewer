import { ROUTES } from '../app/routes';
import type { EditorId } from '../overlay/export/editors';
import afterEffects from '../../docs/guides/after-effects.md?raw';
import davinciResolve from '../../docs/guides/davinci-resolve.md?raw';
import finalCutPro from '../../docs/guides/final-cut-pro.md?raw';
import premierePro from '../../docs/guides/premiere-pro.md?raw';

/**
 * AV-1035 (TD-107). One guide per video editor. The Markdown in `docs/guides/` is the only source:
 * the app imports it at build time and renders it, so the page and the file cannot disagree.
 */
export interface Guide {
  editor: Exclude<EditorId, 'any'>;
  slug: string;
  name: string;
  markdown: string;
}

export const GUIDES: readonly Guide[] = [
  { editor: 'premiere', slug: 'premiere-pro', name: 'Premiere Pro', markdown: premierePro },
  { editor: 'aftereffects', slug: 'after-effects', name: 'After Effects', markdown: afterEffects },
  { editor: 'finalcut', slug: 'final-cut-pro', name: 'Final Cut Pro', markdown: finalCutPro },
  { editor: 'resolve', slug: 'davinci-resolve', name: 'DaVinci Resolve', markdown: davinciResolve },
];

export const guideBySlug = (slug: string | undefined) => GUIDES.find((guide) => guide.slug === slug?.toLowerCase());

/** The guide's address as an href, for a link where no router is mounted. */
export const guideHref = (slug: string) => `#${ROUTES.guides}/${slug}`;
export const GUIDES_INDEX_HREF = `#${ROUTES.guides}`;

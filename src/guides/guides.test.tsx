import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EDITORS } from '../overlay/export/editors';
import { GUIDES } from './guides';
import { Markdown } from './Markdown';

/** AV-1035 (TD-107). The docs check, and the renderer's safety. */
describe('the editor guides', () => {
  it('has one guide per editor the export panel names', () => {
    expect(GUIDES.map((guide) => guide.name)).toEqual([
      'Premiere Pro',
      'After Effects',
      'Final Cut Pro',
      'DaVinci Resolve',
    ]);
  });

  for (const guide of GUIDES) {
    describe(guide.name, () => {
      it('names the version its steps were written for', () => {
        expect(guide.markdown).toMatch(new RegExp(`^Written for: ${guide.name}[^\\n]*? \\d`, 'm'));
      });

      it('says at the top that it has not been checked in the editor', () => {
        // The standard sentence where the steps come from the documentation; the Adobe guides, whose
        // pages could not be read, say they do not. Screenshots do not waive it (the renderer has no images).
        const note = new RegExp(
          `(These steps (come from|do not come from)|Only the choice of export comes from) ${guide.name}'s documentation.*(have not yet been checked|none of it has yet been checked) in ${guide.name}\\.( Screenshots will be added when they are\\.)?`,
        );
        expect(guide.markdown.split('## ')[0]!).toMatch(note);
        expect(guide.markdown).not.toMatch(/!\[[^\]]*\]\(/);
      });

      it('keeps the required sections', () => {
        for (const heading of ['Which export to choose', 'Import', 'Place it over the clip', 'Trim and scale', 'Common problems', 'Sources']) {
          expect(guide.markdown).toMatch(new RegExp(`^## ${heading}`, 'm'));
        }
      });

      it('names the export format the panel picks for this editor', () => {
        const format = EDITORS.find((entry) => entry.id === guide.editor)?.format;
        const name = format === 'mov' ? 'Transparent MOV (PNG frames)' : 'PNG sequence (ZIP)';
        expect(guide.markdown.split('## Import')[0]).toContain(`It picks **${name}**`);
      });

      it('renders with no Markdown left over', () => {
        const { container } = render(<Markdown source={guide.markdown} />);
        expect(container.textContent).not.toMatch(/\*\*|`|\]\(/);
      });

      it('lists its sources, and says what was not read', () => {
        const sources = guide.markdown.split('## Sources')[1] ?? '';
        expect(sources).toMatch(/Not read|nothing/i);
        expect(sources).toMatch(/https:\/\//);
      });

      it('holds no raw HTML', () => {
        expect(guide.markdown).not.toMatch(/<\/?[a-z][^>]*>/i);
      });
    });
  }
});

describe('Markdown', () => {
  it('terminates on lines no block rule matches, and maps ### to h4', () => {
    const { container } = render(<Markdown source={'## \n\n# T\rnext\n\n- a\u2028b\n\n### Deep\n\n#### four'} />);
    expect(container.querySelector('h4')?.textContent).toBe('Deep');
    expect(container.textContent).toContain('four');
  });

  it('drops http, data and protocol-relative links', () => {
    render(<Markdown source={'[a](http://x.test) [b](data:text/html,x) [c](//x.test)'} />);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('renders headings, lists, bold, code and https links', () => {
    render(
      <Markdown
        source={'# Title\n\nSome **bold** and `code` with [a link](https://example.com/x).\n\n1. one\n2. two\n\n- a\n- b'}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Title' })).toBeInTheDocument();
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    expect(screen.getByText('code').tagName).toBe('CODE');
    const link = screen.getByRole('link', { name: /a link/ });
    expect(link).toHaveAttribute('href', 'https://example.com/x');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('shows HTML as text and drops unsafe link targets', () => {
    const { container } = render(
      <Markdown source={'<img src=x onerror=alert(1)> [bad](javascript:alert(1)) [ok](#/guides)'} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(screen.queryByRole('link', { name: 'bad' })).toBeNull();
    expect(container.textContent).toContain('bad');
    expect(screen.getByRole('link', { name: /ok/ })).toHaveAttribute('href', '#/guides');
  });
});

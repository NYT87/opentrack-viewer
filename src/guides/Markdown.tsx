import type { ReactNode } from 'react';

/**
 * AV-1035 (TD-107). Renders the small Markdown subset the guides use: `#`/`##`/`###` headings,
 * paragraphs, `-` and `1.` lists, `**bold**`, `` `code` `` and `[text](url)`. Everything becomes a React
 * element, so no HTML in the source is ever interpreted (it shows as text). A link is kept only if
 * it is `https:` or an in-app `#/` address; any other target is shown as its text.
 */
const INLINE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

function safeHref(href: string): string | undefined {
  if (href.startsWith('#/')) return href;
  try {
    return new URL(href).protocol === 'https:' ? href : undefined;
  } catch {
    return undefined;
  }
}

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{inline(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const href = safeHref(link[2]!);
      if (!href) return link[1];
      const external = !href.startsWith('#');
      return (
        <a
          key={index}
          className="link"
          href={href}
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          {link[1]}
          {external && <span className="visually-hidden"> (opens in a new tab)</span>}
        </a>
      );
    }
    return part;
  });
}

export function Markdown({ source }: { source: string }) {
  const out: ReactNode[] = [];
  const lines = source.split(/\r\n|[\n\r\u2028\u2029]/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const heading = /^(#{1,3}) (.+)$/.exec(line);
    const item = /^(-|\d+\.) (.*)$/.exec(line);
    if (!line.trim()) {
      i += 1;
    } else if (heading) {
      // The page's own title is the h2 (the shell owns h1): a Markdown level N is rendered as N+1.
      const Tag = `h${heading[1]!.length + 1}` as 'h2' | 'h3' | 'h4';
      out.push(<Tag key={i} className={Tag === 'h2' ? 'page__title' : 'prose__title'}>{inline(heading[2]!)}</Tag>);
      i += 1;
    } else if (item) {
      const ordered = item[1] !== '-';
      const items: ReactNode[] = [];
      while (i < lines.length && /^(-|\d+\.) /.test(lines[i]!)) {
        items.push(<li key={i}>{inline(lines[i]!.replace(/^(-|\d+\.) /, ''))}</li>);
        i += 1;
      }
      out.push(ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>);
    } else {
      // The first line is always taken, so a line no block rule matched cannot stall the loop.
      const paragraph: string[] = [line];
      i += 1;
      while (i < lines.length && lines[i]!.trim() && !/^(#{1,3} |- |\d+\. )/.test(lines[i]!)) {
        paragraph.push(lines[i]!);
        i += 1;
      }
      out.push(<p key={i}>{inline(paragraph.join(' '))}</p>);
    }
  }
  return <>{out}</>;
}

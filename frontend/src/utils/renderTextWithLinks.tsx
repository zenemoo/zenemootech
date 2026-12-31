import React from 'react';

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<>"']+)/gi;
const TRAILING_PUNCT_REGEX = /[.,;:]+$/;

/**
 * Splits plain text into text segments and clickable blue external links (`http://` / `https://`)
 * with `break-all` wrapping so long URLs stay strictly inside narrow mobile cards.
 */
export function renderTextWithLinks(text?: string | null): React.ReactNode {
  if (!text) return null;
  const raw = String(text);
  const parts = raw.split(URL_SPLIT_REGEX);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^https?:\/\//i.test(part)) {
      const cleanUrl = part.replace(TRAILING_PUNCT_REGEX, '');
      const trailing = part.slice(cleanUrl.length);
      if (!/^https?:\/\/\S+$/i.test(cleanUrl)) {
        return <React.Fragment key={`txt-${idx}`}>{part}</React.Fragment>;
      }
      return (
        <React.Fragment key={`link-${idx}`}>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-sky-400 hover:text-sky-300 underline decoration-sky-400/60 underline-offset-2 break-all font-medium transition-colors"
          >
            {cleanUrl}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    return <React.Fragment key={`txt-${idx}`}>{part}</React.Fragment>;
  });
}

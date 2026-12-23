/**
 * Centralized Email Encoding, Quoted-Printable Decoding & Content Normalization Helper
 * Built for Zenemoo Production Email Inbox
 */
import DOMPurify from 'dompurify';

/**
 * Normalizes common Mojibake character corruptions resulting from incorrect UTF-8 / Windows-1252 / ISO-8859-1 decoding.
 */
export function normalizeMojibake(text: string): string {
  if (!text) return '';

  // First repair raw UTF-8 multi-byte sequences decoded as Latin-1/ISO-8859-1 (C1 control bytes \u0080-\u009f)
  let cleaned = text
    .replace(/\u00e2\u0080\u0099/g, '’')
    .replace(/\u00e2\u0080\u0098/g, '‘')
    .replace(/\u00e2\u0080\u009c/g, '“')
    .replace(/\u00e2\u0080\u009d/g, '”')
    .replace(/\u00e2\u0080\u0094/g, '—')
    .replace(/\u00e2\u0080\u0093/g, '–')
    .replace(/\u00e2\u0080\u00a6/g, '…')
    .replace(/\u00e2\u0080\u00a2/g, '•')
    .replace(/\u00e2\u0084\u00a2/g, '™')
    // General fallback for UTF-8 3-byte sequences containing C1 control characters read as Latin-1
    .replace(/[\u00c2-\u00f4][\u0080-\u00bf]{1,3}/g, (seq) => {
      try {
        const bytes = new Uint8Array(seq.length);
        for (let i = 0; i < seq.length; i++) {
          bytes[i] = seq.charCodeAt(i);
        }
        const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        return decoded || seq;
      } catch (_) {
        return seq;
      }
    });

  return cleaned
    // Double-encoded UTF-8 Sequences (Ã¢â‚¬...)
    .replace(/Ã¢â‚¬â„¢/g, '’')
    .replace(/Ã¢â‚¬â€œ/g, '–')
    .replace(/Ã¢â‚¬â€”/g, '—')
    .replace(/Ã¢â‚¬Å“/g, '“')
    .replace(/Ã¢â‚¬Â/g, '”')

    // Single Mojibake Corruptions (â€...)
    .replace(/â€™/g, '’')
    .replace(/â€˜/g, '‘')
    .replace(/â€“/g, '–')
    .replace(/â€”/g, '—')
    .replace(/â€œ/g, '“')
    .replace(/â€ /g, '”')
    .replace(/â€/g, '”')
    .replace(/â€¦/g, '…')
    .replace(/â€¢/g, '•')
    .replace(/â„¢/g, '™')
    .replace(/Â®/g, '®')
    .replace(/Â©/g, '©')

    // 4-byte UTF-8 Emoji sequences corrupted by Windows-1252 / ISO-8859-1
    .replace(/(?:ðŸ“§|ð§)\s*/g, '✉️ ')
    .replace(/(?:ðŸ“ž|ðž)\s*/g, '📞 ')
    .replace(/(?:ðŸŒ|ð)\s*(?=https?:|\w)/g, '🌐 ')
    .replace(/(?:ðŸ“)\s*/g, '📄 ')
    .replace(/(?:ðŸ‘‹)\s*/g, '👋 ')
    .replace(/(?:ðŸ‘)\s*/g, '👍 ')
    .replace(/(?:ðŸ¤)\s*/g, '🤝 ')
    .replace(/(?:ðŸ’¼)\s*/g, '💼 ')
    .replace(/(?:ðŸš€)\s*/g, '🚀 ')
    .replace(/(?:ðŸ’¡)\s*/g, '💡 ')
    .replace(/(?:ðŸ”¥)\s*/g, '🔥 ')
    .replace(/âœ¨/g, '✨')
    .replace(/âœ”/g, '✔')
    .replace(/âœ…/g, '✅')
    .replace(/â Œ/g, '❌')
    .replace(/âž¡/g, '➔')
    .replace(/âš/g, '⚡')
    .replace(/ð/g, '')

    // Common Accented Latin Characters
    .replace(/Ã©/g, 'é')
    .replace(/Ã¨/g, 'è')
    .replace(/Ã /g, 'à')
    .replace(/Ã¡/g, 'á')
    .replace(/Ã±/g, 'ñ')
    .replace(/Ã³/g, 'ó')
    .replace(/Ãº/g, 'ú')
    .replace(/Ã¼/g, 'ü')

    // Stray non-breaking space Artifacts
    .replace(/Â\s/g, ' ')
    .replace(/\sÂ/g, ' ');
}

/**
 * Unescapes HTML entities if content was stored as &lt;html&gt; ... &lt;/html&gt;
 */
export function unescapeHtmlEntities(str: string): string {
  if (!str) return '';
  return str
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&#60;/g, '<')
    .replace(/&#62;/g, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&'); // amp last to avoid unescaping twice
}

/**
 * Decodes Quoted-Printable (QP) encoded text and HTML strings.
 * Handles =XX byte sequences, soft line breaks (=\r\n or =\n), and =3D -> =.
 */
export function decodeQuotedPrintable(input: string): string {
  if (!input) return '';

  // 1. Remove QP soft line breaks (=\r\n or =\n)
  let cleaned = input.replace(/=\r?\n/g, '');

  // 2. Decode multi-byte UTF-8 byte sequences encoded as =XX=XX=XX
  cleaned = cleaned.replace(/((?:=[0-9A-Fa-f]{2})+)/g, (match) => {
    try {
      const hexPairs = match.match(/[0-9A-Fa-f]{2}/g);
      if (!hexPairs) return match;
      const bytes = new Uint8Array(hexPairs.map((h) => parseInt(h, 16)));
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    } catch (_) {
      return match;
    }
  });

  // 3. Catch any remaining individual =3D, =20, =09
  cleaned = cleaned.replace(/=3D/gi, '=').replace(/=20/g, ' ').replace(/=09/g, '\t');

  return cleaned;
}

/**
 * Strips Microsoft Outlook / MSO conditional comments and XML artifacts
 * e.g. <!--[if mso]>...<![endif]-->
 */
export function stripMsoArtifacts(html: string): string {
  if (!html) return '';

  return html
    .replace(/<!--\[if\s+mso\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--\[if\s+!mso\]><!-->([\s\S]*?)<!--<!\[endif\]-->/gi, '$1')
    .replace(/<!--\[if\s+gt\s+mso\s+\d+\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--\[if\s+gte\s+mso\s+\d+\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--\[if\s+lt\s+mso\s+\d+\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--\[if\s+lte\s+mso\s+\d+\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--\[if\s+[^\]]+\]>[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<o:p>[\s\S]*?<\/o:p>/gi, '')
    .replace(/<v:[^>]*>[\s\S]*?<\/v:[^>]*>/gi, '');
}

/**
 * Checks if a string contains HTML markup (raw or escaped)
 */
export function isHtmlString(str: string): boolean {
  if (!str) return false;
  const trimmed = str.trim();

  // Explicit DOCTYPE, html, body or XML tag starts
  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<body') ||
    trimmed.startsWith('<?xml') ||
    trimmed.startsWith('<!--[if') ||
    trimmed.startsWith('&lt;html') ||
    trimmed.startsWith('&lt;body') ||
    trimmed.startsWith('&lt;!--[if')
  ) {
    return true;
  }

  // Check for common opening/closing HTML tags
  const hasTagPattern =
    /<(?:html|body|head|div|p|table|tbody|thead|tfoot|tr|td|th|h[1-6]|ul|ol|li|blockquote|img|a|span|hr|br|strong|b|em|i|u|s|font|section|header|footer|nav|article|aside|main|pre|code)\b/i.test(
      str
    ) ||
    /<\/(?:div|p|table|tbody|thead|tr|td|th|h[1-6]|ul|ol|li|blockquote|a|span|strong|b|em|i|u|s|font|html|body|head|section)>/i.test(
      str
    ) ||
    /<img\s+[^>]*>/i.test(str) ||
    /<a\s+[^>]*href=/i.test(str) ||
    /<!--\[if\s+mso/i.test(str);

  if (hasTagPattern) return true;

  // Check for escaped tags
  const hasEscapedTag =
    /&(?:lt|#60);(?:!--\[if|html|body|div|p|table|tr|td|th|h[1-6]|img|a|span|ul|ol|li|br|hr)\b/i.test(
      str
    );

  return hasEscapedTag;
}

/**
 * Extracts a clean plain-text preview snippet from any raw body, HTML, or snippet string.
 * Strips HTML tags, MSO conditional comments, styles, scripts, and entities.
 */
export function extractCleanSnippet(raw: string, maxLength = 120): string {
  if (!raw) return '';

  let text = raw;

  // 1. Decode Quoted-Printable if present
  if (text.includes('=3D') || /=\r?\n/.test(text)) {
    text = decodeQuotedPrintable(text);
  }

  // 2. Unescape entities if string was stored escaped
  if (text.includes('&lt;') || text.includes('&gt;') || text.includes('&#60;')) {
    text = unescapeHtmlEntities(text);
  }

  // 3. Strip MSO and HTML comments
  text = stripMsoArtifacts(text);
  text = text.replace(/<!--[\s\S]*?-->/g, ' ');

  // 4. Strip <style> and <script> contents entirely
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<head[\s\S]*?<\/head>/gi, ' ');

  // 5. Replace block breaks with space
  text = text.replace(/<(?:br|hr|\/p|\/div|\/tr|\/li|\/h[1-6])\s*\/?>/gi, ' ');

  // 6. Strip all remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');

  // 7. Unescape any remaining entities
  text = unescapeHtmlEntities(text);

  // 8. Normalize Mojibake
  text = normalizeMojibake(text);

  // 9. Collapse whitespace and trim
  const clean = text.replace(/\s+/g, ' ').trim();

  if (clean.length <= maxLength) return clean;
  return clean.slice(0, maxLength).trim() + '...';
}

export interface NormalizedEmailBody {
  isHtml: boolean;
  sanitizedHtml?: string;
  plainText: string;
  hasQuotedPrintable: boolean;
}

/**
 * Robust Presentation-Layer Email Normalizer:
 * 1. Checks if body_html or body_text contains quoted-printable or HTML
 * 2. Decodes quoted-printable =3D, =\n, etc.
 * 3. Strips MSO artifacts & Outlook conditional comments
 * 4. Sanitizes HTML with DOMPurify
 * 5. Handles plain text with clean formatting
 */
export function normalizeEmailBody(bodyText?: string, bodyHtml?: string): NormalizedEmailBody {
  const rawHtml = (bodyHtml || '').trim();
  const rawText = (bodyText || '').trim();

  let targetContent = '';
  let isHtml = false;
  let hasQuotedPrintable = false;

  // Check for Quoted-Printable signals (=3D, soft break =\n)
  if (rawHtml.includes('=3D') || /=\r?\n/.test(rawHtml) || rawText.includes('=3D') || /=\r?\n/.test(rawText)) {
    hasQuotedPrintable = true;
  }

  if (rawHtml) {
    targetContent = rawHtml;
    isHtml = true;
  } else if (rawText) {
    // If body_html is empty, inspect body_text
    // It might be HTML, escaped HTML, or plain text stored in body_text
    let candidate = rawText;
    if (
      candidate.includes('&lt;html') ||
      candidate.includes('&lt;body') ||
      candidate.includes('&lt;div') ||
      candidate.includes('&lt;p') ||
      candidate.includes('&lt;table') ||
      candidate.includes('&lt;!--[if')
    ) {
      candidate = unescapeHtmlEntities(candidate);
    }

    if (isHtmlString(candidate)) {
      targetContent = candidate;
      isHtml = true;
    } else {
      targetContent = rawText;
      isHtml = false;
    }
  }

  // If HTML is escaped inside bodyHtml (e.g. &lt;html&gt;), unescape it
  if (isHtml && (targetContent.includes('&lt;html') || targetContent.includes('&lt;div') || targetContent.includes('&lt;body'))) {
    targetContent = unescapeHtmlEntities(targetContent);
  }

  if (hasQuotedPrintable || targetContent.includes('=3D') || /=\r?\n/.test(targetContent)) {
    targetContent = decodeQuotedPrintable(targetContent);
  }

  // Normalize Mojibake
  targetContent = normalizeMojibake(targetContent);

  if (isHtml) {
    // Strip MSO Outlook conditional comments & tracking pixel artifacts
    targetContent = stripMsoArtifacts(targetContent);

    // Sanitize with DOMPurify
    const cleanHtml = DOMPurify.sanitize(targetContent, {
      USE_PROFILES: { html: true },
      ALLOWED_TAGS: [
        'html', 'body', 'div', 'span', 'p', 'br', 'hr',
        'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
        'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'sub', 'sup',
        'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
        'table', 'tbody', 'thead', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col',
        'img', 'a', 'font', 'center', 'section', 'header', 'footer', 'main', 'article', 'aside',
      ],
      ADD_ATTR: [
        'target', 'rel', 'style', 'class', 'align', 'valign',
        'bgcolor', 'color', 'width', 'height', 'border', 'cellpadding', 'cellspacing',
        'alt', 'title', 'src', 'href', 'loading',
      ],
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'base', 'meta', 'link', 'applet', 'input', 'button', 'svg', 'math'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'onchange', 'onsubmit'],
      ALLOW_DATA_ATTR: false,
    });

    try {
      if (typeof window !== 'undefined' && window.DOMParser) {
        const parser = new DOMParser();
        const doc = parser.parseFromString(cleanHtml, 'text/html');

        // Force external links to open safely in new tab with crisp paper-canvas contrast
        const links = doc.querySelectorAll('a');
        links.forEach((a) => {
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
          a.classList.add('text-sky-600', 'hover:underline');
          const href = a.getAttribute('href') || '';
          if (/^(javascript|vbscript|data):/i.test(href)) {
            a.setAttribute('href', '#blocked-link');
          }
        });

        // Make content images responsive cleanly while preserving circular signature avatar geometry
        const images = doc.querySelectorAll('img');
        images.forEach((img) => {
          const isSignatureImg =
            Boolean(img.closest('.zenemoo-email-signature')) ||
            img.style.borderRadius === '50%';
          img.style.maxWidth = '100%';
          if (!isSignatureImg) {
            img.style.height = 'auto';
            img.style.objectFit = 'contain';
            img.classList.add('rounded-lg', 'my-2', 'max-w-full');
          }
          img.setAttribute('loading', 'lazy');
          // Graceful fallback for broken images
          img.setAttribute('onerror', "this.onerror=null;this.style.opacity='0.4';this.style.maxHeight='80px';");
        });

        const parseColorLuminance = (rawColor: string): number | null => {
          const c = rawColor.toLowerCase().trim();
          if (!c || c === 'transparent' || c === 'inherit' || c === 'initial' || c === 'none') return null;
          if (c === 'white') return 255;
          if (c === 'black' || c === 'navy' || c === 'darkblue' || c === 'darkgreen' || c === 'maroon' || c === 'purple' || c === 'indigo') return 20;
          if (c.startsWith('#')) {
            const hex = c.slice(1);
            if (/^[0-9a-f]{3}$/i.test(hex)) {
              const r = parseInt(hex[0] + hex[0], 16);
              const g = parseInt(hex[1] + hex[1], 16);
              const b = parseInt(hex[2] + hex[2], 16);
              return 0.299 * r + 0.587 * g + 0.114 * b;
            }
            if (/^[0-9a-f]{6}$/i.test(hex)) {
              const r = parseInt(hex.slice(0, 2), 16);
              const g = parseInt(hex.slice(2, 4), 16);
              const b = parseInt(hex.slice(4, 6), 16);
              return 0.299 * r + 0.587 * g + 0.114 * b;
            }
          }
          const rgbMatch = c.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?\s*\)$/);
          if (rgbMatch) {
            const alpha = rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1;
            if (alpha < 0.25) return null;
            return 0.299 * parseInt(rgbMatch[1], 10) + 0.587 * parseInt(rgbMatch[2], 10) + 0.114 * parseInt(rgbMatch[3], 10);
          }
          return null;
        };

        const hasDarkBackgroundAncestor = (startEl: Element): boolean => {
          let curr: Element | null = startEl;
          while (curr) {
            const htmlCurr = curr as HTMLElement;
            const bgCandidates = [
              htmlCurr.style?.backgroundColor || '',
              htmlCurr.style?.background || '',
              curr.getAttribute('bgcolor') || '',
            ];
            for (const cand of bgCandidates) {
              if (!cand) continue;
              // Extract first hex/rgb/word token if shorthand background is used
              const lum = parseColorLuminance(cand);
              if (lum !== null && lum < 135) return true;
              const hexOrRgb = cand.match(/(#[0-9a-f]{3,6}|rgba?\([^)]+\)|\b(?:black|navy|darkblue|darkslategray)\b)/i);
              if (hexOrRgb) {
                const tokenLum = parseColorLuminance(hexOrRgb[1]);
                if (tokenLum !== null && tokenLum < 135) return true;
              }
            }
            curr = curr.parentElement;
          }
          return false;
        };

        // Strip any selection-blocking styles & rescue accidental white-on-white text
        const allElements = doc.querySelectorAll('*');
        allElements.forEach((el) => {
          const htmlEl = el as HTMLElement;
          if (htmlEl.style) {
            htmlEl.style.removeProperty('user-select');
            htmlEl.style.removeProperty('-webkit-user-select');
            htmlEl.style.removeProperty('-moz-user-select');
            htmlEl.style.removeProperty('-ms-user-select');
            if (htmlEl.style.color) {
              const lum = parseColorLuminance(htmlEl.style.color);
              if (lum !== null && lum >= 225 && !hasDarkBackgroundAncestor(el)) {
                htmlEl.style.color = '#1e293b';
              }
            }
          }
          if (el.hasAttribute('color')) {
            const attrLum = parseColorLuminance(el.getAttribute('color') || '');
            if (attrLum !== null && attrLum >= 225 && !hasDarkBackgroundAncestor(el)) {
              el.setAttribute('color', '#1e293b');
            }
          }
        });

        // Keep tables responsive without breaking horizontal multi-column table cells
        const tables = doc.querySelectorAll('table');
        tables.forEach((table) => {
          table.style.maxWidth = '100%';
        });

        return {
          isHtml: true,
          sanitizedHtml: doc.body.innerHTML,
          plainText: doc.body.textContent || '',
          hasQuotedPrintable,
        };
      }
    } catch (_) {}

    return {
      isHtml: true,
      sanitizedHtml: cleanHtml,
      plainText: rawText || targetContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      hasQuotedPrintable,
    };
  }

  // Plain Text Content
  return {
    isHtml: false,
    plainText: targetContent,
    hasQuotedPrintable,
  };
}

/**
 * Decodes RFC 2047 MIME encoded-word strings (e.g. =?UTF-8?Q?...?= or =?UTF-8?B?...?=)
 */
export function decodeMimeHeader(text: string): string {
  if (!text) return '';
  let str = text;

  // Regex to match RFC 2047 encoded words: =?charset?encoding?encoded_text?=
  const rfc2047Regex = /=\?([^?]+)\?([QBqb])\?([^?]*)\?=/g;

  str = str.replace(rfc2047Regex, (match, charset, encoding, encodedText) => {
    const enc = encoding.toUpperCase();
    try {
      if (enc === 'Q') {
        // Quoted-printable decoding: '_' becomes space, '=XX' becomes byte XX
        const normalized = encodedText.replace(/_/g, ' ');
        const bytes: number[] = [];
        for (let i = 0; i < normalized.length; i++) {
          if (normalized[i] === '=' && i + 2 < normalized.length) {
            const hex = normalized.substring(i + 1, i + 3);
            if (/^[0-9a-fA-F]{2}$/.test(hex)) {
              bytes.push(parseInt(hex, 16));
              i += 2;
              continue;
            }
          }
          bytes.push(normalized.charCodeAt(i));
        }
        return new TextDecoder(charset || 'utf-8', { fatal: false }).decode(new Uint8Array(bytes));
      } else if (enc === 'B') {
        // Base64 decoding
        const cleanB64 = encodedText.replace(/\s/g, '');
        const binary = atob(cleanB64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder(charset || 'utf-8', { fatal: false }).decode(bytes);
      }
    } catch (e) {
      console.warn('Failed to decode MIME word:', match, e);
      return encodedText;
    }
    return match;
  });

  return normalizeMojibake(str);
}

/**
 * Format subject line for Reply mode (Re: Original Subject) without duplicating Re:
 */
export function formatReplySubject(rawSubject?: string): string {
  const decoded = decodeMimeHeader(rawSubject || '');
  const clean = decoded.trim();
  if (!clean) return 'Re: (No Subject)';

  if (/^re:\s*/i.test(clean)) {
    return clean;
  }
  return `Re: ${clean}`;
}

/**
 * Format subject line for Forward mode (Fwd: Original Subject) without duplicating Fwd:
 */
export function formatForwardSubject(rawSubject?: string): string {
  const decoded = decodeMimeHeader(rawSubject || '');
  const clean = decoded.trim();
  if (!clean) return 'Fwd: (No Subject)';

  if (/^(fwd|fw):\s*/i.test(clean)) {
    return clean;
  }
  return `Fwd: ${clean}`;
}

/**
 * Official Zenemoo Brand, Logo & Footer Social Constants for Email Signatures
 */
export const ZENEMOO_SIGNATURE_CONFIG = {
  founderEmail: 'prem@zenemoo.in',
  founderPhotoUrl: 'https://www.zenemoo.in/assets/founder-prem.jpg',
  companyLogoUrl: 'https://www.zenemoo.in/assets/logo-email.png',
  companyName: 'Zenemoo AI Solutions',
  websiteUrl: 'https://www.zenemoo.in',
  websiteDisplay: 'www.zenemoo.in',
  linkedinUrl: 'https://www.linkedin.com/company/zenemoo/',
  xUrl: 'https://x.com/zenemooofficial',
  defaultPhone: '+91 98277 75230',
  defaultLocation: 'Odisha, India',
  confidentialityNotice:
    'This email and any attachments are confidential and intended solely for the designated recipient. Unauthorized review, sharing, or reproduction is strictly prohibited.',
};

/**
 * Verified Sender Signatures Configured in Zenemoo Application
 */
export interface EmailSignatureOption {
  id: string;
  name: string;
  senderEmail: string;
  displayName?: string;
  designation?: string;
  company?: string;
  phone?: string;
  location?: string;
  signatureText: string;
  htmlSignatureText?: string;
}

export const SIGNATURE_PRESETS: EmailSignatureOption[] = [
  {
    id: 'contact',
    name: 'Zenemoo Business Team',
    senderEmail: 'contact@zenemoo.in',
    displayName: 'Zenemoo Business Operations',
    designation: 'Enterprise Client & Partnership Desk',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Zenemoo Business Operations
Zenemoo Enterprise AI Language & Data Solutions
contact@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'prem',
    name: 'Prem Prasad Pradhan (Founder & CEO)',
    senderEmail: 'prem@zenemoo.in',
    displayName: 'Prem Prasad Pradhan',
    designation: 'Founder & CEO',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Prem Prasad Pradhan
Founder & CEO | Zenemoo AI Solutions
prem@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'support',
    name: 'Zenemoo Customer Support',
    senderEmail: 'support@zenemoo.in',
    displayName: 'Zenemoo Support Team',
    designation: 'Enterprise Customer Operations',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Zenemoo Customer Support Team
Client Partner Operations
support@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'sangita',
    name: 'Sangita Sahoo (HR & QA Lead)',
    senderEmail: 'sangita@zenemoo.in',
    displayName: 'Sangita Sahoo',
    designation: 'HR & Quality Assurance Lead',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Sangita Sahoo
HR & Quality Assurance Lead
sangita@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'hemanta',
    name: 'Hemanta Kumar Sahu (Tech Ops)',
    senderEmail: 'hemanta@zenemoo.in',
    displayName: 'Hemanta Kumar Sahu',
    designation: 'Technical Operations Lead',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Hemanta Kumar Sahu
Technical Operations Lead
hemanta@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'hr',
    name: 'Zenemoo HR & Talent Team',
    senderEmail: 'hr@zenemoo.in',
    displayName: 'Zenemoo HR Team',
    designation: 'Human Resources & Talent Operations',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Zenemoo HR Team
Human Resources & Talent Operations
hr@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'careers',
    name: 'Zenemoo Careers Desk',
    senderEmail: 'careers@zenemoo.in',
    displayName: 'Zenemoo Talent Acquisition',
    designation: 'Careers & Hiring Operations',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Zenemoo Talent Acquisition
Careers & Hiring Operations
careers@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'info',
    name: 'Zenemoo Information Desk',
    senderEmail: 'info@zenemoo.in',
    displayName: 'Zenemoo Information Desk',
    designation: 'Corporate & AI Data Inquiries',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Zenemoo Information Desk
info@zenemoo.in
www.zenemoo.in`,
  },
  {
    id: 'noreply',
    name: 'Zenemoo Platform Systems',
    senderEmail: 'noreply@zenemoo.in',
    displayName: 'Zenemoo Platform Team',
    designation: 'Automated Systems & Operations',
    company: 'Zenemoo AI Solutions',
    phone: '+91 98277 75230',
    location: 'Odisha, India',
    signatureText: `Best regards,
Zenemoo Platform Team
noreply@zenemoo.in
www.zenemoo.in`,
  },
];

function escapeSigHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface ZenemooDesign1SignatureParams {
  name?: string;
  designation?: string;
  company?: string;
  email: string;
  phone?: string;
  location?: string;
  includeClosing?: boolean;
  includeDisclaimer?: boolean;
}

/**
 * Design 1 — Executive Portrait & Social Pills HTML Email Signature (Table-Based, Outlook/Gmail/Dark-Safe).
 * Rule: Circular photo of Prem ONLY for `prem@zenemoo.in`; ALL other emails use the Zenemoo logo in the same circular frame.
 * LinkedIn, X, and Website pills use the exact Footer official URLs across all emails.
 */
export function buildZenemooDesign1SignatureHtml(params: ZenemooDesign1SignatureParams): string {
  const cleanEmail = (params.email || 'contact@zenemoo.in').trim().toLowerCase();
  const isFounderEmail = cleanEmail === ZENEMOO_SIGNATURE_CONFIG.founderEmail;

  const displayName = (params.name || '').trim() || (isFounderEmail ? 'Prem Prasad Pradhan' : 'Zenemoo Team');
  const displayRole = (params.designation || '').trim() || (isFounderEmail ? 'Founder & CEO' : 'Enterprise Operations');
  const displayCompany = (params.company || '').trim() || ZENEMOO_SIGNATURE_CONFIG.companyName;
  const displayPhone = (params.phone || '').trim() || ZENEMOO_SIGNATURE_CONFIG.defaultPhone;
  const displayLocation = (params.location || '').trim() || ZENEMOO_SIGNATURE_CONFIG.defaultLocation;
  const includeClosing = params.includeClosing !== false;
  const includeDisclaimer = params.includeDisclaimer !== false;

  const avatarSrc = isFounderEmail
    ? ZENEMOO_SIGNATURE_CONFIG.founderPhotoUrl
    : ZENEMOO_SIGNATURE_CONFIG.companyLogoUrl;
  const avatarAlt = isFounderEmail ? displayName : `${displayCompany} Logo`;
  const avatarStyle = isFounderEmail
    ? 'width:84px;height:84px;border-radius:50%;object-fit:cover;display:block;'
    : 'width:84px;height:84px;border-radius:50%;object-fit:contain;background-color:#ffffff;padding:8px;border:1px solid #e2e8f0;display:block;box-sizing:border-box;';

  const closingHtml = includeClosing
    ? `<p style="margin:0 0 12px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13.5px;color:#334155;">Best Regards,</p>`
    : '';

  const disclaimerRow = includeDisclaimer
    ? `<tr>
        <td colspan="2" style="padding-top:12px;">
          <div style="border-top:1px solid #e2e8f0;padding-top:8px;font-size:10.5px;line-height:1.45;color:#64748b;">
            <strong style="color:#475569;">Confidentiality Notice:</strong> ${escapeSigHtml(ZENEMOO_SIGNATURE_CONFIG.confidentialityNotice)}
          </div>
        </td>
      </tr>`
    : '';

  return `<div class="zenemoo-email-signature" style="margin-top:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;max-width:600px;">
  ${closingHtml}
  <table cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <tr>
      <td width="102" valign="top" style="width:102px;padding-right:16px;vertical-align:top;">
        <img src="${avatarSrc}" alt="${escapeSigHtml(avatarAlt)}" width="84" height="84" style="${avatarStyle}" />
        <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:8px;">
          <tr>
            <td style="padding-right:6px;">
              <a href="${ZENEMOO_SIGNATURE_CONFIG.linkedinUrl}" target="_blank" rel="noopener noreferrer" title="LinkedIn" style="display:inline-block;width:24px;height:24px;line-height:24px;text-align:center;border-radius:50%;background-color:#0891b2;color:#ffffff;font-weight:700;font-size:11px;font-family:Arial,sans-serif;text-decoration:none;">in</a>
            </td>
            <td style="padding-right:6px;">
              <a href="${ZENEMOO_SIGNATURE_CONFIG.xUrl}" target="_blank" rel="noopener noreferrer" title="X (Twitter)" style="display:inline-block;width:24px;height:24px;line-height:24px;text-align:center;border-radius:50%;background-color:#0f172a;color:#ffffff;font-weight:700;font-size:11px;font-family:Arial,sans-serif;text-decoration:none;">&#120143;</a>
            </td>
            <td>
              <a href="${ZENEMOO_SIGNATURE_CONFIG.websiteUrl}" target="_blank" rel="noopener noreferrer" title="Website" style="display:inline-block;width:24px;height:24px;line-height:24px;text-align:center;border-radius:50%;background-color:#0284c7;color:#ffffff;font-weight:700;font-size:11px;font-family:Arial,sans-serif;text-decoration:none;">&#127760;</a>
            </td>
          </tr>
        </table>
      </td>
      <td valign="top" style="vertical-align:top;">
        <div style="font-size:15px;font-weight:700;color:#0891b2;line-height:1.25;">${escapeSigHtml(displayName)}</div>
        <div style="font-size:12.5px;color:#334155;margin-top:2px;margin-bottom:8px;">
          ${escapeSigHtml(displayRole)} &nbsp;|&nbsp; <strong style="color:#0f172a;">${escapeSigHtml(displayCompany)}</strong>
        </div>
        <table cellpadding="0" cellspacing="0" border="0" style="font-size:12px;color:#334155;line-height:1.6;border-collapse:collapse;">
          <tr>
            <td width="18" style="width:18px;padding-right:6px;color:#475569;font-size:12px;">&#9742;</td>
            <td><a href="tel:${escapeSigHtml(displayPhone.replace(/\s+/g, ''))}" style="color:#334155;text-decoration:none;">${escapeSigHtml(displayPhone)}</a></td>
          </tr>
          <tr>
            <td width="18" style="width:18px;padding-right:6px;color:#0284c7;font-size:12px;">&#9993;</td>
            <td><a href="mailto:${escapeSigHtml(cleanEmail)}" style="color:#0284c7;text-decoration:underline;">${escapeSigHtml(cleanEmail)}</a></td>
          </tr>
          <tr>
            <td width="18" style="width:18px;padding-right:6px;color:#0284c7;font-size:12px;">&#127760;</td>
            <td><a href="${ZENEMOO_SIGNATURE_CONFIG.websiteUrl}" target="_blank" rel="noopener noreferrer" style="color:#0284c7;text-decoration:underline;">${ZENEMOO_SIGNATURE_CONFIG.websiteDisplay}</a></td>
          </tr>
          <tr>
            <td width="18" style="width:18px;padding-right:6px;color:#e11d48;font-size:12px;">&#128205;</td>
            <td style="color:#334155;">${escapeSigHtml(displayLocation)}</td>
          </tr>
        </table>
      </td>
    </tr>
    ${disclaimerRow}
  </table>
</div>`;
}

/**
 * Get structured signature option + Design 1 HTML for selected sender email
 */
export function getSignatureForSender(
  senderEmail: string,
  signatureId?: string,
  profileHint?: { name?: string; designation?: string; department?: string; email?: string; phone?: string; location?: string }
): EmailSignatureOption | null {
  if (signatureId === 'none') return null;

  let chosen: EmailSignatureOption | null = null;

  if (signatureId && signatureId !== 'auto' && signatureId !== 'custom') {
    chosen = SIGNATURE_PRESETS.find((s) => s.id === signatureId) || null;
  }

  // Check saved custom admin signature in localStorage
  if (!chosen && typeof window !== 'undefined' && signatureId === 'custom') {
    try {
      const saved = localStorage.getItem('zenemoo_admin_ai_signature');
      if (saved) {
        const parsed = JSON.parse(saved);
        const effEmail = (parsed.email || senderEmail || 'contact@zenemoo.in').trim().toLowerCase();
        chosen = {
          id: 'custom',
          name: parsed.name || 'Admin Signature',
          senderEmail: effEmail,
          displayName: parsed.name || 'Zenemoo Team',
          designation: parsed.designation || 'Operations',
          company: parsed.company || ZENEMOO_SIGNATURE_CONFIG.companyName,
          phone: parsed.phone || ZENEMOO_SIGNATURE_CONFIG.defaultPhone,
          location: parsed.location || ZENEMOO_SIGNATURE_CONFIG.defaultLocation,
          signatureText: `Best regards,\n${parsed.name || ''}\n${parsed.designation || ''} | ${parsed.company || ZENEMOO_SIGNATURE_CONFIG.companyName}\n${effEmail}\n${parsed.website || ZENEMOO_SIGNATURE_CONFIG.websiteDisplay}`,
        };
      }
    } catch (_) {}
  }

  const cleanEmail = (senderEmail || '').toLowerCase().trim();

  // Exact match in verified presets
  if (!chosen && cleanEmail) {
    chosen = SIGNATURE_PRESETS.find((s) => s.senderEmail.toLowerCase() === cleanEmail) || null;
  }

  // Match caller profile if it matches the selected sender
  if (!chosen && cleanEmail && profileHint?.email && profileHint.email.toLowerCase().trim() === cleanEmail) {
    chosen = {
      id: `profile_${cleanEmail}`,
      name: `${profileHint.name || cleanEmail} (${cleanEmail})`,
      senderEmail: cleanEmail,
      displayName: profileHint.name || cleanEmail.split('@')[0],
      designation: profileHint.designation || profileHint.department || 'Zenemoo Team',
      company: ZENEMOO_SIGNATURE_CONFIG.companyName,
      phone: profileHint.phone || ZENEMOO_SIGNATURE_CONFIG.defaultPhone,
      location: profileHint.location || ZENEMOO_SIGNATURE_CONFIG.defaultLocation,
      signatureText: `Best regards,\n${profileHint.name || ''}\n${profileHint.designation || 'Zenemoo Team'} | Zenemoo AI Solutions\n${cleanEmail}\nwww.zenemoo.in`,
    };
  }

  // Dynamic fallback for any custom @zenemoo.in / team sender address
  if (!chosen && cleanEmail) {
    const localPart = cleanEmail.split('@')[0] || 'team';
    const formattedName = localPart
      .replace(/[._-]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
    const fallbackName = formattedName ? `${formattedName} — Zenemoo` : 'Zenemoo Team';
    chosen = {
      id: `dynamic_${cleanEmail}`,
      name: fallbackName,
      senderEmail: cleanEmail,
      displayName: formattedName || 'Zenemoo Team',
      designation: 'Enterprise Operations',
      company: ZENEMOO_SIGNATURE_CONFIG.companyName,
      phone: ZENEMOO_SIGNATURE_CONFIG.defaultPhone,
      location: ZENEMOO_SIGNATURE_CONFIG.defaultLocation,
      signatureText: `Best regards,\n${formattedName || 'Zenemoo Team'}\nZenemoo AI Solutions\n${cleanEmail}\nwww.zenemoo.in`,
    };
  }

  if (!chosen) {
    chosen = SIGNATURE_PRESETS[0];
  }

  const effectiveEmail =
    signatureId && signatureId !== 'auto'
      ? chosen.senderEmail
      : cleanEmail || chosen.senderEmail;

  return {
    ...chosen,
    senderEmail: effectiveEmail,
    htmlSignatureText: buildZenemooDesign1SignatureHtml({
      name: chosen.displayName || chosen.name,
      designation: chosen.designation,
      company: chosen.company,
      email: effectiveEmail,
      phone: chosen.phone,
      location: chosen.location,
    }),
  };
}

/**
 * Standard RFC email address regex for syntax validation
 */
export const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  return EMAIL_REGEX.test(email.trim().toLowerCase());
}

/**
 * Splits input string by commas, semicolons, or newlines while preserving display names,
 * quotes, and angle brackets: e.g. 'Jane Doe <jane@example.com>, "Smith, Bob" <bob@example.com>; test@zenemoo.in'
 */
export function splitAddressTokens(raw: string): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;
  let inAngle = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (ch === '<' && !inQuotes) {
      inAngle = true;
      current += ch;
    } else if (ch === '>' && !inQuotes) {
      inAngle = false;
      current += ch;
    } else if ((ch === ',' || ch === ';' || ch === '\n' || ch === '\r') && !inQuotes && !inAngle) {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }
  const last = current.trim();
  if (last) tokens.push(last);
  return tokens;
}

/**
 * Robust address parser that extracts clean, deduplicated email addresses.
 * Correctly handles display names such as "Jane Doe <jane@example.com>" without whitespace token splitting errors.
 */
export function parseEmailTokens(input: string | string[] | null | undefined): string[] {
  if (!input) return [];
  const rawList: string[] = Array.isArray(input) ? input : [input];
  const cleaned: string[] = [];
  const seen = new Set<string>();

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'string') continue;
    const tokens = splitAddressTokens(raw);
    for (const token of tokens) {
      // Check angle bracket pattern: e.g. "Jane Doe" <jane@example.com>
      const angleMatch = token.match(/<([^>]+)>/);
      let candidate = angleMatch ? angleMatch[1].trim() : token.trim();
      candidate = candidate.replace(/^["'<\(\[]+|["'>\)\],.]+$/g, '').trim().toLowerCase();

      // If token still contains whitespace-separated bare emails without commas:
      if (candidate.includes(' ') && !angleMatch) {
        const subTokens = candidate.split(/\s+/);
        for (const sub of subTokens) {
          const cleanSub = sub.replace(/^["'<\(\[]+|["'>\)\],.]+$/g, '').trim().toLowerCase();
          if (isValidEmail(cleanSub) && !seen.has(cleanSub)) {
            seen.add(cleanSub);
            cleaned.push(cleanSub);
          }
        }
      } else if (isValidEmail(candidate) && !seen.has(candidate)) {
        seen.add(candidate);
        cleaned.push(candidate);
      }
    }
  }
  return cleaned;
}

/**
 * Converts rich HTML content to a clean, readable plain-text alternative.
 * Preserves paragraphs, line breaks, bullet points, numbered lists, blockquotes, and link URLs.
 */
export function htmlToPlainText(html: string): string {
  if (!html || typeof html !== 'string') return '';

  let text = html;

  // 1. Remove style and script tags entirely
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  // 2. Format links: <a href="url">text</a> -> text (url)
  text = text.replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, content) => {
    const cleanContent = content.replace(/<[^>]+>/g, '').trim();
    if (!cleanContent) return href;
    if (cleanContent.toLowerCase() === href.toLowerCase()) return href;
    return `${cleanContent} (${href})`;
  });

  // 3. Format list items
  text = text.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, content) => {
    const cleanItem = content.replace(/<[^>]+>/g, '').trim();
    return `\n• ${cleanItem}`;
  });

  // 4. Format blockquotes: prepend with >
  text = text.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, content) => {
    const lines = content.replace(/<[^>]+>/g, '').trim().split(/\r?\n/);
    return '\n' + lines.map((l: string) => `> ${l.trim()}`).join('\n') + '\n';
  });

  // 5. Line breaks and block tags to newlines
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(p|div|h[1-6]|tr)>/gi, '\n');
  text = text.replace(/<(p|div|h[1-6]|tr)\b[^>]*>/gi, '');

  // 6. Strip all remaining HTML tags
  text = text.replace(/<[^>]+>/g, '');

  // 7. Unescape common HTML entities
  text = unescapeHtmlEntities(text);

  // 8. Normalize Mojibake
  text = normalizeMojibake(text);

  // 9. Clean up multiple blank lines (keep max 2 newlines)
  text = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');

  return text.trim();
}


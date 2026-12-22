import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import DOMPurify from 'dompurify';
import { Check, Copy, ExternalLink, Terminal } from 'lucide-react';

export interface GuideHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
}

export const slugifyGuideHeading = (text: string): string =>
  String(text || '')
    .toLowerCase()
    .replace(/[`*_~[\]()#]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 64) || 'section';

const extractNodeText = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node) && node.props?.children !== undefined) {
    return extractNodeText(node.props.children);
  }
  return '';
};

const isPrimarilyHtmlGuide = (raw: string): boolean => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return false;
  const hasFencedCode = /```[\s\S]*?```/.test(trimmed);
  if (hasFencedCode) return false;
  const startsWithTag = /^<(?:!doctype|html|div|section|article|table|h[1-6]|p|ul|ol|details|blockquote|header|main)\b/i.test(trimmed);
  const closingTagMatches = trimmed.match(/<\/(?:div|section|article|table|thead|tbody|tr|td|th|h[1-6]|p|ul|ol|li|details|summary|a|blockquote|pre|code|span|strong|em)>/gi) || [];
  return startsWithTag || closingTagMatches.length >= 2;
};

/**
 * Extracts H1-H3 headings for Table of Contents navigation on the dedicated guide page.
 */
export const extractGuideHeadings = (rawContent: string): GuideHeading[] => {
  const content = String(rawContent || '').trim();
  if (!content) return [];

  const headings: GuideHeading[] = [];
  const usedIds = new Map<string, number>();

  const pushHeading = (level: 1 | 2 | 3, rawText: string) => {
    const cleanText = rawText.replace(/<[^>]+>/g, '').replace(/[`*_~]/g, '').trim();
    if (!cleanText) return;
    const base = slugifyGuideHeading(cleanText);
    const seen = usedIds.get(base) || 0;
    usedIds.set(base, seen + 1);
    const id = seen > 0 ? `${base}-${seen + 1}` : base;
    headings.push({ id, level, text: cleanText });
  };

  if (isPrimarilyHtmlGuide(content)) {
    const regex = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(content)) !== null) {
      const level = Number(match[1]) as 1 | 2 | 3;
      pushHeading(level, match[2]);
    }
    return headings;
  }

  let insideCodeBlock = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      insideCodeBlock = !insideCodeBlock;
      continue;
    }
    if (insideCodeBlock) continue;
    const match = line.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (match) {
      const level = match[1].length as 1 | 2 | 3;
      pushHeading(level, match[2]);
    }
  }
  return headings;
};

/**
 * Builds canonical shareable Work Guide URL for an opportunity.
 */
export const getWorkGuideShareUrl = (idOrCode: string): string => {
  const slug = encodeURIComponent(String(idOrCode || '').trim());
  const origin =
    typeof window !== 'undefined' && window.location?.origin?.includes('localhost')
      ? window.location.origin
      : 'https://www.zenemoo.in';
  return `${origin}/opportunity/${slug}/guide`;
};

const preprocessMarkdownUrls = (raw: string): string => {
  // Normalize bare "www.example.com/..." URLs into https links outside fenced/inline code
  return raw.replace(
    /(^|[\s(>])((?:www\.)[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s)<]*)?)/gi,
    '$1[https://$2](https://$2)'
  );
};

const enhanceSanitizedHtml = (rawHtml: string): string => {
  const clean = DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel', 'class', 'style'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'style'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus'],
  });

  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return clean;
  }

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${clean}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return clean;

    const usedIds = new Map<string, number>();
    root.querySelectorAll('h1, h2, h3').forEach((el) => {
      const base = slugifyGuideHeading(el.textContent || '');
      const seen = usedIds.get(base) || 0;
      usedIds.set(base, seen + 1);
      el.id = seen > 0 ? `${base}-${seen + 1}` : base;
    });

    root.querySelectorAll('a').forEach((a) => {
      const href = (a.getAttribute('href') || '').trim();
      if (/^(?:javascript|data|vbscript):/i.test(href)) {
        a.removeAttribute('href');
        return;
      }
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
      a.className =
        'zen-glow-link inline-flex items-center gap-1.5 px-2.5 py-0.5 mx-0.5 rounded-lg border border-cyan-400/45 bg-cyan-500/15 text-cyan-200 font-semibold underline decoration-cyan-400/60 underline-offset-2 shadow-[0_0_14px_rgba(34,211,238,0.28)] hover:bg-cyan-500/25 hover:text-white transition-all break-all';
    });

    // Linkify bare URLs inside plain HTML text nodes (skipping existing links & code blocks)
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes: Text[] = [];
    let current: Node | null = walker.nextNode();
    while (current) {
      const parentTag = current.parentElement?.tagName?.toLowerCase() || '';
      if (!['a', 'code', 'pre', 'script', 'style'].includes(parentTag)) {
        if (/(?:https?:\/\/|www\.)[^\s<]+/i.test(current.nodeValue || '')) {
          textNodes.push(current as Text);
        }
      }
      current = walker.nextNode();
    }

    textNodes.forEach((node) => {
      const text = node.nodeValue || '';
      const urlRegex = /((?:https?:\/\/|www\.)[^\s<>"')]+[^\s<>"').,;!?])/gi;
      const frag = doc.createDocumentFragment();
      let lastIdx = 0;
      let match: RegExpExecArray | null;
      while ((match = urlRegex.exec(text)) !== null) {
        if (match.index > lastIdx) {
          frag.appendChild(doc.createTextNode(text.slice(lastIdx, match.index)));
        }
        const rawUrl = match[1];
        const href = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
        const linkEl = doc.createElement('a');
        linkEl.href = href;
        linkEl.target = '_blank';
        linkEl.rel = 'noopener noreferrer';
        linkEl.className =
          'zen-glow-link inline-flex items-center gap-1.5 px-2.5 py-0.5 mx-0.5 rounded-lg border border-cyan-400/45 bg-cyan-500/15 text-cyan-200 font-semibold underline decoration-cyan-400/60 underline-offset-2 shadow-[0_0_14px_rgba(34,211,238,0.28)] hover:bg-cyan-500/25 hover:text-white transition-all break-all';
        linkEl.textContent = rawUrl;
        frag.appendChild(linkEl);
        lastIdx = match.index + rawUrl.length;
      }
      if (lastIdx < text.length) {
        frag.appendChild(doc.createTextNode(text.slice(lastIdx)));
      }
      node.parentNode?.replaceChild(frag, node);
    });

    return root.innerHTML;
  } catch {
    return clean;
  }
};

const CodeBlockWithCopy: React.FC<{ language?: string; codeText: string }> = ({ language, codeText }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* noop */
    }
  };

  return (
    <div className="my-4 rounded-2xl overflow-hidden border border-cyan-500/25 bg-[#050812] shadow-lg shadow-black/40">
      <div className="flex items-center justify-between px-3.5 py-2 bg-white/[0.04] border-b border-white/10">
        <div className="flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-widest">
            {language || 'snippet / code'}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-cyan-500/20 border border-white/10 hover:border-cyan-400/40 text-[10px] font-mono font-bold text-slate-300 hover:text-cyan-200 transition-all cursor-pointer"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-xs font-mono text-emerald-300 leading-relaxed whitespace-pre">
        <code>{codeText}</code>
      </pre>
    </div>
  );
};

interface WorkGuideRendererProps {
  content: string;
  compact?: boolean;
  className?: string;
}

/**
 * Universal Zenemoo Work Guide Renderer.
 * Automatically renders Markdown, fenced/inline Code (with Copy buttons), Plain Text, and sanitized HTML.
 * Converts bare URLs and labeled links into clickable glowing cyan link chips.
 */
export const WorkGuideRenderer: React.FC<WorkGuideRendererProps> = ({
  content,
  compact = false,
  className = '',
}) => {
  const raw = String(content || '').trim();
  const isHtml = useMemo(() => isPrimarilyHtmlGuide(raw), [raw]);
  const sanitizedHtml = useMemo(() => (isHtml ? enhanceSanitizedHtml(raw) : ''), [isHtml, raw]);
  const preparedMarkdown = useMemo(() => (isHtml ? '' : preprocessMarkdownUrls(raw)), [isHtml, raw]);

  if (!raw) {
    return (
      <div className="p-5 rounded-2xl border border-dashed border-white/15 bg-white/[0.02] text-center text-xs font-mono text-slate-400">
        No work guide instructions added yet.
      </div>
    );
  }

  if (isHtml) {
    return (
      <div
        className={`zen-guide-html space-y-3 text-slate-200 leading-relaxed min-w-0 break-words [&_h1]:text-xl [&_h1]:font-extrabold [&_h1]:text-white [&_h1]:mt-5 [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-cyan-300 [&_h2]:mt-5 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-slate-100 [&_h3]:mt-4 [&_h3]:mb-1.5 [&_p]:text-sm [&_p]:text-slate-200 [&_p]:leading-relaxed [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1.5 [&_li]:text-sm [&_li]:text-slate-200 [&_blockquote]:border-l-2 [&_blockquote]:border-cyan-400 [&_blockquote]:bg-cyan-500/5 [&_blockquote]:px-4 [&_blockquote]:py-2.5 [&_blockquote]:rounded-r-xl [&_pre]:p-4 [&_pre]:rounded-xl [&_pre]:bg-[#050812] [&_pre]:border [&_pre]:border-white/10 [&_pre]:overflow-x-auto [&_code]:font-mono [&_code]:text-emerald-300 [&_code]:text-xs [&_table]:block [&_table]:w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:my-3 [&_th]:border [&_th]:border-white/15 [&_th]:bg-cyan-500/10 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-xs [&_th]:text-cyan-300 [&_td]:border [&_td]:border-white/10 [&_td]:px-3 [&_td]:py-2 [&_td]:text-xs [&_a]:max-w-full [&_img]:max-w-full [&_img]:h-auto [&_hr]:border-white/10 [&_hr]:my-4 ${className}`}
        dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
      />
    );
  }

  const headingCounter = new Map<string, number>();
  const nextHeadingId = (children: React.ReactNode): string => {
    const base = slugifyGuideHeading(extractNodeText(children));
    const count = headingCounter.get(base) || 0;
    headingCounter.set(base, count + 1);
    return count > 0 ? `${base}-${count + 1}` : base;
  };

  return (
    <div className={`space-y-3 ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1
              id={nextHeadingId(children)}
              className={`${compact ? 'text-base' : 'text-xl sm:text-2xl'} font-extrabold text-white mt-5 mb-2 pb-2 border-b border-white/10 scroll-mt-24`}
            >
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2
              id={nextHeadingId(children)}
              className={`${compact ? 'text-sm' : 'text-lg sm:text-xl'} font-bold text-cyan-300 mt-5 mb-2 flex items-center gap-2 scroll-mt-24`}
            >
              <span className="w-1.5 h-5 rounded-full bg-gradient-to-b from-cyan-400 to-purple-500 shrink-0" />
              <span>{children}</span>
            </h2>
          ),
          h3: ({ children }) => (
            <h3
              id={nextHeadingId(children)}
              className={`${compact ? 'text-xs' : 'text-base'} font-bold text-white mt-4 mb-1.5 scroll-mt-24`}
            >
              {children}
            </h3>
          ),
          p: ({ children }) => (
            <p className={`${compact ? 'text-xs' : 'text-sm sm:text-[15px]'} leading-relaxed text-slate-200 whitespace-pre-line mb-3 last:mb-0`}>
              {children}
            </p>
          ),
          strong: ({ children }) => <strong className="font-bold text-white">{children}</strong>,
          em: ({ children }) => <em className="italic text-slate-300">{children}</em>,
          ul: ({ children }) => <ul className="my-2.5 space-y-1.5 pl-1">{children}</ul>,
          ol: ({ children }) => <ol className="my-2.5 space-y-1.5 pl-5 list-decimal text-cyan-300 marker:font-mono marker:font-bold">{children}</ol>,
          li: ({ children, className: liClass }: any) => {
            const isTask = String(liClass || '').includes('task-list-item');
            if (isTask) {
              return (
                <li className={`flex items-start gap-2.5 ${compact ? 'text-xs' : 'text-sm'} text-slate-200 leading-relaxed list-none`}>
                  {children}
                </li>
              );
            }
            return (
              <li className={`${compact ? 'text-xs' : 'text-sm sm:text-[15px]'} text-slate-200 leading-relaxed pl-1`}>
                {children}
              </li>
            );
          },
          input: ({ checked, type, ...props }: any) =>
            type === 'checkbox' ? (
              <input
                type="checkbox"
                checked={Boolean(checked)}
                readOnly
                className="mt-1 w-4 h-4 rounded accent-cyan-400 border-white/20 bg-slate-900 shrink-0 cursor-default"
                {...props}
              />
            ) : (
              <input type={type} {...props} />
            ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-3 border-cyan-400 bg-cyan-500/[0.06] px-4 py-3 my-3 rounded-r-2xl text-slate-200 text-xs sm:text-sm leading-relaxed">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto my-4 rounded-2xl border border-white/10 bg-[#070b14]">
              <table className="w-full text-xs font-mono border-collapse">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-cyan-500/12 text-cyan-300">{children}</thead>,
          tbody: ({ children }) => <tbody className="divide-y divide-white/[0.06]">{children}</tbody>,
          tr: ({ children }) => <tr className="hover:bg-white/[0.02] transition-colors">{children}</tr>,
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 text-left font-bold text-cyan-300 text-[11px] uppercase tracking-wider">
              {children}
            </th>
          ),
          td: ({ children }) => <td className="px-3.5 py-2.5 text-slate-300 text-xs">{children}</td>,
          hr: () => <hr className="my-5 border-white/10" />,
          pre: ({ children }) => <>{children}</>,
          code: ({ className: codeClass, children, ...props }: any) => {
            const codeText = String(children || '').replace(/\n$/, '');
            const isBlock = Boolean(codeClass) || codeText.includes('\n');
            if (!isBlock) {
              return (
                <code
                  className="px-1.5 py-0.5 rounded-md bg-cyan-500/10 text-cyan-200 font-mono text-[11.5px] border border-cyan-500/25 break-all"
                  {...props}
                >
                  {children}
                </code>
              );
            }
            const language = (codeClass || '').replace('language-', '').trim();
            return <CodeBlockWithCopy language={language} codeText={codeText} />;
          },
          a: ({ href = '', children }) => {
            const safeHref = /^(?:javascript|data|vbscript):/i.test(href) ? '#' : href;
            const isMailOrTel = safeHref.startsWith('mailto:') || safeHref.startsWith('tel:');
            return (
              <a
                href={safeHref}
                target={isMailOrTel ? undefined : '_blank'}
                rel={isMailOrTel ? undefined : 'noopener noreferrer'}
                className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-0.5 mx-0.5 my-0.5 rounded-lg border border-cyan-400/45 bg-cyan-500/15 text-cyan-200 font-semibold text-xs sm:text-sm underline decoration-cyan-400/60 underline-offset-2 shadow-[0_0_14px_rgba(34,211,238,0.28)] hover:bg-cyan-500/25 hover:border-cyan-300 hover:text-white hover:shadow-[0_0_20px_rgba(34,211,238,0.5)] transition-all break-all"
              >
                <span className="break-all">{children}</span>
                {!isMailOrTel && <ExternalLink className="w-3.5 h-3.5 shrink-0 text-cyan-300" />}
              </a>
            );
          },
        }}
      >
        {preparedMarkdown}
      </ReactMarkdown>
    </div>
  );
};

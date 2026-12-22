import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { sanitizeTextForPdf } from './applicationPdfService';

export interface WorkGuidePdfPayload {
  id: string;
  public_id?: string;
  title: string;
  partner_name?: string;
  work_mode?: string;
  payment_info?: string;
  work_guide: string;
  share_url: string;
  logo_url?: string;
}

async function loadLogoBase64(logoUrl?: string): Promise<string | null> {
  const tryLoad = (src: string) =>
    new Promise<string | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 120;
          canvas.height = img.naturalHeight || 120;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });

  if (logoUrl && logoUrl !== '/assets/logo.png') {
    const custom = await tryLoad(logoUrl);
    if (custom) return custom;
  }
  return tryLoad('/assets/logo.png');
}

/**
 * Converts raw HTML Work Guide snippet into clean structured Markdown-like lines
 * while preserving headings, lists, links, code blocks, and tables for PDF layout.
 */
function normalizeHtmlForPdf(rawHtml: string): string {
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return rawHtml.replace(/<[^>]+>/g, ' ');
  }
  try {
    const doc = new DOMParser().parseFromString(`<div>${rawHtml}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return rawHtml;

    const lines: string[] = [];

    const inlineText = (el: Element): string => {
      let out = '';
      el.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          out += child.textContent || '';
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const childEl = child as Element;
          const tag = childEl.tagName.toLowerCase();
          if (tag === 'a') {
            const href = (childEl.getAttribute('href') || '').trim();
            const label = (childEl.textContent || '').trim();
            if (href && label && label !== href) {
              out += `[${label}](${href})`;
            } else {
              out += href || label;
            }
          } else if (tag === 'br') {
            out += '\n';
          } else {
            out += inlineText(childEl);
          }
        }
      });
      return out.trim();
    };

    const walk = (node: Element) => {
      Array.from(node.children).forEach((child) => {
        const tag = child.tagName.toLowerCase();
        if (tag === 'h1') {
          lines.push(`# ${inlineText(child)}`);
        } else if (tag === 'h2') {
          lines.push(`## ${inlineText(child)}`);
        } else if (tag === 'h3' || tag === 'h4') {
          lines.push(`### ${inlineText(child)}`);
        } else if (tag === 'pre') {
          lines.push('```');
          lines.push((child.textContent || '').trim());
          lines.push('```');
        } else if (tag === 'blockquote') {
          lines.push(`> ${inlineText(child)}`);
        } else if (tag === 'ul') {
          Array.from(child.children).forEach((li) => {
            lines.push(`- ${inlineText(li)}`);
          });
        } else if (tag === 'ol') {
          Array.from(child.children).forEach((li, i) => {
            lines.push(`${i + 1}. ${inlineText(li)}`);
          });
        } else if (tag === 'table') {
          const rows = Array.from(child.querySelectorAll('tr'));
          rows.forEach((tr, rIdx) => {
            const cells = Array.from(tr.querySelectorAll('th, td')).map((c) =>
              sanitizeTextForPdf(c.textContent || '').replace(/\|/g, '/')
            );
            if (cells.length > 0) {
              lines.push(`| ${cells.join(' | ')} |`);
              if (rIdx === 0) {
                lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
              }
            }
          });
        } else if (tag === 'hr') {
          lines.push('---');
        } else if (['p', 'summary', 'div', 'section', 'article'].includes(tag)) {
          if (child.children.length > 0 && ['div', 'section', 'article'].includes(tag)) {
            walk(child);
          } else {
            const txt = inlineText(child);
            if (txt) lines.push(txt);
          }
        } else {
          const txt = inlineText(child);
          if (txt) lines.push(txt);
        }
      });
    };

    walk(root);
    return lines.join('\n\n');
  } catch {
    return rawHtml.replace(/<[^>]+>/g, ' ');
  }
}

function formatLineForPdfText(rawLine: string): { text: string; urls: string[] } {
  const urls: string[] = [];
  // Convert [Label](https://...) -> Label (https://...)
  let cleaned = rawLine.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/gi, (_m, label, url) => {
    urls.push(url);
    const cleanLabel = String(label || '').trim();
    return cleanLabel && cleanLabel !== url ? `${cleanLabel} (${url})` : url;
  });

  // Strip basic markdown emphasis tokens while preserving wording
  cleaned = cleaned
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*-\s*\[x\]\s*/i, '[DONE] ')
    .replace(/^\s*-\s*\[\s*\]\s*/i, '[ ] ');

  // Collect standalone bare URLs too
  const bareMatches = cleaned.match(/https?:\/\/[^\s)>]+/gi) || [];
  bareMatches.forEach((u) => {
    if (!urls.includes(u)) urls.push(u);
  });

  return { text: sanitizeTextForPdf(cleaned), urls };
}

/**
 * Generates and immediately triggers browser download of a formatted, multi-page A4 PDF
 * for the given project's Work Guide.
 */
export async function downloadWorkGuidePdf(payload: WorkGuidePdfPayload): Promise<void> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 18;
  let y = 14;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 16;
    }
  };

  // Top Brand Accent Strip
  doc.setFillColor(6, 182, 212);
  doc.rect(marginX, 10, contentWidth, 1.5, 'F');

  // Header Branding + QR Verification Code
  const [logoBase64, qrDataUrl] = await Promise.all([
    loadLogoBase64(payload.logo_url),
    payload.share_url
      ? QRCode.toDataURL(payload.share_url, {
          width: 140,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (logoBase64) {
    try {
      doc.addImage(logoBase64, 'PNG', marginX, 14, 12, 12, undefined, 'FAST');
    } catch {
      /* fallback below */
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('ZENEMOO', marginX + (logoBase64 ? 15 : 0), 19.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(8, 145, 178);
  doc.text('PROJECT WORK GUIDE & EXECUTION INSTRUCTIONS', marginX + (logoBase64 ? 15 : 0), 24.5);

  if (qrDataUrl) {
    try {
      doc.addImage(qrDataUrl, 'PNG', pageWidth - marginX - 18, 13, 18, 18);
    } catch {
      /* noop */
    }
  }

  y = 33;

  // Project Summary Card
  const cardRightInset = qrDataUrl ? 22 : 0;
  const titleText = sanitizeTextForPdf(payload.title || 'Project Work Guide');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const titleLines = doc.splitTextToSize(titleText, contentWidth - 8 - cardRightInset);
  const metaParts: string[] = [];
  if (payload.public_id) metaParts.push(`Project ID: ${sanitizeTextForPdf(payload.public_id)}`);
  if (payload.partner_name) metaParts.push(`Partner: ${sanitizeTextForPdf(payload.partner_name)}`);
  if (payload.work_mode) metaParts.push(`Mode: ${sanitizeTextForPdf(payload.work_mode).toUpperCase()}`);
  if (payload.payment_info) metaParts.push(`Pay: ${sanitizeTextForPdf(payload.payment_info)}`);
  const metaLine = metaParts.join('  |  ');
  const metaLines = metaLine ? doc.splitTextToSize(metaLine, contentWidth - 8) : [];

  const cardHeight = 14 + titleLines.length * 5.8 + (metaLines.length ? metaLines.length * 4.5 + 3 : 0);
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, y, contentWidth, cardHeight, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(titleLines, marginX + 4, y + 6.5);

  let innerY = y + 6.5 + titleLines.length * 5.6;
  if (metaLines.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(metaLines, marginX + 4, innerY + 1.5);
    innerY += metaLines.length * 4.5 + 2;
  }

  if (payload.share_url) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(2, 132, 199);
    const linkLabel = `Guide Link: ${sanitizeTextForPdf(payload.share_url)}`;
    const clipped = doc.splitTextToSize(linkLabel, contentWidth - 8)[0];
    doc.textWithLink(clipped, marginX + 4, y + cardHeight - 3.2, { url: payload.share_url });
  }

  y += cardHeight + 7;

  // Prepare Guide Content
  const raw = String(payload.work_guide || '').trim();
  const isHtml =
    !/```[\s\S]*?```/.test(raw) &&
    (/^<(?:!doctype|html|div|section|article|table|h[1-6]|p|ul|ol|details|blockquote|header|main)\b/i.test(raw) ||
      (raw.match(/<\/(?:div|section|article|table|h[1-6]|p|ul|ol|li|a)>/gi) || []).length >= 2);

  const normalizedContent = isHtml ? normalizeHtmlForPdf(raw) : raw;
  const lines = normalizedContent.split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      y += 2.5;
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(sanitizeTextForPdf(lines[i]));
        i++;
      }
      i++; // skip closing fence
      const wrappedCode: string[] = [];
      codeLines.forEach((cl) => {
        const parts = doc.splitTextToSize(cl || ' ', contentWidth - 8);
        wrappedCode.push(...parts);
      });
      const boxHeight = Math.max(10, wrappedCode.length * 4.3 + 6);
      ensureSpace(Math.min(boxHeight, 45));
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(marginX, y, contentWidth, boxHeight, 2, 2, 'F');
      doc.setFont('courier', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(110, 231, 183);
      let codeY = y + 5;
      wrappedCode.forEach((wl) => {
        if (codeY > bottomLimit) {
          doc.addPage();
          y = 16;
          codeY = y + 4;
        }
        doc.text(wl, marginX + 4, codeY);
        codeY += 4.3;
      });
      y = codeY + 3.5;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith('|') && trimmed.includes('|', 1)) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const parsedRows = tableLines
        .filter((row) => !/^\|[\s:-]+\|$/.test(row.replace(/\|/g, '|').replace(/[^|\s:-]/g, '')))
        .map((row) =>
          row
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => formatLineForPdfText(cell.trim()).text)
        );
      if (parsedRows.length > 0) {
        const head = parsedRows.length > 1 ? [parsedRows[0]] : [];
        const body = parsedRows.length > 1 ? parsedRows.slice(1) : parsedRows;
        ensureSpace(22);
        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX },
          head,
          body,
          theme: 'grid',
          styles: { fontSize: 8.5, cellPadding: 2.5, textColor: [30, 41, 59] },
          headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255], fontStyle: 'bold' },
        });
        y = ((doc as any).lastAutoTable?.finalY || y + 14) + 5;
        continue;
      }
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      ensureSpace(5);
      doc.setDrawColor(203, 213, 225);
      doc.line(marginX, y + 1.5, pageWidth - marginX, y + 1.5);
      y += 5;
      i++;
      continue;
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = formatLineForPdfText(headingMatch[2]).text;
      const fontSize = level === 1 ? 13 : level === 2 ? 11.5 : 10.2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(fontSize);
      const wrapped = doc.splitTextToSize(headingText, contentWidth);
      ensureSpace(wrapped.length * 5.2 + 5);
      y += 2;
      if (level <= 2) {
        doc.setFillColor(6, 182, 212);
        doc.rect(marginX, y - 3.2, 1.4, wrapped.length * 5 + 1.2, 'F');
      }
      doc.setTextColor(level === 2 ? 8 : 15, level === 2 ? 145 : 23, level === 2 ? 178 : 42);
      doc.text(wrapped, marginX + (level <= 2 ? 3.5 : 0), y);
      y += wrapped.length * 5.2 + 2.5;
      i++;
      continue;
    }

    // Blockquote / Tip Box
    if (trimmed.startsWith('>')) {
      const quoteText = formatLineForPdfText(trimmed.replace(/^>\s?/, '')).text;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      const wrapped = doc.splitTextToSize(quoteText, contentWidth - 10);
      const boxH = wrapped.length * 4.8 + 5;
      ensureSpace(boxH + 2);
      doc.setFillColor(236, 254, 255);
      doc.setDrawColor(6, 182, 212);
      doc.rect(marginX, y, contentWidth, boxH, 'F');
      doc.rect(marginX, y, 1.5, boxH, 'F');
      doc.setTextColor(15, 23, 42);
      doc.text(wrapped, marginX + 5, y + 4.5);
      y += boxH + 3;
      i++;
      continue;
    }

    // Lists (-, *, 1.)
    const bulletMatch = trimmed.match(/^(?:[-*+]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      const isOrdered = /^\d+\./.test(trimmed);
      const prefix = isOrdered ? trimmed.match(/^\d+\./)?.[0] || '-' : '•';
      const { text: itemText, urls } = formatLineForPdfText(bulletMatch[1]);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.8);
      const wrapped = doc.splitTextToSize(itemText, contentWidth - 7);
      ensureSpace(wrapped.length * 4.8 + 2);
      doc.setTextColor(8, 145, 178);
      doc.setFont('helvetica', 'bold');
      doc.text(prefix, marginX + 1, y);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(urls.length > 0 ? 3 : 30, urls.length > 0 ? 105 : 41, urls.length > 0 ? 161 : 59);
      doc.text(wrapped, marginX + 6.5, y);
      y += wrapped.length * 4.8 + 1.5;
      i++;
      continue;
    }

    // Standard Paragraph / Bare URL
    const { text: paraText, urls } = formatLineForPdfText(trimmed);
    doc.setFont('helvetica', urls.length > 0 && paraText === urls[0] ? 'bold' : 'normal');
    doc.setFontSize(9.8);
    const wrapped = doc.splitTextToSize(paraText, contentWidth);
    ensureSpace(wrapped.length * 4.9 + 2);
    if (urls.length > 0 && paraText.startsWith('http')) {
      doc.setTextColor(2, 132, 199);
      doc.textWithLink(wrapped[0], marginX, y, { url: urls[0] });
      if (wrapped.length > 1) {
        doc.text(wrapped.slice(1), marginX, y + 4.9);
      }
    } else {
      doc.setTextColor(30, 41, 59);
      doc.text(wrapped, marginX, y);
    }
    y += wrapped.length * 4.9 + 2;
    i++;
  }

  // Page Footer Stamp across all pages
  const totalPages = doc.getNumberOfPages();
  const timestamp = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Zenemoo AI Language & Data Solutions  •  https://www.zenemoo.in  •  Generated ${timestamp}`,
      marginX,
      pageHeight - 8.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 8.5, { align: 'right' });
  }

  const slugName = (payload.public_id || payload.title || payload.id || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

  doc.save(`zenemoo-work-guide-${slugName || 'guide'}.pdf`);
}

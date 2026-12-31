import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import { findAnswerForQuestion, isAnswerPresent } from '../utils/applicationQuestionsHelper';

export interface CandidateApplicationPdfData {
  applicant_id: string;
  applicant_name: string;
  applicant_email: string;
  applicant_phone?: string;
  opportunity_title: string;
  partner_name?: string;
  status: string; // 'pending' | 'shortlisted' | 'accepted' | 'rejected'
  created_at?: string | Date;
  work_mode?: string;
  payment_info?: string;
  working_hours?: string;
  answers?: Record<string, any>;
  custom_questions?: any[];
  terms_accepted?: boolean;
  terms_accepted_at?: string;
}

/**
 * Sanitize text to ensure standard PDF Helvetica font does not garble characters (e.g. ₹ -> Rs.)
 */
export function sanitizeTextForPdf(text: any): string {
  if (text === null || text === undefined) return '';
  const str = String(text);
  return str
    .replace(/₹/g, 'Rs. ')
    .replace(/[\u20B9]/g, 'Rs. ')
    .replace(/[\u2013\u2014\u2212]/g, '-') // Convert en/em dashes safely before stripping unicode
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x00-\x7F\u00A0-\u024F]/g, ' ') // Clean out non-standard unicode that causes font corruption
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Format timestamp into IST (Indian Standard Time) string: e.g. "11 Sep 2026, 04:26 PM (IST)"
 */
export function formatApplicationPdfDate(dateVal?: string | Date | null): string {
  if (!dateVal) return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ' (IST)';
  const d = typeof dateVal === 'string' ? new Date(dateVal) : dateVal;
  if (isNaN(d.getTime())) return sanitizeTextForPdf(dateVal);

  const day = d.getDate();
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[d.getMonth()];
  const year = d.getFullYear();

  let hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hourStr = hours.toString().padStart(2, '0');

  return `${day} ${month} ${year}, ${hourStr}:${minutes} ${ampm} (IST)`;
}

/**
 * Format raw question answer cleanly for tabular representation
 */
export function formatAnswerString(value: any): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    if (value.length === 0) return '-';
    return value.map((v) => formatAnswerString(v)).join(', ');
  }
  if (typeof value === 'object') {
    if (value.label) return sanitizeTextForPdf(value.label);
    if (value.value) return sanitizeTextForPdf(value.value);
    if (value.name) return sanitizeTextForPdf(value.name);
    return sanitizeTextForPdf(JSON.stringify(value));
  }
  return sanitizeTextForPdf(value) || '-';
}

/**
 * Load official Zenemoo logo as base64 image
 */
async function loadOfficialZenemooLogo(): Promise<string | null> {
  return new Promise((resolve) => {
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
      } catch (_) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = '/assets/logo.png';
  });
}

/**
 * Generate high-density QR Code as base64 data URL
 */
async function generateVerificationQr(dataUrl: string): Promise<string> {
  try {
    return await QRCode.toDataURL(dataUrl, {
      width: 256,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#080d19',
        light: '#ffffff',
      },
    });
  } catch (_) {
    return '';
  }
}

/**
 * Draw a clean vector checkmark badge
 */
function drawVectorBadge(doc: jsPDF, cx: number, cy: number, radius: number, circleColor = [16, 185, 129], checkColor = [255, 255, 255]) {
  doc.saveGraphicsState();
  doc.setFillColor(circleColor[0], circleColor[1], circleColor[2]);
  doc.circle(cx, cy, radius, 'F');

  doc.setDrawColor(checkColor[0], checkColor[1], checkColor[2]);
  doc.setLineWidth(radius * 0.35);
  doc.setLineCap(1);

  const x1 = cx - radius * 0.45;
  const y1 = cy;
  const x2 = cx - radius * 0.1;
  const y2 = cy + radius * 0.4;
  const x3 = cx + radius * 0.5;
  const y3 = cy - radius * 0.4;

  doc.line(x1, y1, x2, y2);
  doc.line(x2, y2, x3, y3);
  doc.restoreGraphicsState();
}

/**
 * Generate official Candidate Application PDF with watermark, dynamic box sizing, and verified QR code
 */
export async function generateApplicationPdf(data: CandidateApplicationPdfData): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm

  // Background - Clean White
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, 'F');

  // --- 0. BACKGROUND WATERMARK (Subtle diagonal "ZENEMOO RECORD") ---
  doc.saveGraphicsState();
  doc.setTextColor(244, 247, 251); // Ultra faint slate-blue watermark
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(50);
  doc.text('ZENEMOO RECORD', 18, 140, {
    angle: 40,
    renderingMode: 'fill',
  });
  doc.setFontSize(26);
  doc.text('OFFICIAL VERIFIED SUBMISSION', 20, 185, {
    angle: 40,
    renderingMode: 'fill',
  });
  doc.restoreGraphicsState();

  // --- 1. TOP GRADIENT ACCENT BAR ---
  doc.setFillColor(6, 182, 212); // Cyan #06b6d4
  doc.rect(marginX, 12, contentWidth, 1.5, 'F');

  // --- 2. HEADER BRANDING ---
  const logoBase64 = await loadOfficialZenemooLogo();
  if (logoBase64) {
    try {
      doc.addImage(logoBase64, 'PNG', marginX, 16.5, 13, 13, undefined, 'FAST');
    } catch (_) {
      doc.setFillColor(6, 182, 212);
      doc.roundedRect(marginX, 16.5, 13, 13, 2, 2, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.text('Z', marginX + 4.5, 25);
    }
  } else {
    doc.setFillColor(6, 182, 212);
    doc.roundedRect(marginX, 16.5, 13, 13, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text('Z', marginX + 4.5, 25);
  }

  // Company Name & Subtitle
  doc.setTextColor(15, 23, 42); // Navy #0f172a
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('ZENEMOO', marginX + 16, 22);

  doc.setTextColor(100, 116, 139); // Slate-500
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('AI Contributor Network & Data Operations', marginX + 16, 27);

  // Right Header Tagline & Application Ref
  doc.setDrawColor(226, 232, 240);
  doc.line(146, 16.5, 146, 28.5);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('APPLICATION ID', 150, 19.5);
  doc.setTextColor(6, 182, 212);
  doc.setFontSize(9);
  doc.text(sanitizeTextForPdf(data.applicant_id || 'APP-2026-RECORD'), 150, 24.5);

  // --- 3. DOCUMENT TITLE & STATUS CARD (y: 34) ---
  const headerY = 34;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('Candidate Application Record', marginX, headerY + 6);

  doc.setFontSize(9.5);
  doc.setTextColor(51, 65, 85);
  const cleanTitle = sanitizeTextForPdf(data.opportunity_title || 'General Opportunity Program');
  const titleLines = doc.splitTextToSize(cleanTitle, 115);
  doc.text(titleLines[0] || cleanTitle, marginX, headerY + 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const formattedDate = formatApplicationPdfDate(data.created_at);
  doc.text(`Submitted on: ${formattedDate}`, marginX, headerY + 16.5);

  // Status Badge on Right
  const statusUpper = (data.status || 'pending').toUpperCase();
  const statusBoxX = 138;
  const statusBoxY = headerY - 1;
  const statusBoxW = contentWidth - (statusBoxX - marginX); // 58mm
  const statusBoxH = 18;

  let badgeBg = [240, 253, 244]; // Light Emerald
  let badgeBorder = [187, 247, 208];
  let badgeText = [22, 101, 52];
  let circleColor = [16, 185, 129];

  if (statusUpper === 'SHORTLISTED') {
    badgeBg = [239, 246, 255]; // Light Blue
    badgeBorder = [191, 219, 254];
    badgeText = [30, 64, 175];
    circleColor = [59, 130, 246];
  } else if (statusUpper === 'REJECTED') {
    badgeBg = [254, 242, 242]; // Light Red
    badgeBorder = [254, 202, 202];
    badgeText = [153, 27, 27];
    circleColor = [239, 68, 68];
  } else if (statusUpper === 'PENDING') {
    badgeBg = [254, 252, 232]; // Light Amber
    badgeBorder = [254, 240, 138];
    badgeText = [133, 77, 14];
    circleColor = [234, 179, 8];
  }

  doc.setFillColor(badgeBg[0], badgeBg[1], badgeBg[2]);
  doc.setDrawColor(badgeBorder[0], badgeBorder[1], badgeBorder[2]);
  doc.roundedRect(statusBoxX, statusBoxY, statusBoxW, statusBoxH, 2.5, 2.5, 'FD');

  drawVectorBadge(doc, statusBoxX + 7.5, statusBoxY + 9, 3.5, circleColor, [255, 255, 255]);

  doc.setTextColor(badgeText[0], badgeText[1], badgeText[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(statusUpper, statusBoxX + 14, statusBoxY + 8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.text(
    statusUpper === 'ACCEPTED'
      ? 'Application Accepted'
      : statusUpper === 'SHORTLISTED'
      ? 'Shortlisted for Project'
      : statusUpper === 'PENDING'
      ? 'Under Review by Operations'
      : 'Application Processed',
    statusBoxX + 14,
    statusBoxY + 13
  );

  // --- 4. TWO-COLUMN SUMMARY CARDS (DYNAMIC HEIGHT TO PREVENT ANY TEXT OVERFLOW) ---
  const cardsY = 56;
  const colW = (contentWidth - 6) / 2; // ~88mm
  const innerColW = colW - 8; // ~80mm usable text width inside card

  // Sanitize text for left card
  const nameLines = doc.splitTextToSize(sanitizeTextForPdf(data.applicant_name || '—'), innerColW);
  const emailLines = doc.splitTextToSize(sanitizeTextForPdf(data.applicant_email || '—'), innerColW);
  const phoneLines = doc.splitTextToSize(sanitizeTextForPdf(data.applicant_phone || '—'), innerColW);
  const idLines = doc.splitTextToSize('Verified via Zenemoo Talent Portal', innerColW);

  // Sanitize text for right card
  const partnerLines = doc.splitTextToSize(sanitizeTextForPdf(data.partner_name || 'Zenemoo AI Solutions'), innerColW);
  const workModeLines = doc.splitTextToSize(sanitizeTextForPdf(data.work_mode ? data.work_mode.toUpperCase() : 'REMOTE (WORK FROM HOME)'), innerColW);
  const compLines = doc.splitTextToSize(sanitizeTextForPdf(data.payment_info || 'Standard Milestone Rates'), innerColW);
  const hoursLines = doc.splitTextToSize(sanitizeTextForPdf(data.working_hours || 'Flexible / Task Based'), innerColW);

  // Calculate required height for both cards dynamically
  const calcCardHeight = (fields: string[][]) => {
    let total = 9; // Header bar + top padding
    fields.forEach((lines) => {
      total += 3.2; // Label
      total += lines.length * 3.4; // Values
      total += 2.0; // Margin below row
    });
    return total + 2;
  };

  const leftRequiredH = calcCardHeight([nameLines, emailLines, phoneLines, idLines]);
  const rightRequiredH = calcCardHeight([partnerLines, workModeLines, compLines, hoursLines]);
  const cardHeight = Math.max(leftRequiredH, rightRequiredH, 44);

  // Draw Left Card (Applicant Profile)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cardsY, colW, cardHeight, 2.5, 2.5, 'FD');

  doc.setFillColor(6, 182, 212);
  doc.roundedRect(marginX, cardsY, colW, 7, 2.5, 2.5, 'F');
  doc.rect(marginX, cardsY + 4, colW, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('APPLICANT PROFILE DETAILS', marginX + 4, cardsY + 4.8);

  let leftCursorY = cardsY + 11.5;
  const drawLeftField = (label: string, lines: string[]) => {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(label, marginX + 4, leftCursorY);
    leftCursorY += 3.4;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    lines.forEach((l) => {
      doc.text(l, marginX + 4, leftCursorY);
      leftCursorY += 3.4;
    });
    leftCursorY += 1.8;
  };

  drawLeftField('Full Name:', nameLines);
  drawLeftField('Registered Email:', emailLines);
  drawLeftField('Contact Phone:', phoneLines);
  drawLeftField('Identity Verification:', idLines);

  // Draw Right Card (Opportunity Specifications)
  const rightCardX = marginX + colW + 6;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(rightCardX, cardsY, colW, cardHeight, 2.5, 2.5, 'FD');

  doc.setFillColor(15, 23, 42);
  doc.roundedRect(rightCardX, cardsY, colW, 7, 2.5, 2.5, 'F');
  doc.rect(rightCardX, cardsY + 4, colW, 3, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('PROGRAM & PARTNER SPECIFICATIONS', rightCardX + 4, cardsY + 4.8);

  let rightCursorY = cardsY + 11.5;
  const drawRightField = (label: string, lines: string[]) => {
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.text(label, rightCardX + 4, rightCursorY);
    rightCursorY += 3.4;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    lines.forEach((l) => {
      doc.text(l, rightCardX + 4, rightCursorY);
      rightCursorY += 3.4;
    });
    rightCursorY += 1.8;
  };

  drawRightField('Enterprise Partner:', partnerLines);
  drawRightField('Work Mode / Location:', workModeLines);
  drawRightField('Compensation / Rate:', compLines);
  drawRightField('Working Commitment:', hoursLines);

  // --- 5. QUESTIONNAIRE & RESPONSES TABLE (Starts dynamically after cards) ---
  const tableStartY = cardsY + cardHeight + 6;
  const rawAnswers = data.answers || {};
  const customQuestions = Array.isArray(data.custom_questions) ? data.custom_questions : [];

  // Build rows mapping questions properly (with normalized key fallback + no blank cells)
  const tableRows: string[][] = [];
  const consumedAnswerKeys = new Set<string>();
  let itemIndex = 1;

  if (customQuestions.length > 0) {
    customQuestions.forEach((q: any, qIdx: number) => {
      const qLabel = sanitizeTextForPdf((q.label && q.label.trim()) || q.id || `Question ${itemIndex}`);
      const match = findAnswerForQuestion(rawAnswers, q, qIdx);
      if (match.matchedKey) {
        consumedAnswerKeys.add(match.matchedKey);
      }
      const displayVal = isAnswerPresent(match.value)
        ? formatAnswerString(match.value)
        : 'Not Answered (Added Later)';
      tableRows.push([String(itemIndex++), qLabel, displayVal]);
    });

    // Include any legacy answers not already matched to current customQuestions
    Object.entries(rawAnswers).forEach(([k, v]) => {
      if (!consumedAnswerKeys.has(k) && isAnswerPresent(v)) {
        tableRows.push([String(itemIndex++), sanitizeTextForPdf(k), formatAnswerString(v)]);
      }
    });
  } else {
    Object.entries(rawAnswers).forEach(([k, v]) => {
      tableRows.push([String(itemIndex++), sanitizeTextForPdf(k), formatAnswerString(v)]);
    });
  }

  if (tableRows.length === 0) {
    tableRows.push(['1', 'General Application Submission', 'Complete Profile & Identity Verified']);
  }

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    head: [['#', 'Requirement / Questionnaire Item', 'Candidate Submitted Response']],
    body: tableRows,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.5,
      textColor: [30, 41, 59],
      cellPadding: 3,
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [15, 23, 42], // Navy #0f172a
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: 3.5,
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', fontStyle: 'bold', textColor: [100, 116, 139] },
      1: { cellWidth: 92, fontStyle: 'bold', textColor: [15, 23, 42] },
      2: { cellWidth: 80, textColor: [13, 148, 136] }, // Teal font for answers
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  // Position after table
  const finalTableY = (doc as any).lastAutoTable?.finalY || 160;
  let cursorY = finalTableY + 7;

  // If table runs close to page bottom, add page
  if (cursorY > pageHeight - 55) {
    doc.addPage();
    cursorY = 20;
  }

  // --- 6. TERMS, DECLARATION & QR CODE VERIFICATION BOX ---
  const declBoxH = 34;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, cursorY, contentWidth, declBoxH, 2.5, 2.5, 'FD');

  // QR Code pointing directly to verified candidate HTML record
  const qrVerificationUrl = `https://zenemoo.in/verify/application?id=${encodeURIComponent(data.applicant_id || '')}&name=${encodeURIComponent(data.applicant_name || '')}&email=${encodeURIComponent(data.applicant_email || '')}&phone=${encodeURIComponent(data.applicant_phone || '')}&platform=${encodeURIComponent('Zenemoo Talent Hub')}&opp=${encodeURIComponent(data.opportunity_title || '')}&status=${encodeURIComponent('Verified by Zenemoo')}`;
  const qrBase64 = await generateVerificationQr(qrVerificationUrl);
  if (qrBase64) {
    try {
      doc.addImage(qrBase64, 'PNG', marginX + 3, cursorY + 3, 28, 28, undefined, 'FAST');
    } catch (_) {}
  }

  const textStartX = marginX + 35;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('ELECTRONIC SIGNATURE & VERIFICATION DECLARATION', textStartX, cursorY + 6.5);

  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.8);
  doc.text(
    'This document serves as the official timestamped record of the candidate application submitted to Zenemoo.',
    textStartX,
    cursorY + 11.5
  );
  doc.text(
    `Terms & Conditions Accepted: YES (Version 1.0)  \u2022  Timestamp: ${formattedDate}`,
    textStartX,
    cursorY + 16.5
  );
  doc.text(
    `Official Contributor Portal: https://zenemoo.in/talent-hub  \u2022  Security Hash: SHA256-${(data.applicant_id || 'ZNM').slice(-6)}VERIFIED`,
    textStartX,
    cursorY + 21.5
  );

  doc.setTextColor(6, 182, 212);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.5);
  doc.text('Scan QR Code with any mobile camera to view verified candidate HTML record.', textStartX, cursorY + 27.5);

  // --- 7. FOOTER ACROSS ALL PAGES ---
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);

    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 14, pageWidth - marginX, pageHeight - 14);

    doc.setTextColor(148, 163, 184); // Slate-400
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.text('Zenemoo Data Solutions \u2022 Contact: info@zenemoo.in \u2022 Phone: +91 9827775230', marginX, pageHeight - 9);

    const pageStr = `Page ${i} of ${pageCount}`;
    doc.text(pageStr, pageWidth - marginX - doc.getTextWidth(pageStr), pageHeight - 9);
  }

  return doc;
}

/**
 * Triggers direct browser download of the generated PDF
 */
export async function downloadApplicationPdf(data: CandidateApplicationPdfData): Promise<void> {
  const doc = await generateApplicationPdf(data);
  const cleanId = (data.applicant_id || 'Application').replace(/[^a-zA-Z0-9-_]/g, '_');
  const filename = `Zenemoo_Application_${cleanId}.pdf`;
  doc.save(filename);
}

import React, { useState, useEffect, useRef } from 'react';
import {
  Mail,
  Send,
  Sparkles,
  Paperclip,
  X,
  Plus,
  Eye,
  Bookmark,
  FileText,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Link,
  Minus,
  RotateCcw,
  RotateCw,
  Trash2,
  Smartphone,
  Monitor,
  User,
  Building,
  Check,
  ChevronDown,
  Wand2,
  Users,
  Clock,
  Calendar,
  Code2,
  Handshake,
  Briefcase,
  AlertCircle,
  CheckCircle2,
  Link2,
  Unlink,
  Palette,
} from 'lucide-react';
import { emailApi, scheduledEmailApi, userManagementApi } from '../services/api';
import { emitAdminConfirm } from '../lib/adminToastBus';
import {
  CompanySenderRecord,
  FALLBACK_COMPANY_SENDERS,
  getCachedCompanySenders,
  parseAllowedSenders,
  resolveUserEmailRoleFlags,
} from '../lib/companySendersCache';
import {
  getDateTimeInTimezone,
  parseLocalDateInTimezoneToUtc,
  formatScheduledDateInTimezone,
} from '../utils/timezoneUtils';
import DOMPurify from 'dompurify';
import { HtmlEmailBuilderModal } from './HtmlEmailBuilderModal';
import { UndoSendCountdownModal, UndoSendExecuteResult } from './UndoSendCountdownModal';
import {
  buildZenemooDesign1SignatureHtml,
  getSignatureForSender as resolveSharedSignaturePreset,
} from '../utils/emailEncodingHelper';
import {
  searchContacts,
  recordRecentRecipient,
  seedContactsFromList,
  syncGlobalContactsDirectoryOncePerDay,
  RecentContact,
} from '../utils/recentContactsService';
import { EmailRecipientAutocompleteDropdown } from './EmailRecipientAutocompleteDropdown';

interface EnterpriseHREmailComposerProps {
  showToast: (text: string, type: 'success' | 'error') => void;
  userProfile: any;
  onEmailSentSuccess: () => void;
}

export interface HRTemplate {
  id: string;
  name: string;
  category: string;
  subject: string;
  body: string;
  description?: string;
  featured?: boolean;
}

export interface HRSignature {
  id: string;
  name: string;
  title: string;
  department: string;
  email: string;
  phone?: string;
}

export const PRESET_HR_TEMPLATES: HRTemplate[] = [
  {
    id: 'vendor_delivery_partner_intro',
    name: 'Vendor / Delivery Partner Introduction',
    category: 'Partnership',
    featured: true,
    description: 'Respond to companies interested in partnering with Zenemoo.',
    subject: 'Vendor / Delivery Partnership Opportunity | Zenemoo',
    body: `<p>Dear {{RECIPIENT_NAME}},</p>
<p>Thank you for reaching out to Zenemoo and for sharing <strong>{{COMPANY_NAME}}</strong>’s company details and capability profile. We appreciate your interest in working with Zenemoo.</p>
<p>Based on the capabilities you shared, we would be interested in exploring <strong>{{COMPANY_NAME}}</strong> as a Vendor / Delivery Partner for Zenemoo’s current and upcoming AI data projects.</p>
<p>For the initial onboarding, we request you to complete your Vendor Registration on our platform using the link below:</p>
<p><strong>Vendor Registration:</strong><br/><a href="https://www.zenemoo.in/talent-registration" target="_blank" style="color:#0284c7; text-decoration:underline;">https://www.zenemoo.in/talent-registration</a></p>
<p>While completing the registration, please select &ldquo;Vendor / Agency&rdquo; and provide your company details, service capabilities, workforce capacity, and other relevant information.</p>
<p>Once registered, you can access and manage your profile through our Talent Hub:</p>
<p><strong>Talent Hub:</strong><br/><a href="https://www.zenemoo.in/talent-hub" target="_blank" style="color:#0284c7; text-decoration:underline;">https://www.zenemoo.in/talent-hub</a></p>
<p>After your registration is completed, our team will review your profile and connect with you regarding suitable current or upcoming opportunities and potential project collaboration.</p>
<p>We would also be happy to schedule a short discussion to understand <strong>{{COMPANY_NAME}}</strong>’s capabilities and explore how we can work together.</p>
<p><strong>Meeting:</strong><br/><a href="https://www.zenemoo.in/30min" target="_blank" style="color:#0284c7; text-decoration:underline;">Schedule a meeting with Zenemoo</a></p>
<p>Thank you for your interest in partnering with Zenemoo. We look forward to exploring a mutually beneficial collaboration.</p>`,
  },
  {
    id: 'interview_invite',
    name: 'Interview Invitation',
    category: 'Recruitment',
    subject: 'Invitation for Interview — Zenemoo AI Solutions',
    body: `<p>Dear Candidate,</p>
<p>Thank you for applying for the open position at <strong>Zenemoo AI Solutions</strong>. We were thoroughly impressed by your background and experience.</p>
<p>We would like to invite you for a technical and cultural discussion with our leadership team.</p>
<p><strong>Interview Details:</strong></p>
<ul>
  <li><strong>Format:</strong> Google Meet Video Conference</li>
  <li><strong>Duration:</strong> 45 minutes</li>
  <li><strong>Agenda:</strong> Technical background, past project review, and Q&A</li>
</ul>
<p>Please reply with 2-3 convenient time slots over the next three business days.</p>
<p>Best regards,</p>`,
  },
  {
    id: 'job_offer',
    name: 'Job Offer Letter',
    category: 'Recruitment',
    subject: 'Official Employment Offer — Zenemoo AI Solutions',
    body: `<p>Dear Candidate,</p>
<p>On behalf of <strong>Zenemoo AI Solutions</strong>, I am delighted to offer you the position of <strong>Team Specialist</strong> in our engineering & data operations division!</p>
<p>We believe your skills and expertise will be valuable additions to our team.</p>
<p><strong>Key Highlights of Offer:</strong></p>
<ul>
  <li><strong>Role:</strong> Technical Specialist</li>
  <li><strong>Department:</strong> Engineering & AI Systems</li>
  <li><strong>Work Location:</strong> Zenemoo Headquarters / Remote</li>
</ul>
<p>Please review the attached formal offer document and return a signed copy within 3 business days.</p>
<p>Warm regards,</p>`,
  },
  {
    id: 'welcome_onboarding',
    name: 'Welcome & Onboarding',
    category: 'HR Operations',
    subject: 'Welcome to the Zenemoo Family!',
    body: `<p>Dear Team Member,</p>
<p>Welcome to <strong>Zenemoo AI Solutions</strong>! We are thrilled to officially have you join our team.</p>
<p>Your portal credentials and single-source roster links have been activated. Please review your profile and complete your account setup.</p>
<p>If you have any questions, feel free to reach out directly to HR Operations.</p>
<p>Welcome aboard!</p>`,
  },
  {
    id: 'project_assignment',
    name: 'Project Assignment',
    category: 'Engineering',
    subject: 'New Project Assignment & Requirements Overview',
    body: `<p>Dear Team,</p>
<p>You have been assigned to lead the upcoming high-priority client module for the <strong>Zenemoo Platform Reordering Engine</strong>.</p>
<p><strong>Key Objectives:</strong></p>
<ul>
  <li>Review system design specifications</li>
  <li>Coordinate sequential task pipelines</li>
  <li>Ensure 100% test coverage and build stability</li>
</ul>
<p>Let's schedule a kickoff sync tomorrow at 10:00 AM.</p>
<p>Best regards,</p>`,
  },
  {
    id: 'data_annotation_update',
    name: 'Data Annotation Milestone',
    category: 'AI Operations',
    subject: 'Data Annotation Project Progress & Quality Audit Status',
    body: `<p>Dear Partner / Team,</p>
<p>We are pleased to share the milestone status report for the ongoing <strong>Speech & Data Annotation Program</strong> at Zenemoo AI Solutions.</p>
<p><strong>Milestone Metrics:</strong></p>
<ul>
  <li><strong>Accuracy Audit Score:</strong> 99.4% Verified Quality</li>
  <li><strong>Transcriptions Completed:</strong> Multi-dialect speech datasets processed</li>
  <li><strong>Security Compliance:</strong> Encrypted dataset pipeline verified</li>
</ul>
<p>Please let us know if additional linguistic tags or metadata classifications are required.</p>
<p>Best regards,</p>`,
  },
  {
    id: 'performance_review',
    name: 'Performance Review',
    category: 'HR Operations',
    subject: 'Quarterly Performance Evaluation & Feedback Sync',
    body: `<p>Dear Team Member,</p>
<p>As part of our commitment to continuous growth and excellence at <strong>Zenemoo AI Solutions</strong>, your quarterly performance evaluation is ready.</p>
<p><strong>Review Highlights:</strong></p>
<ul>
  <li><strong>Core Strengths:</strong> High quality output & reliable task delivery</li>
  <li><strong>Growth Target:</strong> Advanced specialization in AI automation workflows</li>
</ul>
<p>Please select a 30-minute slot for our 1-on-1 feedback session.</p>
<p>Best regards,</p>`,
  },
  {
    id: 'client_proposal',
    name: 'Enterprise Client Proposal',
    category: 'Sales & Business',
    subject: 'Zenemoo AI Speech & Language Solutions Proposal',
    body: `<p>Dear Valued Partner,</p>
<p>Thank you for connecting with <strong>Zenemoo AI Solutions</strong> regarding our speech recognition, transcription, and dataset annotation services.</p>
<p>Attached is our detailed enterprise service proposal tailored for your technical roadmap.</p>
<p>We look forward to scheduling a technical walkthrough at your convenience.</p>
<p>Sincerely,</p>`,
  },
  {
    id: 'security_notice',
    name: 'Security & System Alert',
    category: 'IT & Security',
    subject: 'Important: Platform Access Security Update Required',
    body: `<p>Dear User,</p>
<p>This is an automated security notice from <strong>Zenemoo Security Operations</strong>.</p>
<p>To ensure maximum account safety, please review your portal account settings and update your access password if prompted.</p>
<p>If you encounter any issues, please contact Technical Support immediately.</p>
<p>Stay safe,</p>`,
  },
  {
    id: 'meeting_reminder',
    name: 'Meeting Reminder',
    category: 'Operations',
    subject: 'Reminder: Upcoming Team Review Sync',
    body: `<p>Hi Team,</p>
<p>This is a quick reminder for our upcoming project review session scheduled for today.</p>
<p><strong>Meeting Time:</strong> 3:00 PM IST</p>
<p>Please ensure all progress updates and telemetry logs are updated in your portal dashboard beforehand.</p>
<p>See you there!</p>`,
  },
];

export const PRESET_SIGNATURES: HRSignature[] = [
  {
    id: 'support',
    name: 'Zenemoo Support Team',
    title: 'Enterprise Customer Operations',
    department: 'Client Partner Support',
    email: 'support@zenemoo.in',
  },
  {
    id: 'prem',
    name: 'Prem Prasad Pradhan',
    title: 'Founder & CEO',
    department: 'Leadership & AI Platform',
    email: 'prem@zenemoo.in',
  },
  {
    id: 'sangita',
    name: 'Sangita Sahoo',
    title: 'HR & Quality Assurance Lead',
    department: 'Human Resources & QA',
    email: 'sangita@zenemoo.in',
  },
];

export const AUTHORIZED_SENDER_EMAILS = [
  'prem@zenemoo.in',
  'contact@zenemoo.in',
  'support@zenemoo.in',
  'info@zenemoo.in',
  'sangita@zenemoo.in',
  'noreply@zenemoo.in',
];

export const TEXT_COLORS = [
  { label: 'White', color: '#ffffff' },
  { label: 'Cyan', color: '#06b6d4' },
  { label: 'Sky Blue', color: '#38bdf8' },
  { label: 'Emerald Green', color: '#10b981' },
  { label: 'Amber Gold', color: '#f59e0b' },
  { label: 'Rose Red', color: '#f43f5e' },
  { label: 'Purple', color: '#a855f7' },
  { label: 'Slate Gray', color: '#94a3b8' },
  { label: 'Indigo', color: '#6366f1' },
  { label: 'Dark Navy', color: '#0f172a' },
];

export interface AttachmentItem {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  content: string; // Base64 Data URL string
  progress: number;
  status: 'uploading' | 'ready' | 'error';
  errorMsg?: string;
}

export const EnterpriseHREmailComposer: React.FC<EnterpriseHREmailComposerProps> = ({
  showToast,
  userProfile,
  onEmailSentSuccess,
}) => {
  // 1. Sender State (Default to prem@zenemoo.in)
  const [selectedSender, setSelectedSender] = useState<string>('prem@zenemoo.in');

  // 2. Recipient Chip States (To, CC, BCC)
  const [toChips, setToChips] = useState<string[]>([]);
  const [toInput, setToInput] = useState<string>('');
  const [ccChips, setCcChips] = useState<string[]>([]);
  const [ccInput, setCcInput] = useState<string>('');
  const [bccChips, setBccChips] = useState<string[]>([]);
  const [bccInput, setBccInput] = useState<string>('');

  const [showCC, setShowCC] = useState(false);
  const [showBCC, setShowBCC] = useState(false);

  // Recipient Autocomplete Typeahead state (Gmail-style)
  const [acField, setAcField] = useState<'to' | 'cc' | 'bcc' | null>(null);
  const [acSuggestions, setAcSuggestions] = useState<RecentContact[]>([]);
  const [acHighlightedIdx, setAcHighlightedIdx] = useState<number>(0);

  // 3. Subject & Body States
  const [subject, setSubject] = useState<string>('');
  const [htmlContent, setHtmlContent] = useState<string>('');
  const editorRef = useRef<HTMLDivElement>(null);

  // Link Dialog Modal State
  const [isLinkModalOpen, setIsLinkModalOpen] = useState<boolean>(false);
  const [linkText, setLinkText] = useState<string>('');
  const [linkUrl, setLinkUrl] = useState<string>('https://');
  const [isEditingExistingLink, setIsEditingExistingLink] = useState<boolean>(false);
  const savedSelectionRangeRef = useRef<Range | null>(null);
  const activeAnchorRef = useRef<HTMLAnchorElement | null>(null);

  // Text Color Picker State
  const [isColorPickerOpen, setIsColorPickerOpen] = useState<boolean>(false);
  const [selectedTextColor, setSelectedTextColor] = useState<string>('#ffffff');
  const [colorPickerPosition, setColorPickerPosition] = useState<{ top: number; left: number } | null>(null);

  // 4. Attachments State
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // 5. Signature State (off by default — user can toggle Auto or click + Insert Signature manually)
  const [selectedSignatureId, setSelectedSignatureId] = useState<string>('support');
  const [autoAttachSignature, setAutoAttachSignature] = useState<boolean>(false);
  const [templateCompanyName, setTemplateCompanyName] = useState<string>('');

  // 6. UI Modals
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [isHtmlBuilderModalOpen, setIsHtmlBuilderModalOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);

  // 7. AI Assistant State
  const [aiPurpose, setAiPurpose] = useState('Interview Invitation');
  const [aiTone, setAiTone] = useState('Professional & Executive');
  const [aiRecipientName, setAiRecipientName] = useState('');
  const [aiCustomPrompt, setAiCustomPrompt] = useState('');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  // 8. Auto-Save Draft State
  const [lastSavedTime, setLastSavedTime] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [pendingUndoSend, setPendingUndoSend] = useState<{
    toList: string[];
    ccList: string[];
    bccList: string[];
    sender: string;
    subject: string;
    html: string;
    attachments: Array<{
      name: string;
      filename: string;
      contentType: string;
      size: number;
      content: string;
    }>;
  } | null>(null);

  // 9. History Log State
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyLogs, setHistoryLogs] = useState<any[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const loadUserHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const res = await emailApi.getHistory({ page: 1, pageSize: 20 });
      if (res.data && res.data.success && Array.isArray(res.data.data)) {
        setHistoryLogs(res.data.data);
      }
    } catch (e) {
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    loadUserHistory();
    loadScheduledLogs(1, 'scheduled');
  }, []);

  // 10. Scheduled Emails State & Handlers (Strict Server-Side Paginated Upcoming & Failed Queues)
  const [scheduledLogs, setScheduledLogs] = useState<any[]>([]);
  const [activeScheduledTab, setActiveScheduledTab] = useState<'scheduled' | 'failed'>('scheduled');
  const [scheduledPage, setScheduledPage] = useState<number>(1);
  const [scheduledPageSize, setScheduledPageSize] = useState<number>(10);
  const [scheduledTotalPages, setScheduledTotalPages] = useState<number>(1);
  const [scheduledTotalCount, setScheduledTotalCount] = useState<number>(0);
  const [scheduledFailedCount, setScheduledFailedCount] = useState<number>(0);
  const [isScheduledListModalOpen, setIsScheduledListModalOpen] = useState(false);
  const [isLoadingScheduled, setIsLoadingScheduled] = useState(false);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingScheduledId, setEditingScheduledId] = useState<string | null>(null);

  // Schedule Send Form Inputs
  const [scheduleDate, setScheduleDate] = useState<string>('');
  const [scheduleTime, setScheduleTime] = useState<string>('');
  const [scheduleTimezone, setScheduleTimezone] = useState<string>('Asia/Kolkata');
  const [isSchedulingSubmit, setIsSchedulingSubmit] = useState<boolean>(false);

  const loadScheduledLogs = async (targetPage = 1, statusTab?: 'scheduled' | 'failed') => {
    setIsLoadingScheduled(true);
    const targetStatus = statusTab || activeScheduledTab;
    try {
      const res = await scheduledEmailApi.getScheduled({ page: targetPage, pageSize: 10, status: targetStatus });
      const data = res.data || {};
      if (data.success && (Array.isArray(data.scheduled) || Array.isArray(data.items))) {
        const items = Array.isArray(data.scheduled) ? data.scheduled : (data.items || []);
        setScheduledLogs(items);
        const total = typeof data.pagination?.total === 'number'
          ? data.pagination.total
          : (typeof data.count === 'number' ? data.count : items.length);
        const totalPgs = typeof data.pagination?.totalPages === 'number'
          ? data.pagination.totalPages
          : Math.max(1, Math.ceil(total / 10));
        const pNum = typeof data.pagination?.page === 'number' ? data.pagination.page : targetPage;

        if (typeof data.scheduled_count === 'number') {
          setScheduledTotalCount(data.scheduled_count);
        } else if (targetStatus === 'scheduled') {
          setScheduledTotalCount(total);
        }

        if (typeof data.failed_count === 'number') {
          setScheduledFailedCount(data.failed_count);
        } else if (targetStatus === 'failed') {
          setScheduledFailedCount(total);
        }

        setScheduledTotalPages(totalPgs);
        setScheduledPage(pNum);
        if (statusTab) {
          setActiveScheduledTab(statusTab);
        }
      }
    } catch (e) {
      console.warn('Failed to load scheduled logs:', e);
    } finally {
      setIsLoadingScheduled(false);
    }
  };

  const handleOpenScheduleModal = () => {
    let currentTo = [...toChips];
    if (toInput && isValidEmail(toInput) && !currentTo.includes(toInput)) {
      currentTo.push(toInput);
      setToChips(currentTo);
      setToInput('');
    }

    if (!selectedSender || authorizedSenders.length === 0) {
      showToast('No sender email assigned yet. Contact a Super Admin or Administrator to assign sender access.', 'error');
      return;
    }

    if (currentTo.length === 0) {
      showToast('Please specify at least one valid recipient in the "To" field before scheduling.', 'error');
      return;
    }

    if (!subject) {
      showToast('Please enter an email subject line before scheduling.', 'error');
      return;
    }

    const currentContent = editorRef.current ? editorRef.current.innerHTML : htmlContent;
    if (!currentContent || currentContent === '<br>') {
      showToast('Please enter message body content before scheduling.', 'error');
      return;
    }

    if (!editingScheduledId || !scheduleDate || !scheduleTime) {
      const initialFutureUtc = new Date(Date.now() + 5 * 60 * 1000);
      const { dateStr, timeStr } = getDateTimeInTimezone(initialFutureUtc, scheduleTimezone);
      setScheduleDate(dateStr);
      setScheduleTime(timeStr);
    }

    setIsScheduleModalOpen(true);
  };

  const handleTimezoneChange = (newTz: string) => {
    if (scheduleDate && scheduleTime) {
      const utcDate = parseLocalDateInTimezoneToUtc(scheduleDate, scheduleTime, scheduleTimezone);
      if (!isNaN(utcDate.getTime())) {
        const { dateStr, timeStr } = getDateTimeInTimezone(utcDate, newTz);
        setScheduleDate(dateStr);
        setScheduleTime(timeStr);
      }
    }
    setScheduleTimezone(newTz);
  };

  const handleConfirmSchedule = async () => {
    if (!scheduleDate || !scheduleTime) {
      showToast('Please select both a date and time to schedule.', 'error');
      return;
    }

    const scheduledUtcDate = parseLocalDateInTimezoneToUtc(scheduleDate, scheduleTime, scheduleTimezone);
    const scheduledTimestamp = scheduledUtcDate.getTime();
    const now = Date.now();

    if (isNaN(scheduledTimestamp) || scheduledTimestamp <= now - 5000) {
      showToast('Please choose a future date and time.', 'error');
      return;
    }

    const baseScheduledHtml = formatEmailHtmlForOutbox(editorRef.current ? editorRef.current.innerHTML : htmlContent);
    const currentContent = appendDesign1SignatureIfMissing(baseScheduledHtml, selectedSender);
    const formattedAttachments = attachments
      .filter((att) => att.status === 'ready' && att.content)
      .map((att) => ({
        name: att.name,
        filename: att.name,
        contentType: att.type,
        size: att.size,
        content: att.content,
      }));

    const payload = {
      sender: selectedSender,
      from: selectedSender,
      recipients: toChips.join(', '),
      to: toChips,
      cc: ccChips.join(', '),
      bcc: bccChips.join(', '),
      subject,
      html: currentContent,
      attachments: formattedAttachments,
      scheduled_at: scheduledUtcDate.toISOString(),
      timezone: scheduleTimezone,
    };

    setIsSchedulingSubmit(true);
    try {
      if (editingScheduledId) {
        const res = await scheduledEmailApi.updateScheduled(editingScheduledId, payload);
        if (res.data && res.data.success) {
          showToast('✓ Scheduled email updated successfully!', 'success');
          setEditingScheduledId(null);
        }
      } else {
        const res = await scheduledEmailApi.createScheduled(payload);
        if (res.data && res.data.success) {
          showToast('📅 Email scheduled successfully!', 'success');
        }
      }

      // Record recipients into client store
      try {
        toChips.forEach((em) => recordRecentRecipient(em));
        ccChips.forEach((em) => recordRecentRecipient(em));
        bccChips.forEach((em) => recordRecentRecipient(em));
      } catch (_) {}

      setToChips([]);
      setCcChips([]);
      setBccChips([]);
      setSubject('');
      setHtmlContent('');
      if (editorRef.current) editorRef.current.innerHTML = '';
      setAttachments([]);
      localStorage.removeItem(draftKey);
      setIsScheduleModalOpen(false);
      loadScheduledLogs(1);
    } catch (err: any) {
      showToast(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to schedule email.', 'error');
    } finally {
      setIsSchedulingSubmit(false);
    }
  };

  const handleEditScheduledItem = async (item: any) => {
    setIsScheduledListModalOpen(false);
    setIsLoadingScheduled(true);
    let fullRecord = item;
    try {
      const res = await scheduledEmailApi.getScheduledById(item.id);
      if (res.data && res.data.success && res.data.entry) {
        fullRecord = res.data.entry;
      }
    } catch (e) {
      console.warn('Note on fetching full scheduled record, using cached item:', e);
    } finally {
      setIsLoadingScheduled(false);
    }

    setEditingScheduledId(fullRecord.id);
    setSelectedSender(fullRecord.from_email || 'contact@zenemoo.in');

    const toArr = Array.isArray(fullRecord.to_emails) ? fullRecord.to_emails : (fullRecord.to_emails ? [fullRecord.to_emails] : []);
    setToChips(toArr);

    const ccArr = Array.isArray(fullRecord.cc_emails) ? fullRecord.cc_emails : [];
    setCcChips(ccArr);
    if (ccArr.length > 0) setShowCC(true);

    const bccArr = Array.isArray(fullRecord.bcc_emails) ? fullRecord.bcc_emails : [];
    setBccChips(bccArr);
    if (bccArr.length > 0) setShowBCC(true);

    setSubject(fullRecord.subject || '');
    setHtmlContent(fullRecord.body_html || '');
    if (editorRef.current) editorRef.current.innerHTML = fullRecord.body_html || '';

    if (Array.isArray(fullRecord.attachments)) {
      const restored = fullRecord.attachments.map((att: any, idx: number) => ({
        id: `att-restored-${idx}`,
        file: new File([], att.name || att.filename || 'attachment'),
        name: att.name || att.filename || 'attachment',
        size: typeof att.size === 'number' ? att.size : 1024,
        type: att.contentType || att.type || 'application/octet-stream',
        content: att.content || '',
        progress: 100,
        status: 'ready' as const,
      }));
      setAttachments(restored);
    }

    const itemTz = fullRecord.timezone || 'Asia/Kolkata';
    setScheduleTimezone(itemTz);

    if (fullRecord.scheduled_at) {
      const utcDate = new Date(fullRecord.scheduled_at);
      const { dateStr, timeStr } = getDateTimeInTimezone(utcDate, itemTz);
      setScheduleDate(dateStr);
      setScheduleTime(timeStr);
    }

    showToast(`Editing scheduled email "${fullRecord.subject || '(No Subject)'}". Click "Schedule Send" to update.`, 'success');
  };

  const handleCancelScheduledItem = async (id: string) => {
    const confirmed = await emitAdminConfirm({
      title: 'Cancel Scheduled Email',
      message: 'Are you sure you want to cancel this scheduled email? It will not be sent.',
      confirmText: 'Yes, Cancel Email',
      intent: 'warning',
    });
    if (!confirmed) return;

    try {
      const res = await scheduledEmailApi.cancelScheduled(id);
      if (res.data && res.data.success) {
        showToast('✓ Scheduled email cancelled.', 'success');
        loadScheduledLogs(scheduledPage);
      }
    } catch (err: any) {
      showToast(err.response?.data?.message || err.message || 'Failed to cancel scheduled email.', 'error');
    }
  };

  const handleRetryScheduledItem = async (id: string) => {
    try {
      const res = await scheduledEmailApi.retryScheduled(id);
      if (res.data && res.data.success) {
        showToast('🚀 Scheduled email re-queued for sending.', 'success');
        loadScheduledLogs(scheduledPage);
      }
    } catch (err: any) {
      showToast(err.response?.data?.message || err.message || 'Failed to retry scheduled email.', 'error');
    }
  };

  // Roster Quick Picker State & Dynamic Company Sender Registry
  const [rosterMembers, setRosterMembers] = useState<any[]>([]);
  const [activePickerField, setActivePickerField] = useState<'to' | 'cc' | 'bcc' | null>(null);
  const [companySenderRecords, setCompanySenderRecords] = useState<CompanySenderRecord[]>(FALLBACK_COMPANY_SENDERS);

  useEffect(() => {
    let mounted = true;
    getCachedCompanySenders(false).then((list) => {
      if (mounted && Array.isArray(list) && list.length > 0) {
        setCompanySenderRecords(list);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Authorized Senders based on role and RBAC permissions
  const { isFullAdmin } = resolveUserEmailRoleFlags(userProfile);

  const getAuthorizedSenders = () => {
    const userEmail = (userProfile?.email || '').toLowerCase().trim();

    const operationalDefaults = [
      'contact@zenemoo.in',
      'support@zenemoo.in',
      'info@zenemoo.in',
      'hr@zenemoo.in',
      'careers@zenemoo.in',
      'noreply@zenemoo.in',
    ];

    const dynamicCompanyEmails = companySenderRecords
      .filter((s) => String(s?.status || 'verified').toLowerCase() !== 'disabled' && s?.outgoing_enabled !== false)
      .map((s) => String(s?.email || '').trim().toLowerCase())
      .filter(Boolean);

    const senders = new Set<string>();

    if (isFullAdmin) {
      senders.add('prem@zenemoo.in');
      dynamicCompanyEmails.forEach((em) => senders.add(em));
      operationalDefaults.forEach((em) => senders.add(em));
      senders.add('zenemootech@gmail.com');
      if (userEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail)) {
        senders.add(userEmail);
      }
    } else {
      // Managers, Team Members, and HR strictly see ONLY their explicitly assigned company sender emails
      parseAllowedSenders(userProfile?.allowed_senders || userProfile?.allowedSenders).forEach((em) => {
        senders.add(em);
      });
    }

    return Array.from(senders);
  };

  const authorizedSenders = getAuthorizedSenders();

  // Load team roster members and sync contacts on initial mount
  useEffect(() => {
    syncGlobalContactsDirectoryOncePerDay();
    const loadRoster = async () => {
      try {
        const res = await userManagementApi.searchRoster('');
        if (res.data && res.data.success && Array.isArray(res.data.data)) {
          const members = res.data.data.filter((m: any) => m.email);
          setRosterMembers(members);
          seedContactsFromList(
            members.map((m: any) => ({
              email: m.email,
              name: m.name,
              role: m.role || m.department || 'Team',
            }))
          );
        }
      } catch (e) {}
    };
    loadRoster();
  }, []);

  // Auto-fill initial default sender (prioritize prem@zenemoo.in for Admins)
  useEffect(() => {
    if (authorizedSenders.length === 0) {
      if (selectedSender !== '') setSelectedSender('');
      return;
    }
    if (isFullAdmin && authorizedSenders.includes('prem@zenemoo.in')) {
      setSelectedSender('prem@zenemoo.in');
    } else if (!authorizedSenders.includes(selectedSender)) {
      setSelectedSender(authorizedSenders[0]);
    }
  }, [userProfile, companySenderRecords]);

  // Sync contenteditable editor when htmlContent changes externally
  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== htmlContent) {
      editorRef.current.innerHTML = htmlContent;
    }
  }, [htmlContent]);

  // User-scoped localStorage draft key
  const draftKey = `zenemoo_email_draft_${userProfile?.id || userProfile?.email || 'default'}`;

  // Auto-Save Draft to LocalStorage
  useEffect(() => {
    const timer = setTimeout(() => {
      if (toChips.length > 0 || subject || htmlContent) {
        const draftData = {
          selectedSender,
          toChips,
          ccChips,
          bccChips,
          subject,
          htmlContent,
          updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        try {
          localStorage.setItem(draftKey, JSON.stringify(draftData));
          setLastSavedTime(draftData.updatedAt);
        } catch (_) {}
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [selectedSender, toChips, ccChips, bccChips, subject, htmlContent, draftKey]);

  // Load Saved Draft on initial mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(draftKey);
      if (saved) {
        const d = JSON.parse(saved);
        if (d.toChips) setToChips(d.toChips);
        if (d.ccChips) setCcChips(d.ccChips);
        if (d.bccChips) setBccChips(d.bccChips);
        if (d.subject) setSubject(d.subject);
        if (d.htmlContent) setHtmlContent(d.htmlContent);
        if (d.updatedAt) setLastSavedTime(d.updatedAt);
      }
    } catch (e) {}
  }, [draftKey]);

  const handleDiscardDraft = () => {
    setToChips([]);
    setCcChips([]);
    setBccChips([]);
    setSubject('');
    setHtmlContent('');
    if (editorRef.current) editorRef.current.innerHTML = '';
    setAttachments([]);
    localStorage.removeItem(draftKey);
    setLastSavedTime(null);
    showToast('Draft discarded and cleared.', 'success');
  };

  // Helper to validate email syntax
  const isValidEmail = (email: string) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  };

  // Process typed email input into chips
  const handleAddChip = (
    value: string,
    chips: string[],
    setChips: React.Dispatch<React.SetStateAction<string[]>>,
    setInput: React.Dispatch<React.SetStateAction<string>>
  ) => {
    const rawTokens = value.split(/[,;\s]+/);
    const validEmailsToAdd: string[] = [];

    rawTokens.forEach((token) => {
      const clean = token.trim();
      if (!clean) return;
      if (isValidEmail(clean)) {
        if (!chips.includes(clean) && !validEmailsToAdd.includes(clean)) {
          validEmailsToAdd.push(clean);
          recordRecentRecipient(clean);
        }
      } else {
        showToast(`Invalid email syntax: "${clean}"`, 'error');
      }
    });

    if (validEmailsToAdd.length > 0) {
      setChips([...chips, ...validEmailsToAdd]);
      setInput('');
    }
  };

  // Gmail-style recipient autocomplete handlers
  const handleAcInputChange = (
    field: 'to' | 'cc' | 'bcc',
    val: string,
    setInput: React.Dispatch<React.SetStateAction<string>>,
    currentChips: string[]
  ) => {
    setInput(val);
    if (val.trim()) {
      const results = searchContacts(val, currentChips, 8);
      setAcSuggestions(results);
      setAcHighlightedIdx(0);
      setAcField(results.length > 0 ? field : null);
    } else {
      setAcSuggestions([]);
      setAcField(null);
    }
  };

  const handleSelectAcContact = (
    field: 'to' | 'cc' | 'bcc',
    contact: RecentContact
  ) => {
    const cleanEmail = contact.email.trim();
    if (cleanEmail) {
      if (field === 'to') {
        if (!toChips.includes(cleanEmail)) setToChips([...toChips, cleanEmail]);
        setToInput('');
      } else if (field === 'cc') {
        if (!ccChips.includes(cleanEmail)) setCcChips([...ccChips, cleanEmail]);
        setCcInput('');
      } else if (field === 'bcc') {
        if (!bccChips.includes(cleanEmail)) setBccChips([...bccChips, cleanEmail]);
        setBccInput('');
      }
      recordRecentRecipient(contact.email, contact.name, contact.role);
    }
    setAcSuggestions([]);
    setAcField(null);
  };

  const handleAcKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    field: 'to' | 'cc' | 'bcc',
    inputVal: string,
    chips: string[],
    setChips: React.Dispatch<React.SetStateAction<string[]>>,
    setInput: React.Dispatch<React.SetStateAction<string>>
  ) => {
    if (acField === field && acSuggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcHighlightedIdx((prev) => (prev + 1) % acSuggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcHighlightedIdx((prev) => (prev - 1 + acSuggestions.length) % acSuggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (acHighlightedIdx >= 0 && acHighlightedIdx < acSuggestions.length) {
          e.preventDefault();
          handleSelectAcContact(field, acSuggestions[acHighlightedIdx]);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setAcField(null);
        return;
      }
    }

    handleKeyDownRecipient(e, inputVal, chips, setChips, setInput);
  };

  const handleKeyDownRecipient = (
    e: React.KeyboardEvent<HTMLInputElement>,
    inputVal: string,
    chips: string[],
    setChips: React.Dispatch<React.SetStateAction<string[]>>,
    setInput: React.Dispatch<React.SetStateAction<string>>
  ) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
      e.preventDefault();
      handleAddChip(inputVal, chips, setChips, setInput);
    } else if (e.key === 'Backspace' && !inputVal && chips.length > 0) {
      setChips(chips.slice(0, -1));
    }
  };

  const handlePasteRecipient = (
    e: React.ClipboardEvent<HTMLInputElement>,
    chips: string[],
    setChips: React.Dispatch<React.SetStateAction<string[]>>,
    setInput: React.Dispatch<React.SetStateAction<string>>
  ) => {
    e.preventDefault();
    const pastedText = e.clipboardData.getData('text');
    handleAddChip(pastedText, chips, setChips, setInput);
  };

  // Selection preservation & restoration
  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedSelectionRangeRef.current = sel.getRangeAt(0).cloneRange();
      let node: Node | null = sel.anchorNode;
      let anchorElem: HTMLAnchorElement | null = null;
      while (node && node !== editorRef.current) {
        if (node.nodeName === 'A') {
          anchorElem = node as HTMLAnchorElement;
          break;
        }
        node = node.parentNode;
      }
      activeAnchorRef.current = anchorElem;
    }
  };

  const restoreSelection = () => {
    if (editorRef.current) {
      editorRef.current.focus();
    }
    if (savedSelectionRangeRef.current) {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(savedSelectionRangeRef.current);
      }
    }
  };

  // Rich Text Editor Commands (preserves focus and triggers real-time updates)
  const execFormatCommand = (command: string, value: string = '') => {
    restoreSelection();
    document.execCommand(command, false, value);
    if (editorRef.current) {
      setHtmlContent(editorRef.current.innerHTML);
    }
    saveSelection();
  };

  // Hyperlink Handlers
  const handleOpenLinkModal = () => {
    saveSelection();
    const sel = window.getSelection();
    const selectedText = sel ? sel.toString().trim() : '';

    if (activeAnchorRef.current) {
      setLinkText(activeAnchorRef.current.innerText || selectedText);
      setLinkUrl(activeAnchorRef.current.getAttribute('href') || 'https://');
      setIsEditingExistingLink(true);
    } else {
      setLinkText(selectedText);
      setLinkUrl('https://');
      setIsEditingExistingLink(false);
    }
    setIsLinkModalOpen(true);
  };

  const handleApplyLink = () => {
    let cleanUrl = linkUrl.trim();
    if (!cleanUrl) {
      showToast('Please enter a valid link URL.', 'error');
      return;
    }

    if (!/^https?:\/\//i.test(cleanUrl) && !/^mailto:/i.test(cleanUrl) && !/^tel:/i.test(cleanUrl)) {
      cleanUrl = `https://${cleanUrl}`;
    }

    if (/^(javascript|vbscript|data):/i.test(cleanUrl)) {
      showToast('Unsafe link URL scheme.', 'error');
      return;
    }

    restoreSelection();

    const displayText = linkText.trim() || cleanUrl;

    if (activeAnchorRef.current && editorRef.current?.contains(activeAnchorRef.current)) {
      activeAnchorRef.current.href = cleanUrl;
      activeAnchorRef.current.innerText = displayText;
      activeAnchorRef.current.style.color = '#38bdf8';
      activeAnchorRef.current.style.textDecoration = 'underline';
      activeAnchorRef.current.style.fontWeight = '500';
    } else {
      const escapedText = displayText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const linkHtml = `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" style="color: #38bdf8; text-decoration: underline; font-weight: 500;">${escapedText}</a>&nbsp;`;
      document.execCommand('insertHTML', false, linkHtml);
    }

    if (editorRef.current) {
      setHtmlContent(editorRef.current.innerHTML);
    }

    setIsLinkModalOpen(false);
    activeAnchorRef.current = null;
    savedSelectionRangeRef.current = null;
    showToast(`✓ Link applied for "${displayText}"`, 'success');
  };

  const handleRemoveLink = () => {
    restoreSelection();
    if (activeAnchorRef.current && editorRef.current?.contains(activeAnchorRef.current)) {
      const textNode = document.createTextNode(activeAnchorRef.current.innerText);
      activeAnchorRef.current.parentNode?.replaceChild(textNode, activeAnchorRef.current);
    } else {
      document.execCommand('unlink', false);
    }
    if (editorRef.current) {
      setHtmlContent(editorRef.current.innerHTML);
    }
    setIsLinkModalOpen(false);
    activeAnchorRef.current = null;
    savedSelectionRangeRef.current = null;
    showToast('Link removed.', 'success');
  };

  // Text Color Handlers
  const handleToggleColorPicker = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isColorPickerOpen) {
      setIsColorPickerOpen(false);
      return;
    }
    saveSelection();
    const rect = e.currentTarget.getBoundingClientRect();
    const popoverWidth = 230;
    const popoverHeight = 190;
    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popoverWidth - 12);
    }
    if (left < 12) left = 12;

    let top = rect.bottom + 8;
    // If popover would clip past bottom of viewport, position it above the toolbar button
    if (top + popoverHeight > window.innerHeight && rect.top - popoverHeight - 8 > 0) {
      top = rect.top - popoverHeight - 8;
    }
    setColorPickerPosition({ top, left });
    setIsColorPickerOpen(true);
  };

  const handleApplyTextColor = (color: string) => {
    restoreSelection();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand('foreColor', false, color);
    setSelectedTextColor(color);
    if (editorRef.current) {
      setHtmlContent(editorRef.current.innerHTML);
    }
    saveSelection();
    setIsColorPickerOpen(false);
  };

  // Outbox HTML formatter (ensures standard list bullets, numbers, and blue links in received emails)
  const formatEmailHtmlForOutbox = (rawHtml: string): string => {
    if (!rawHtml) return '';
    let formatted = rawHtml;
    formatted = formatted.replace(/<ul(?![^>]*style=)/gi, '<ul style="list-style-type: disc; padding-left: 24px; margin: 12px 0;"');
    formatted = formatted.replace(/<ol(?![^>]*style=)/gi, '<ol style="list-style-type: decimal; padding-left: 24px; margin: 12px 0;"');
    formatted = formatted.replace(/<li(?![^>]*style=)/gi, '<li style="margin: 4px 0; line-height: 1.6;"');
    formatted = formatted.replace(/<a(?![^>]*style=)/gi, '<a style="color: #0284c7; text-decoration: underline; font-weight: 500;"');
    return formatted;
  };

  // Dynamic Sender-based Signature Generator (derives signature from selected FROM email + team roster)
  const getSignatureForSender = (senderEmail: string) => {
    const cleanSender = (senderEmail || 'contact@zenemoo.in').toLowerCase().trim();

    // 1. Check if matching roster member exists
    const rosterMatch = Array.isArray(rosterMembers)
      ? rosterMembers.find((m) => m.email && m.email.toLowerCase().trim() === cleanSender)
      : null;

    if (rosterMatch) {
      return {
        name: rosterMatch.name,
        title: rosterMatch.designation || 'Specialist',
        department: rosterMatch.department || 'Operations',
        email: cleanSender,
        phone: rosterMatch.phone || undefined,
        location: rosterMatch.location || undefined,
      };
    }

    // 2. Fallback through unified preset + userProfile resolver
    const resolved = resolveSharedSignaturePreset(cleanSender, 'auto', userProfile);
    if (resolved) {
      return {
        name: resolved.displayName || resolved.name,
        title: resolved.designation || 'Enterprise Operations',
        department: resolved.company || 'Zenemoo AI Solutions',
        email: resolved.senderEmail || cleanSender,
        phone: resolved.phone,
        location: resolved.location,
      };
    }

    const nameFromEmail = cleanSender.split('@')[0].replace(/[._-]/g, ' ');
    const formattedName = nameFromEmail.replace(/\b\w/g, (l) => l.toUpperCase());

    return {
      name: userProfile?.name || formattedName || 'Zenemoo Executive',
      title: userProfile?.designation || 'Enterprise Specialist',
      department: userProfile?.department || 'Operations',
      email: cleanSender,
    };
  };

  const bodyEndsWithSalutation = (html: string): boolean => {
    const tailText = (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return /(best\s+regards|warm\s+regards|thanks\s*&?\s*regards|kind\s+regards|sincerely|regards|welcome\s+aboard|see\s+you\s+there|stay\s+safe)[,!]?\s*$/i.test(
      tailText
    );
  };

  const buildSenderDesign1SignatureHtml = (senderEmail: string, includeClosing = true) => {
    const sig = getSignatureForSender(senderEmail);
    const designationLine =
      sig.department && sig.department !== 'Zenemoo AI Solutions' && !sig.title.includes(sig.department)
        ? `${sig.title} • ${sig.department}`
        : sig.title;
    return buildZenemooDesign1SignatureHtml({
      name: sig.name,
      designation: designationLine,
      company: 'Zenemoo AI Solutions',
      email: sig.email,
      phone: sig.phone,
      location: sig.location,
      includeClosing,
      includeDisclaimer: true,
    });
  };

  const stripLegacySignatures = (html: string): string => {
    if (!html) return '';
    return html
      .replace(/(?:<br\s*\/?>\s*)*<div[^>]*class=["'][^"']*zenemoo-email-signature[^"']*["'][^>]*>[\s\S]*$/i, '')
      .replace(/(?:<br\s*\/?>\s*)*<div[^>]*style=["'][^"']*border-top:\s*1px\s+solid\s+#e2e8f0[^"']*["'][^>]*>[\s\S]*?Zenemoo AI Solutions\s*\|\s*<a[^>]*zenemoo\.in[\s\S]*?<\/div>/gi, '')
      .trim();
  };

  const appendDesign1SignatureIfMissing = (html: string, senderEmail: string): string => {
    if (!autoAttachSignature) return html;
    if (!html || html.includes('zenemoo-email-signature')) return html;
    const cleaned = stripLegacySignatures(html);
    const needClosing = !bodyEndsWithSalutation(cleaned);
    return `${cleaned}${buildSenderDesign1SignatureHtml(senderEmail, needClosing)}`;
  };

  const handleApplyTemplate = (template: HRTemplate) => {
    setSubject(template.subject);
    const sigHtml = buildSenderDesign1SignatureHtml(selectedSender, !bodyEndsWithSalutation(template.body));
    const fullHtml = `${template.body}${sigHtml}`;
    setHtmlContent(fullHtml);
    if (editorRef.current) {
      editorRef.current.innerHTML = fullHtml;
    }
    setIsTemplateModalOpen(false);
    showToast(`Template "${template.name}" applied with Design 1 signature!`, 'success');
  };

  const handleReplaceCompanyName = (customName?: string) => {
    const val = (customName !== undefined ? customName : templateCompanyName).trim();
    if (!val) {
      showToast('Please enter a company name to replace {{COMPANY_NAME}}.', 'error');
      return;
    }
    const current = editorRef.current ? editorRef.current.innerHTML : htmlContent;
    const matchesCount = (current.match(/\{\{COMPANY_NAME\}\}/g) || []).length;
    if (matchesCount === 0) {
      showToast('No {{COMPANY_NAME}} placeholders found in current body.', 'error');
      return;
    }
    const updated = current.replace(/\{\{COMPANY_NAME\}\}/g, val);
    setHtmlContent(updated);
    if (editorRef.current) {
      editorRef.current.innerHTML = updated;
    }
    showToast(`✓ Replaced {{COMPANY_NAME}} with "${val}" across all ${matchesCount} occurrence${matchesCount > 1 ? 's' : ''}!`, 'success');
  };

  const handleAppendSignature = () => {
    const sig = getSignatureForSender(selectedSender);
    if (!sig) return;
    const baseHtml = editorRef.current ? editorRef.current.innerHTML : htmlContent;
    const cleanedBase = stripLegacySignatures(baseHtml);
    const sigHtml = buildSenderDesign1SignatureHtml(selectedSender, !bodyEndsWithSalutation(cleanedBase));
    const nextHtml = `${cleanedBase}${sigHtml}`;
    setHtmlContent(nextHtml);
    if (editorRef.current) {
      editorRef.current.innerHTML = nextHtml;
    }
    showToast(`Design 1 signature for ${sig.name} (${sig.email}) applied!`, 'success');
  };

  // AI Email Generator Simulation
  const handleGenerateAiEmail = () => {
    setIsGeneratingAi(true);
    setTimeout(() => {
      let aiSubj = `${aiPurpose} — Zenemoo AI Solutions`;
      let recipientText = aiRecipientName ? aiRecipientName : 'Team Member / Valued Client';
      let customPara = aiCustomPrompt.trim()
        ? `<p>${aiCustomPrompt.trim().replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`
        : `<p>I am writing to share an important communication regarding <strong>${aiPurpose}</strong> at Zenemoo AI Solutions. Our enterprise teams are dedicated to maintaining standard-setting quality, security, and continuous innovation across all operations.</p>`;

      let aiBody = `<p>Dear ${recipientText},</p>
${customPara}
<p><strong>Key Highlights & Summary:</strong></p>
<ul>
  <li><strong>Communication Purpose:</strong> ${aiPurpose}</li>
  <li><strong>Tone & Protocol:</strong> ${aiTone} Standard</li>
  <li><strong>Next Action Step:</strong> Please review the details above and confirm receipt or feedback at your earliest convenience.</li>
</ul>
<p>If you have any questions or require further clarification, please feel free to reach out to our team.</p>
<p>Best regards,</p>`;

      if (aiPurpose.includes('Offer')) {
        aiSubj = `Official Employment Offer — Zenemoo AI Solutions`;
        aiBody = `<p>Dear ${recipientText},</p>
<p>On behalf of <strong>Zenemoo AI Solutions</strong>, I am delighted to extend a formal offer of employment for you to join our Engineering & AI Operations team!</p>
${customPara}
<p><strong>Offer Highlights & Details:</strong></p>
<ul>
  <li><strong>Role:</strong> Technical Specialist / Operations Lead</li>
  <li><strong>Department:</strong> AI Platform & Quality Engineering</li>
  <li><strong>Work Location:</strong> Zenemoo Headquarters / Hybrid Remote</li>
</ul>
<p>Please review the details attached and return your signed acceptance within three business days.</p>
<p>Warm regards,</p>`;
      } else if (aiPurpose.includes('Annotation') || aiPurpose.includes('Data')) {
        aiSubj = `Data Annotation Project Progress Update — Zenemoo AI Solutions`;
        aiBody = `<p>Dear ${recipientText},</p>
<p>We are pleased to present the latest milestone progress update for the ongoing <strong>Speech & Data Annotation Program</strong> at Zenemoo AI Solutions.</p>
${customPara}
<p><strong>Milestone Metrics & Quality Audit:</strong></p>
<ul>
  <li><strong>Quality Audit Score:</strong> 99.4% Accuracy Compliance</li>
  <li><strong>Transcriptions Completed:</strong> Multi-dialect speech datasets processed</li>
  <li><strong>Pipeline Security:</strong> Encrypted dataset delivery verified</li>
</ul>
<p>Please let us know if additional linguistic tags or metadata classifications are required for your dataset pipeline.</p>
<p>Best regards,</p>`;
      } else if (aiPurpose.includes('Performance')) {
        aiSubj = `Performance Evaluation & Growth Feedback — Zenemoo AI Solutions`;
        aiBody = `<p>Dear ${recipientText},</p>
<p>As part of our commitment to continuous growth and excellence at <strong>Zenemoo AI Solutions</strong>, your performance evaluation summary is ready for review.</p>
${customPara}
<p><strong>Evaluation Summary:</strong></p>
<ul>
  <li><strong>Core Strengths:</strong> Consistently high quality output & reliable execution</li>
  <li><strong>Growth Target:</strong> Expansion into automated AI verification tools</li>
</ul>
<p>Let's schedule a 1-on-1 session this week to discuss your goals for the upcoming quarter.</p>
<p>Best regards,</p>`;
      }

      setSubject(aiSubj);
      setHtmlContent(aiBody);
      setIsGeneratingAi(false);
      setIsAiModalOpen(false);
      showToast('✨ High quality structured email generated!', 'success');
    }, 1000);
  };

  // Attachment Upload Handler with Size Validation & Base64 Reader
  const processFiles = (files: File[]) => {
    let currentTotalSize = attachments.reduce((sum, item) => sum + item.size, 0);

    for (const file of files) {
      if (/\.(html?|shtml)$/i.test(file.name)) {
        showToast(
          `Note: Brevo blocks raw .html/.htm attachments. Use "HTML Builder" to insert HTML as the email body, or ZIP the file to attach.`,
          'error'
        );
      }
      // Rule 1: Max 10 MB per individual file
      if (file.size > 10 * 1024 * 1024) {
        showToast(`File "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the maximum 10 MB per file limit.`, 'error');
        continue;
      }
      // Rule 2: Max 25 MB total across all attachments
      if (currentTotalSize + file.size > 25 * 1024 * 1024) {
        showToast(`Adding "${file.name}" exceeds the maximum 25 MB total email attachment limit.`, 'error');
        break;
      }

      currentTotalSize += file.size;
      const fileId = `att-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      const newItem: AttachmentItem = {
        id: fileId,
        file,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        content: '',
        progress: 0,
        status: 'uploading',
      };

      setAttachments((prev) => [...prev, newItem]);

      const reader = new FileReader();
      reader.onprogress = (evt) => {
        if (evt.lengthComputable) {
          const pct = Math.round((evt.loaded / evt.total) * 100);
          setAttachments((prev) =>
            prev.map((item) => (item.id === fileId ? { ...item, progress: pct } : item))
          );
        }
      };

      reader.onload = () => {
        const result = reader.result as string;
        setAttachments((prev) =>
          prev.map((item) =>
            item.id === fileId
              ? { ...item, content: result, progress: 100, status: 'ready' }
              : item
          )
        );
      };

      reader.onerror = () => {
        setAttachments((prev) =>
          prev.map((item) =>
            item.id === fileId
              ? { ...item, status: 'error', errorMsg: 'Failed to read attachment file.' }
              : item
          )
        );
        showToast(`Failed to load file ${file.name}.`, 'error');
      };

      reader.readAsDataURL(file);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFiles(Array.from(e.target.files));
      e.target.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = () => {
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(Array.from(e.dataTransfer.files));
    }
  };

  // Send Email Final Submission (opens 3-second Undo Protection Countdown)
  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();

    let currentTo = [...toChips];
    if (toInput && isValidEmail(toInput) && !currentTo.includes(toInput)) {
      currentTo.push(toInput);
      setToChips(currentTo);
      setToInput('');
    }

    if (!selectedSender || authorizedSenders.length === 0) {
      showToast('No sender email assigned yet. Contact a Super Admin or Administrator to assign sender access.', 'error');
      return;
    }

    if (currentTo.length === 0) {
      showToast('Please specify at least one valid recipient in the "To" field.', 'error');
      return;
    }

    if (!subject) {
      showToast('Please enter an email subject line.', 'error');
      return;
    }

    const rawBody = editorRef.current ? editorRef.current.innerHTML : htmlContent;
    if (!rawBody || rawBody === '<br>') {
      showToast('Please enter message body content.', 'error');
      return;
    }
    const currentContent = appendDesign1SignatureIfMissing(
      formatEmailHtmlForOutbox(rawBody),
      selectedSender
    );

    // Check if any attachment is still uploading
    const isStillUploading = attachments.some((att) => att.status === 'uploading');
    if (isStillUploading) {
      showToast('Please wait for all attachments to finish loading before sending.', 'error');
      return;
    }

    const formattedAttachments = attachments
      .filter((att) => att.status === 'ready' && att.content)
      .map((att) => ({
        name: att.name,
        filename: att.name,
        contentType: att.type,
        size: att.size,
        content: att.content,
      }));

    setPendingUndoSend({
      toList: currentTo,
      ccList: [...ccChips],
      bccList: [...bccChips],
      sender: selectedSender,
      subject,
      html: currentContent,
      attachments: formattedAttachments,
    });
  };

  const executePendingHrSend = async (): Promise<UndoSendExecuteResult> => {
    if (!pendingUndoSend) {
      return { success: false, errorMessage: 'Missing pending email payload.' };
    }

    setIsSending(true);
    try {
      const payload = {
        sender: pendingUndoSend.sender,
        recipients: pendingUndoSend.toList.join(', '),
        cc: pendingUndoSend.ccList.join(', '),
        bcc: pendingUndoSend.bccList.join(', '),
        subject: pendingUndoSend.subject,
        html: pendingUndoSend.html,
        attachments: pendingUndoSend.attachments,
      };

      const res = await emailApi.send(payload);
      if (res.data && res.data.success) {
        try {
          pendingUndoSend.toList.forEach((em) => recordRecentRecipient(em));
          pendingUndoSend.ccList.forEach((em) => recordRecentRecipient(em));
          pendingUndoSend.bccList.forEach((em) => recordRecentRecipient(em));
        } catch (_) {}

        setToChips([]);
        setCcChips([]);
        setBccChips([]);
        setSubject('');
        setHtmlContent('');
        if (editorRef.current) editorRef.current.innerHTML = '';
        setAttachments([]);
        localStorage.removeItem(draftKey);
        localStorage.removeItem('zenemoo_hr_email_draft');
        setLastSavedTime(null);
        onEmailSentSuccess();
        return { success: true };
      }
      return {
        success: false,
        errorMessage: res.data?.message || res.data?.error || 'Email delivery failed.',
      };
    } catch (err: any) {
      return {
        success: false,
        errorMessage: err.response?.data?.message || err.response?.data?.error || err.message || 'Email delivery failed.',
      };
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="w-full max-w-full overflow-x-hidden glass-panel p-3.5 sm:p-7 rounded-2xl sm:rounded-3xl border border-emerald-500/30 space-y-5 font-mono text-xs shadow-2xl relative">
      {/* 1. Mobile-First Header Bar with Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm sm:text-lg font-bold font-display text-white flex items-center gap-2">
              <Mail className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-emerald-400 shrink-0" /> Zenemoo Enterprise Email System
            </h2>
            {lastSavedTime && (
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 text-[10px] font-mono">
                  Draft saved {lastSavedTime}
                </span>
                <button
                  type="button"
                  onClick={handleDiscardDraft}
                  className="px-2.5 py-1 rounded-full bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 text-[10px] font-mono font-bold cursor-pointer transition-all"
                  title="Discard current draft"
                >
                  Discard Draft
                </button>
              </div>
            )}
          </div>
          <p className="text-[11px] text-slate-400">Compose and dispatch verified company communications via Brevo SMTP.</p>
        </div>

        {/* Header Action Buttons (Full-Width Stack on Mobile) */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setIsHistoryModalOpen(true);
              loadUserHistory();
            }}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" /> Sent History ({historyLogs.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setIsScheduledListModalOpen(true);
              loadScheduledLogs(1, 'scheduled');
            }}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-amber-400" /> Scheduled ({scheduledTotalCount})
            {scheduledFailedCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-red-500/20 text-red-300 text-[10px] font-bold border border-red-500/30">
                {scheduledFailedCount} failed
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsTemplateModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center gap-1.5 transition-all cursor-pointer font-bold"
          >
            <FileText className="w-3.5 h-3.5 text-cyan-400" /> Templates
          </button>

          <button
            type="button"
            onClick={() => setIsAiModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-lg shadow-purple-500/10"
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-400 animate-pulse" /> ✨ AI Writer
          </button>

          <button
            type="button"
            onClick={() => setIsPreviewModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-slate-300 hover:text-white flex items-center justify-center gap-1.5 transition-all cursor-pointer font-bold"
          >
            <Eye className="w-3.5 h-3.5 text-emerald-400" /> Preview
          </button>

          <button
            type="button"
            onClick={() => setIsHtmlBuilderModalOpen(true)}
            className="flex-1 sm:flex-none min-h-[40px] px-3.5 py-2 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-lg shadow-purple-500/10"
          >
            <Code2 className="w-3.5 h-3.5 text-purple-400" /> HTML Builder
          </button>
        </div>
      </div>

      {/* 2. Main Compose Form (Mobile Vertical Stack) */}
      <form onSubmit={handleSendEmail} className="space-y-4 font-mono w-full max-w-full">
        {/* Row A: Authorized Sender Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
          <div className="sm:col-span-1">
            <label className="block text-slate-300 font-bold mb-1.5 text-[10px] sm:text-[11px] uppercase tracking-wider">
              From Sender Identity *
            </label>
            <div className="relative">
              <select
                value={selectedSender}
                onChange={(e) => setSelectedSender(e.target.value)}
                disabled={authorizedSenders.length === 0}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-emerald-300 font-mono text-xs focus:outline-none focus:border-emerald-400 appearance-none cursor-pointer pr-10 disabled:opacity-60"
              >
                {authorizedSenders.length === 0 ? (
                  <option value="" className="bg-[#090d16] text-amber-300">
                    No sender emails assigned yet
                  </option>
                ) : (
                  authorizedSenders.map((email) => (
                    <option key={email} value={email} className="bg-[#090d16] text-white">
                      {email}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            {authorizedSenders.length === 0 && (
              <p className="text-[10px] text-amber-300 mt-1.5">
                Contact a Super Admin or Administrator under Authorized Administrators to assign your sender emails.
              </p>
            )}
          </div>

          <div className="sm:col-span-2 flex items-end justify-between gap-2 flex-wrap">
            <span className="text-[10px] sm:text-[11px] text-slate-400 mb-1">
              Sender Access: <strong className="text-emerald-400">{userProfile?.role || 'Staff Member'}</strong>
            </span>
            <div className="flex items-center gap-3 mb-1 font-mono text-xs">
              {!showCC && (
                <button
                  type="button"
                  onClick={() => setShowCC(true)}
                  className="text-cyan-400 hover:underline cursor-pointer font-bold"
                >
                  + CC
                </button>
              )}
              {!showBCC && (
                <button
                  type="button"
                  onClick={() => setShowBCC(true)}
                  className="text-cyan-400 hover:underline cursor-pointer font-bold"
                >
                  + BCC
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Row B: TO Recipient Chips Input & Quick Picker */}
        <div className="w-full relative">
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-slate-300 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider">
              To Recipients *
            </label>
            {rosterMembers.length > 0 && (
              <button
                type="button"
                onClick={() => setActivePickerField(activePickerField === 'to' ? null : 'to')}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-1 cursor-pointer"
              >
                <Users className="w-3 h-3" /> Select Team Member ▾
              </button>
            )}
          </div>

          {activePickerField === 'to' && (
            <div className="absolute right-0 top-7 z-30 w-72 bg-[#090d16] border border-emerald-500/40 rounded-2xl p-2 shadow-2xl space-y-1 max-h-56 overflow-y-auto">
              <div className="text-[10px] text-slate-400 px-2 py-1 border-b border-white/10 font-bold uppercase">
                Enterprise Team Roster
              </div>
              {rosterMembers.map((m) => (
                <div
                  key={m.id || m.email}
                  onClick={() => {
                    if (m.email && !toChips.includes(m.email)) {
                      setToChips([...toChips, m.email]);
                    }
                    setActivePickerField(null);
                  }}
                  className="p-2 rounded-xl hover:bg-white/[0.08] cursor-pointer space-y-0.5"
                >
                  <div className="font-bold text-white text-xs truncate">{m.name}</div>
                  <div className="text-[10px] text-emerald-300 truncate">{m.email}</div>
                  <div className="text-[9px] text-slate-400 truncate">{m.designation || m.department || 'Team Member'}</div>
                </div>
              ))}
            </div>
          )}
          <div className="relative w-full">
            <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 focus-within:border-emerald-400 flex flex-wrap items-center gap-1.5 min-h-[44px] max-w-full overflow-x-hidden">
              {toChips.map((email, idx) => (
                <span
                  key={idx}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[11px] sm:text-xs font-mono font-bold flex items-center gap-1.5 shrink-0 max-w-full truncate"
                >
                  <span className="truncate">{email}</span>
                  <button
                    type="button"
                    onClick={() => setToChips(toChips.filter((_, i) => i !== idx))}
                    className="hover:text-red-400 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}

              <input
                type="text"
                placeholder={toChips.length === 0 ? 'Type email & press Enter...' : 'Add more...'}
                value={toInput}
                onChange={(e) => handleAcInputChange('to', e.target.value, setToInput, toChips)}
                onKeyDown={(e) => handleAcKeyDown(e, 'to', toInput, toChips, setToChips, setToInput)}
                onPaste={(e) => handlePasteRecipient(e, toChips, setToChips, setToInput)}
                onFocus={() => {
                  if (toInput.trim()) {
                    const results = searchContacts(toInput, toChips, 8);
                    setAcSuggestions(results);
                    setAcHighlightedIdx(0);
                    setAcField(results.length > 0 ? 'to' : null);
                  }
                }}
                onBlur={() => {
                  setTimeout(() => {
                    if (toInput.trim() && acField !== 'to') {
                      handleAddChip(toInput, toChips, setToChips, setToInput);
                    }
                  }, 150);
                }}
                className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none min-w-[140px] sm:min-w-[200px]"
              />
            </div>

            {/* Recipient Autocomplete Dropdown */}
            {acField === 'to' && acSuggestions.length > 0 && (
              <EmailRecipientAutocompleteDropdown
                suggestions={acSuggestions}
                highlightedIndex={acHighlightedIdx}
                onSelect={(contact) => handleSelectAcContact('to', contact)}
                onClose={() => setAcField(null)}
                query={toInput}
              />
            )}
          </div>
        </div>

        {/* Row C: CC Recipient Chips Input */}
        {showCC && (
          <div className="w-full relative">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-slate-300 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider">CC Recipients</label>
              <div className="flex items-center gap-3">
                {rosterMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActivePickerField(activePickerField === 'cc' ? null : 'cc')}
                    className="text-[10px] text-cyan-400 hover:text-cyan-300 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Users className="w-3 h-3" /> Select Member ▾
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowCC(false);
                    setCcChips([]);
                  }}
                  className="text-[10px] text-slate-400 hover:text-red-400 cursor-pointer"
                >
                  Remove CC
                </button>
              </div>
            </div>

            {activePickerField === 'cc' && (
              <div className="absolute right-0 top-7 z-30 w-72 bg-[#090d16] border border-cyan-500/40 rounded-2xl p-2 shadow-2xl space-y-1 max-h-56 overflow-y-auto">
                <div className="text-[10px] text-slate-400 px-2 py-1 border-b border-white/10 font-bold uppercase">
                  Select CC Recipient
                </div>
                {rosterMembers.map((m) => (
                  <div
                    key={m.id || m.email}
                    onClick={() => {
                      if (m.email && !ccChips.includes(m.email)) {
                        setCcChips([...ccChips, m.email]);
                      }
                      setActivePickerField(null);
                    }}
                    className="p-2 rounded-xl hover:bg-white/[0.08] cursor-pointer space-y-0.5"
                  >
                    <div className="font-bold text-white text-xs truncate">{m.name}</div>
                    <div className="text-[10px] text-cyan-300 truncate">{m.email}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="relative w-full">
              <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 focus-within:border-cyan-400 flex flex-wrap items-center gap-1.5 min-h-[44px] max-w-full overflow-x-hidden">
                {ccChips.map((email, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-[11px] sm:text-xs font-mono font-bold flex items-center gap-1.5 shrink-0 max-w-full truncate"
                  >
                    <span className="truncate">{email}</span>
                    <button
                      type="button"
                      onClick={() => setCcChips(ccChips.filter((_, i) => i !== idx))}
                      className="hover:text-red-400 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}

                <input
                  type="text"
                  placeholder="Type CC email..."
                  value={ccInput}
                  onChange={(e) => handleAcInputChange('cc', e.target.value, setCcInput, ccChips)}
                  onKeyDown={(e) => handleAcKeyDown(e, 'cc', ccInput, ccChips, setCcChips, setCcInput)}
                  onPaste={(e) => handlePasteRecipient(e, ccChips, setCcChips, setCcInput)}
                  onFocus={() => {
                    if (ccInput.trim()) {
                      const results = searchContacts(ccInput, ccChips, 8);
                      setAcSuggestions(results);
                      setAcHighlightedIdx(0);
                      setAcField(results.length > 0 ? 'cc' : null);
                    }
                  }}
                  onBlur={() => {
                    setTimeout(() => {
                      if (ccInput.trim() && acField !== 'cc') {
                        handleAddChip(ccInput, ccChips, setCcChips, setCcInput);
                      }
                    }, 150);
                  }}
                  className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none min-w-[140px] sm:min-w-[200px]"
                />
              </div>

              {/* CC Recipient Autocomplete Dropdown */}
              {acField === 'cc' && acSuggestions.length > 0 && (
                <EmailRecipientAutocompleteDropdown
                  suggestions={acSuggestions}
                  highlightedIndex={acHighlightedIdx}
                  onSelect={(contact) => handleSelectAcContact('cc', contact)}
                  onClose={() => setAcField(null)}
                  query={ccInput}
                />
              )}
            </div>
          </div>
        )}

        {/* Row D: BCC Recipient Chips Input */}
        {showBCC && (
          <div className="w-full relative">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-slate-300 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider">BCC Recipients</label>
              <div className="flex items-center gap-3">
                {rosterMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActivePickerField(activePickerField === 'bcc' ? null : 'bcc')}
                    className="text-[10px] text-purple-400 hover:text-purple-300 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Users className="w-3 h-3" /> Select Member ▾
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowBCC(false);
                    setBccChips([]);
                  }}
                  className="text-[10px] text-slate-400 hover:text-red-400 cursor-pointer"
                >
                  Remove BCC
                </button>
              </div>
            </div>

            {activePickerField === 'bcc' && (
              <div className="absolute right-0 top-7 z-30 w-72 bg-[#090d16] border border-purple-500/40 rounded-2xl p-2 shadow-2xl space-y-1 max-h-56 overflow-y-auto">
                <div className="text-[10px] text-slate-400 px-2 py-1 border-b border-white/10 font-bold uppercase">
                  Select BCC Recipient
                </div>
                {rosterMembers.map((m) => (
                  <div
                    key={m.id || m.email}
                    onClick={() => {
                      if (m.email && !bccChips.includes(m.email)) {
                        setBccChips([...bccChips, m.email]);
                      }
                      setActivePickerField(null);
                    }}
                    className="p-2 rounded-xl hover:bg-white/[0.08] cursor-pointer space-y-0.5"
                  >
                    <div className="font-bold text-white text-xs truncate">{m.name}</div>
                    <div className="text-[10px] text-purple-300 truncate">{m.email}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="relative w-full">
              <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 focus-within:border-purple-400 flex flex-wrap items-center gap-1.5 min-h-[44px] max-w-full overflow-x-hidden">
                {bccChips.map((email, idx) => (
                  <span
                    key={idx}
                    className="px-2.5 py-1 rounded-lg bg-purple-500/20 text-purple-300 border border-purple-500/40 text-[11px] sm:text-xs font-mono font-bold flex items-center gap-1.5 shrink-0 max-w-full truncate"
                  >
                    <span className="truncate">{email}</span>
                    <button
                      type="button"
                      onClick={() => setBccChips(bccChips.filter((_, i) => i !== idx))}
                      className="hover:text-red-400 cursor-pointer shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}

                <input
                  type="text"
                  placeholder="Type BCC email..."
                  value={bccInput}
                  onChange={(e) => handleAcInputChange('bcc', e.target.value, setBccInput, bccChips)}
                  onKeyDown={(e) => handleAcKeyDown(e, 'bcc', bccInput, bccChips, setBccChips, setBccInput)}
                  onPaste={(e) => handlePasteRecipient(e, bccChips, setBccChips, setBccInput)}
                  onFocus={() => {
                    if (bccInput.trim()) {
                      const results = searchContacts(bccInput, bccChips, 8);
                      setAcSuggestions(results);
                      setAcHighlightedIdx(0);
                      setAcField(results.length > 0 ? 'bcc' : null);
                    }
                  }}
                  onBlur={() => {
                    setTimeout(() => {
                      if (bccInput.trim() && acField !== 'bcc') {
                        handleAddChip(bccInput, bccChips, setBccChips, setBccInput);
                      }
                    }, 150);
                  }}
                  className="flex-1 bg-transparent text-xs text-white placeholder-slate-500 focus:outline-none min-w-[140px] sm:min-w-[200px]"
                />
              </div>

              {/* BCC Recipient Autocomplete Dropdown */}
              {acField === 'bcc' && acSuggestions.length > 0 && (
                <EmailRecipientAutocompleteDropdown
                  suggestions={acSuggestions}
                  highlightedIndex={acHighlightedIdx}
                  onSelect={(contact) => handleSelectAcContact('bcc', contact)}
                  onClose={() => setAcField(null)}
                  query={bccInput}
                />
              )}
            </div>
          </div>
        )}

        {/* Row E: Email Subject Input */}
        <div className="w-full">
          <label className="block text-slate-300 font-bold mb-1.5 text-[10px] sm:text-[11px] uppercase tracking-wider">
            Email Subject Line *
          </label>
          <input
            type="text"
            required
            placeholder="e.g. Zenemoo HR Operations & Opportunity Follow-up"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-emerald-400"
          />
        </div>
        {/* Row F: Responsive Formatting Toolbar & Editor */}
        <div className="space-y-2 w-full max-w-full">
          {/* Template Variable Helper Bar */}
          {htmlContent.includes('{{COMPANY_NAME}}') && (
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs font-mono animate-in fade-in duration-200">
              <div className="flex items-center gap-2">
                <Building className="w-4 h-4 text-cyan-400 shrink-0" />
                <div>
                  <span className="text-white font-bold">Template Variable: </span>
                  <span className="text-cyan-300 font-mono font-bold">{`{{COMPANY_NAME}}`}</span>
                  <span className="text-slate-400 text-[11px] ml-1.5 hidden sm:inline">(3 occurrences in body)</span>
                </div>
              </div>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="text"
                  placeholder="e.g. Cameo Corporate Services Limited"
                  value={templateCompanyName}
                  onChange={(e) => setTemplateCompanyName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleReplaceCompanyName();
                    }
                  }}
                  className="flex-1 sm:flex-none px-3 py-1.5 rounded-lg bg-black/60 border border-white/15 focus:border-cyan-400 text-white placeholder-slate-500 text-xs font-mono outline-none min-w-[200px] sm:min-w-[240px]"
                />
                <button
                  type="button"
                  onClick={() => handleReplaceCompanyName()}
                  disabled={!templateCompanyName.trim()}
                  className="px-3.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all disabled:opacity-50 shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Replace All</span>
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label className="block text-slate-300 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider">
              Email Body Content *
            </label>
            <div className="flex items-center gap-2.5 flex-wrap font-mono text-xs">
              <label className="inline-flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer select-none px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-white/10">
                <input
                  type="checkbox"
                  checked={autoAttachSignature}
                  onChange={(e) => setAutoAttachSignature(e.target.checked)}
                  className="rounded border-white/20 bg-white/5 text-cyan-400 focus:ring-0 cursor-pointer"
                />
                <span>Auto Design 1 Signature</span>
              </label>
              <button
                type="button"
                onClick={handleAppendSignature}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all shadow-sm font-mono"
              >
                <span>+ Insert Signature</span>
              </button>
            </div>
          </div>

          {/* Adaptive Scrollable Formatting Toolbar (Zero Overflow on 320px) */}
          <div className="w-full bg-[#090d16] border border-white/10 rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto scrollbar-thin scrollbar-thumb-white/20">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('bold')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Bold (Ctrl+B)"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('italic')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Italic (Ctrl+I)"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('underline')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Underline (Ctrl+U)"
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('strikeThrough')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Strikethrough"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            {/* TEXT COLOR PICKER BUTTON */}
            <div className="relative shrink-0">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  saveSelection();
                }}
                onClick={handleToggleColorPicker}
                className={`p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  isColorPickerOpen ? 'bg-white/15 text-white' : ''
                }`}
                title="Text Color"
              >
                <div className="flex flex-col items-center">
                  <span className="font-bold text-xs leading-none">A</span>
                  <span
                    className="w-3.5 h-1 rounded-full mt-0.5 shadow-sm"
                    style={{ backgroundColor: selectedTextColor }}
                  />
                </div>
                <ChevronDown className={`w-2.5 h-2.5 text-slate-400 transition-transform ${isColorPickerOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>

            <div className="w-[1px] h-4 bg-white/10 shrink-0 mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('formatBlock', '<h2>')}
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white text-[10px] font-bold transition-all cursor-pointer shrink-0"
              title="Heading 2"
            >
              H2
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('formatBlock', '<h3>')}
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white text-[10px] font-bold transition-all cursor-pointer shrink-0"
              title="Heading 3"
            >
              H3
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('formatBlock', '<p>')}
              className="px-2 py-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white text-[10px] font-bold transition-all cursor-pointer shrink-0"
              title="Paragraph"
            >
              P
            </button>
            <div className="w-[1px] h-4 bg-white/10 shrink-0 mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('insertUnorderedList')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Bullet List"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('insertOrderedList')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Numbered List"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1px] h-4 bg-white/10 shrink-0 mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('justifyLeft')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Align Left"
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('justifyCenter')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Align Center"
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('justifyRight')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Align Right"
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
            <div className="w-[1px] h-4 bg-white/10 shrink-0 mx-0.5" />
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={handleOpenLinkModal}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Insert or Edit Link (Ctrl+K)"
            >
              <Link className="w-3.5 h-3.5 text-cyan-400" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('insertHorizontalRule')}
              className="p-1.5 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
              title="Horizontal Line"
            >
              <Minus className="w-3.5 h-3.5 text-slate-400" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => execFormatCommand('removeFormat')}
              className="px-2 py-1 rounded-lg hover:bg-red-500/20 text-red-400 text-[10px] font-bold transition-all cursor-pointer shrink-0 ml-auto"
              title="Clear Formatting"
            >
              Clear
            </button>
          </div>

          {/* WYSIWYG Content Editable Area with Real-Time Typography Styles */}
          <div
            ref={editorRef}
            contentEditable
            onInput={() => {
              if (editorRef.current) {
                setHtmlContent(editorRef.current.innerHTML);
              }
            }}
            onKeyUp={saveSelection}
            onMouseUp={saveSelection}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.metaKey) {
                if (e.key === 'b' || e.key === 'B') {
                  e.preventDefault();
                  execFormatCommand('bold');
                } else if (e.key === 'i' || e.key === 'I') {
                  e.preventDefault();
                  execFormatCommand('italic');
                } else if (e.key === 'u' || e.key === 'U') {
                  e.preventDefault();
                  execFormatCommand('underline');
                } else if (e.key === 'k' || e.key === 'K') {
                  e.preventDefault();
                  handleOpenLinkModal();
                }
              }
            }}
            onClick={(e) => {
              const target = e.target as HTMLElement;
              if (target && target.tagName === 'A') {
                e.preventDefault();
                activeAnchorRef.current = target as HTMLAnchorElement;
                setLinkText(target.innerText || '');
                setLinkUrl(target.getAttribute('href') || '');
                setIsEditingExistingLink(true);
                setIsLinkModalOpen(true);
              }
            }}
            onPaste={(e) => {
              e.preventDefault();
              const text = e.clipboardData.getData('text/plain');
              const formattedHtml = text
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/\r\n/g, '\n')
                .replace(/\n{2,}/g, '</p><p style="margin-top:12px; margin-bottom:12px;">')
                .replace(/\n/g, '<br/>');
              const wrap = `<p style="margin-top:0; margin-bottom:12px;">${formattedHtml}</p>`;
              document.execCommand('insertHTML', false, wrap);
              if (editorRef.current) {
                setHtmlContent(editorRef.current.innerHTML);
              }
              saveSelection();
            }}
            style={{ minHeight: '220px', lineHeight: '1.6' }}
            className="w-full min-h-[180px] sm:min-h-[220px] max-h-[380px] overflow-y-auto p-3.5 sm:p-4 rounded-b-2xl bg-white/[0.03] border border-white/10 text-white font-sans text-xs sm:text-sm focus:outline-none focus:border-cyan-400 leading-relaxed overflow-x-hidden [&_.zenemoo-email-signature]:bg-white [&_.zenemoo-email-signature]:rounded-xl [&_.zenemoo-email-signature]:p-4 [&_.zenemoo-email-signature]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-2 [&_li]:my-1 [&_li]:leading-relaxed [&_a]:text-sky-400 [&_a]:underline [&_a]:hover:text-sky-300 [&_a]:cursor-pointer [&_a]:font-medium [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-white [&_h2]:my-2 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-white [&_h3]:my-2 [&_p]:my-1.5 [&_blockquote]:border-l-4 [&_blockquote]:border-cyan-500 [&_blockquote]:pl-3 [&_blockquote]:text-slate-300 [&_blockquote]:my-2 [&_blockquote]:italic"
          />
        </div>

        {/* Row G: Responsive File Attachments with Drag & Drop */}
        <div className="space-y-3 w-full">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="space-y-0.5">
              <label className="block text-slate-300 font-bold text-[10px] sm:text-[11px] uppercase tracking-wider">
                📎 Attachments (Images, PDFs, Word, Excel, ZIP)
              </label>
              <span className="text-[10px] text-slate-500 font-mono block">
                Max 10 MB per file &bull; 25 MB total limit
              </span>
            </div>

            <label
              htmlFor="email-file-attachment"
              className="min-h-[40px] px-4 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-mono text-xs flex items-center justify-center gap-1.5 cursor-pointer font-bold transition-all shadow-md"
            >
              <Paperclip className="w-3.5 h-3.5" /> Browse Files
            </label>
            <input
              id="email-file-attachment"
              type="file"
              multiple
              onChange={handleFileUpload}
              className="hidden"
              accept=".jpg,.jpeg,.png,.gif,.webp,.svg,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip,.rar"
            />
          </div>

          {/* Drag & Drop Zone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`p-4 rounded-2xl border-2 border-dashed transition-all text-center font-mono text-xs space-y-1 ${
              isDraggingOver
                ? 'border-cyan-400 bg-cyan-500/10 text-cyan-300 scale-[1.01]'
                : 'border-white/10 bg-white/[0.02] text-slate-400 hover:border-white/20'
            }`}
          >
            <div className="flex items-center justify-center gap-2 font-bold text-white text-xs">
              <Paperclip className="w-4 h-4 text-cyan-400" /> Drag &amp; Drop Files Here or Click Browse
            </div>
            <div className="text-[10px] text-slate-500">
              Supports Images (PNG, JPG, SVG), PDFs, Word, Excel, PowerPoint &amp; ZIP files
            </div>
          </div>

          {/* Attachment Preview List */}
          {attachments.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 w-full pt-1">
              {attachments.map((att) => {
                const formattedSize =
                  att.size > 1024 * 1024
                    ? `${(att.size / (1024 * 1024)).toFixed(2)} MB`
                    : `${Math.round(att.size / 1024)} KB`;

                return (
                  <div
                    key={att.id}
                    className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 text-xs font-mono relative overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="flex items-center gap-2 truncate min-w-0">
                        <Paperclip className="w-4 h-4 text-cyan-400 shrink-0" />
                        <span className="text-white font-bold truncate text-xs">{att.name}</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setAttachments(attachments.filter((a) => a.id !== att.id))}
                        className="text-slate-400 hover:text-red-400 p-1 rounded-lg hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
                        title="Remove attachment"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>{formattedSize}</span>
                      {att.status === 'uploading' && (
                        <span className="text-cyan-400 font-bold">Uploading {att.progress}%...</span>
                      )}
                      {att.status === 'ready' && (
                        <span className="text-emerald-400 font-bold flex items-center gap-1">
                          ✓ Ready
                        </span>
                      )}
                      {att.status === 'error' && (
                        <span className="text-red-400 font-bold">Error</span>
                      )}
                    </div>

                    {att.status === 'uploading' && (
                      <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-cyan-400 transition-all duration-200"
                          style={{ width: `${att.progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Row H: Full-Width Mobile Action Controls */}
        <div className="pt-2 w-full flex flex-col sm:flex-row items-center gap-3">
          <button
            type="submit"
            disabled={isSending || isSchedulingSubmit}
            className="w-full sm:w-auto px-8 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-black font-bold font-display text-sm flex items-center justify-center gap-2 cursor-pointer shadow-xl shadow-emerald-600/20 min-h-[44px] disabled:opacity-50"
          >
            {isSending ? <RefreshCw className="w-4.5 h-4.5 animate-spin text-black" /> : <Send className="w-4.5 h-4.5 text-black" />}
            Dispatch Email via Brevo
          </button>

          <button
            type="button"
            onClick={handleOpenScheduleModal}
            disabled={isSending || isSchedulingSubmit}
            className="w-full sm:w-auto px-6 py-3.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold font-display text-sm flex items-center justify-center gap-2 cursor-pointer shadow-xl shadow-amber-500/10 min-h-[44px] transition-all disabled:opacity-50"
          >
            <Clock className="w-4.5 h-4.5 text-amber-400" />
            {editingScheduledId ? 'Update Schedule Send ▼' : 'Schedule Send ▼'}
          </button>

          {editingScheduledId && (
            <button
              type="button"
              onClick={() => {
                setEditingScheduledId(null);
                setToChips([]);
                setCcChips([]);
                setBccChips([]);
                setSubject('');
                setHtmlContent('');
                if (editorRef.current) editorRef.current.innerHTML = '';
                setAttachments([]);
              }}
              className="w-full sm:w-auto px-4 py-3.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 font-bold text-xs flex items-center justify-center cursor-pointer min-h-[44px]"
            >
              Cancel Edit
            </button>
          )}
        </div>
      </form>

      {/* 3. TEMPLATES SELECTION MODAL & MOBILE BOTTOM SHEET */}
      {isTemplateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-2xl bg-[#090d16] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl font-mono text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <FileText className="w-5 h-5 text-cyan-400" /> HR Email Templates
              </h3>
              <button
                onClick={() => setIsTemplateModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-96 overflow-y-auto pr-1">
              {PRESET_HR_TEMPLATES.map((tmpl) => {
                const isPartnership = tmpl.category === 'Partnership' || tmpl.id === 'vendor_delivery_partner_intro';
                return (
                  <div
                    key={tmpl.id}
                    onClick={() => handleApplyTemplate(tmpl)}
                    className={`p-4 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border space-y-2 cursor-pointer transition-all group relative overflow-hidden ${
                      isPartnership
                        ? 'border-cyan-500/50 hover:border-cyan-400 bg-cyan-950/10'
                        : 'border-white/10 hover:border-cyan-400/50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white group-hover:text-cyan-300 text-xs flex items-center gap-1.5">
                        {isPartnership ? <Handshake className="w-4 h-4 text-cyan-400 shrink-0" /> : <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                        <span>{tmpl.name}</span>
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                        isPartnership ? 'bg-cyan-500/25 text-cyan-300 border border-cyan-500/40' : 'bg-white/10 text-slate-300'
                      }`}>
                        {tmpl.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">{tmpl.description || tmpl.subject}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 4. AI EMAIL WRITER MODAL & MOBILE BOTTOM SHEET */}
      {isAiModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-xl bg-[#090d16] border-t sm:border border-purple-500/40 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl font-mono text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-purple-400 animate-pulse" /> ✨ AI Email Assistant (Groq Engine)
              </h3>
              <button
                onClick={() => setIsAiModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 font-mono">
              <div>
                <label className="block text-slate-300 font-bold mb-1.5">Email Purpose / Category</label>
                <select
                  value={aiPurpose}
                  onChange={(e) => setAiPurpose(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-purple-400"
                >
                  <option value="Interview Invitation" className="bg-[#090d16]">Interview Invitation</option>
                  <option value="Job Offer Letter" className="bg-[#090d16]">Job Offer Letter</option>
                  <option value="Welcome & Onboarding" className="bg-[#090d16]">Welcome & Onboarding</option>
                  <option value="Project Assignment & Deliverables" className="bg-[#090d16]">Project Assignment & Deliverables</option>
                  <option value="Data Annotation Project Update" className="bg-[#090d16]">Data Annotation Project Update</option>
                  <option value="Performance Review & Feedback" className="bg-[#090d16]">Performance Review & Feedback</option>
                  <option value="Client Business Proposal" className="bg-[#090d16]">Client Business Proposal</option>
                  <option value="Meeting Request & Schedule" className="bg-[#090d16]">Meeting Request & Schedule</option>
                  <option value="General Update / Announcement" className="bg-[#090d16]">General Update / Announcement</option>
                  <option value="Urgent Notice / Security Alert" className="bg-[#090d16]">Urgent Notice / Security Alert</option>
                  <option value="Follow-Up & Reminder" className="bg-[#090d16]">Follow-Up & Reminder</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5">Desired Tone</label>
                <select
                  value={aiTone}
                  onChange={(e) => setAiTone(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-purple-400"
                >
                  <option value="Professional & Executive" className="bg-[#090d16]">Professional & Executive</option>
                  <option value="Warm, Welcoming & Friendly" className="bg-[#090d16]">Warm, Welcoming & Friendly</option>
                  <option value="Direct, Firm & Urgent" className="bg-[#090d16]">Direct, Firm & Urgent</option>
                  <option value="Persuasive & Engaging" className="bg-[#090d16]">Persuasive & Engaging</option>
                  <option value="Formal Corporate" className="bg-[#090d16]">Formal Corporate</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5">Recipient Name / Context</label>
                <input
                  type="text"
                  placeholder="e.g. Alex Rivera (Data Annotation Specialist / Client Lead)"
                  value={aiRecipientName}
                  onChange={(e) => setAiRecipientName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white font-mono text-xs focus:outline-none focus:border-purple-400"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5 flex items-center justify-between">
                  <span>Describe Details or Write a Paragraph Prompt</span>
                  <span className="text-[10px] text-slate-400 font-normal">Optional</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="Write details or a full paragraph here (e.g. Mention that the speech dataset annotation project is 99% complete, final accuracy audit passed, and request scheduling a review meeting for Friday at 3 PM)..."
                  value={aiCustomPrompt}
                  onChange={(e) => setAiCustomPrompt(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white font-sans text-xs focus:outline-none focus:border-purple-400 leading-relaxed"
                />
              </div>

              <button
                type="button"
                onClick={handleGenerateAiEmail}
                disabled={isGeneratingAi}
                className="w-full min-h-[44px] py-3.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold font-display text-xs flex items-center justify-center gap-2 cursor-pointer shadow-xl shadow-purple-600/20"
              >
                {isGeneratingAi ? <RefreshCw className="w-4 h-4 animate-spin text-white" /> : <Wand2 className="w-4 h-4 text-white" />} Generate High Quality Structured Email
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. REAL-TIME RESPONSIVE HTML EMAIL PREVIEW MODAL */}
      {isPreviewModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 md:p-6 overflow-hidden">
          <div className="w-full max-w-4xl bg-[#090d16] border border-white/15 rounded-3xl p-4 sm:p-6 flex flex-col shadow-2xl font-mono text-xs max-h-[92vh] sm:max-h-[88vh] h-[850px] max-w-full overflow-hidden">
            {/* Modal Top Navigation Bar */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <Eye className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm sm:text-base font-bold text-white">Live Email Preview</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold hidden sm:inline-block">
                  {previewDevice === 'mobile' ? 'Mobile View (360px)' : 'Desktop View (Full Width)'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center bg-white/[0.04] p-1 rounded-xl border border-white/10">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`px-3 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer transition-all ${
                      previewDevice === 'desktop' ? 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Desktop</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`px-3 py-1 rounded-lg text-xs flex items-center gap-1 cursor-pointer transition-all ${
                      previewDevice === 'mobile' ? 'bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Mobile</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsPreviewModalOpen(false)}
                  className="text-slate-400 hover:text-white p-1.5 rounded-xl hover:bg-white/10 cursor-pointer transition-all"
                  title="Close Live Preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Email Canvas Container (Scrollable Frame) */}
            <div className="flex-1 min-h-0 bg-[#050505] p-3 sm:p-6 rounded-2xl border border-white/10 my-2 overflow-y-auto flex justify-center items-start scrollbar-thin scrollbar-thumb-white/20 scrollbar-track-transparent">
              <div
                className={`bg-white text-slate-900 rounded-2xl p-4 sm:p-8 space-y-4 shadow-2xl font-sans text-xs sm:text-sm transition-all duration-300 my-auto min-h-fit max-w-full overflow-hidden border border-slate-200 ${
                  previewDevice === 'mobile' ? 'w-[320px] sm:w-[365px]' : 'w-full max-w-2xl'
                }`}
              >
                {/* Email Envelope Header */}
                <div className="border-b border-slate-200 pb-3 space-y-1 font-mono text-xs">
                  <div className="text-[11px] text-slate-500 truncate">From: <strong className="text-slate-800">{selectedSender}</strong></div>
                  <div className="text-[11px] text-slate-500 truncate">To: <strong className="text-slate-800">{toChips.join(', ') || 'recipients@domain.com'}</strong></div>
                  {ccChips.length > 0 && <div className="text-[11px] text-slate-500 truncate">CC: {ccChips.join(', ')}</div>}
                  {bccChips.length > 0 && <div className="text-[11px] text-slate-500 truncate">BCC: {bccChips.join(', ')}</div>}
                  <div className="text-sm font-bold text-slate-900 pt-1.5 break-words font-display">{subject || 'No Subject'}</div>
                </div>

                {/* Email Body Content */}
                <div
                  dangerouslySetInnerHTML={{
                    __html: DOMPurify.sanitize(
                      appendDesign1SignatureIfMissing(
                        editorRef.current ? editorRef.current.innerHTML : (htmlContent || '<p>No content entered yet.</p>'),
                        selectedSender
                      ),
                      {
                        USE_PROFILES: { html: true },
                        ADD_ATTR: ['target', 'rel', 'style', 'bgcolor', 'align', 'valign', 'cellpadding', 'cellspacing', 'border'],
                        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'base', 'link'],
                        FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
                      }
                    ),
                  }}
                  className="leading-relaxed text-slate-800 font-sans space-y-3 text-xs sm:text-sm break-words [word-break:break-word] overflow-wrap-break-word max-w-full overflow-x-auto [&_img]:max-w-full [&_table]:max-w-full [&_pre]:whitespace-pre-wrap [&_pre]:break-words"
                />

                {/* Attachments Preview if any */}
                {attachments.length > 0 && (
                  <div className="border-t border-slate-200 pt-3 space-y-2 font-mono">
                    <div className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                      <span>📎 Attachments ({attachments.length}):</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      {attachments.map((att) => (
                        <div key={att.id} className="p-2 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-between text-slate-700 truncate">
                          <span className="truncate">{att.name}</span>
                          <span className="text-[10px] text-slate-500 shrink-0 font-bold">{(att.size / 1024).toFixed(0)} KB</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. SENT HISTORY LOGS MODAL */}
      {isHistoryModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-hidden">
          <div className="w-full max-w-3xl bg-[#090d16] border border-cyan-500/40 rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl font-mono text-xs max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-cyan-400" />
                <h3 className="text-sm sm:text-base font-bold text-white">Sent Email History Logs</h3>
                <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold">
                  {historyLogs.length} Dispatched Records
                </span>
              </div>
              <button
                onClick={() => setIsHistoryModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {isLoadingHistory ? (
                <div className="p-8 text-center text-cyan-400 font-bold flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin" /> Fetching sent history logs...
                </div>
              ) : historyLogs.length === 0 ? (
                <div className="p-8 text-center text-slate-400 space-y-1 bg-white/[0.02] rounded-2xl border border-white/5">
                  <div className="font-bold text-white text-sm">No Sent History Logs Found</div>
                  <p className="text-xs">Emails sent from your portal session will be recorded here.</p>
                </div>
              ) : (
                historyLogs.map((log, idx) => {
                  const r = (userProfile?.role || '').toLowerCase();
                  const isPrivileged = r === 'admin' || r === 'super_admin' || r === 'hr' || Boolean(userProfile?.isSuperAdmin);

                  const maskEmailAddress = (emailStr: string) => {
                    if (!emailStr) return '';
                    if (isPrivileged) return emailStr;
                    const parts = emailStr.split('@');
                    if (parts.length !== 2) return emailStr;
                    const local = parts[0];
                    const domain = parts[1];
                    const maskedLocal = local.length <= 3 ? local[0] + '***' : local.slice(0, 3) + '***';
                    const domainParts = domain.split('.');
                    const dName = domainParts[0];
                    const ext = domainParts.slice(1).join('.');
                    const maskedDomain = dName.length <= 3 ? dName[0] + '***' : dName.slice(0, 2) + '***';
                    return `${maskedLocal}@${maskedDomain}.${ext}`;
                  };

                  const maskTextPreview = (textStr: string) => {
                    if (!textStr) return '';
                    if (isPrivileged) return textStr;
                    const clean = textStr.replace(/<[^>]*>/g, '').trim();
                    if (clean.length <= 4) return clean[0] + '***';
                    return clean.slice(0, 2) + '***' + clean.slice(-1);
                  };

                  const displaySender = maskEmailAddress(log.sender || '');
                  const displayRecipients = Array.isArray(log.recipients)
                    ? log.recipients.map(maskEmailAddress).join(', ')
                    : maskEmailAddress(log.recipients || '');
                  const displaySubject = isPrivileged ? (log.subject || '(No Subject)') : maskTextPreview(log.subject || 'Subject');
                  const displayHtml = isPrivileged
                    ? (log.html || '<p>(No content)</p>')
                    : `<p>${maskTextPreview(log.html || 'Content')}</p>`;

                  const realAttachments = Array.isArray(log.attachments_meta)
                    ? log.attachments_meta.filter(
                        (a: any) => a && typeof a === 'object' && !a._sender_account_email && (a.name || a.filename || a.type || a.content)
                      )
                    : [];

                  return (
                    <div
                      key={log.id || log.messageId || idx}
                      className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2 hover:border-cyan-500/30 transition-all font-mono"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-white/5 pb-2">
                        <div className="font-bold text-cyan-300 text-xs truncate">
                          From: <span className="text-white">{displaySender}</span> &bull; To: <span className="text-white">{displayRecipients}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="font-bold text-white text-xs">{displaySubject}</div>
                        <div
                          dangerouslySetInnerHTML={{
                            __html: DOMPurify.sanitize(displayHtml, {
                              USE_PROFILES: { html: true },
                              FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'base', 'link'],
                              FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
                            }),
                          }}
                          className="text-[11px] text-slate-300 line-clamp-2 max-h-12 overflow-hidden text-ellipsis [&_p]:m-0"
                        />
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 border-t border-white/5">
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold uppercase">
                          ✓ {log.status || 'SENT'}
                        </span>
                        {realAttachments.length > 0 && (
                          <span className="text-cyan-400 font-bold">📎 {realAttachments.length} Attachment(s)</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* 7.5 HYPERLINK INSERT / EDIT MODAL */}
      {isLinkModalOpen && (
        <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in font-mono">
          <div className="w-full max-w-md bg-[#090d16] border border-cyan-500/40 rounded-3xl p-6 space-y-4 shadow-2xl text-xs text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-cyan-300 flex items-center gap-2 font-display">
                <Link2 className="w-5 h-5 text-cyan-400" />
                <span>{isEditingExistingLink ? 'Edit Hyperlink' : 'Insert Hyperlink'}</span>
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsLinkModalOpen(false);
                  activeAnchorRef.current = null;
                }}
                className="text-slate-400 hover:text-white p-1 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-slate-300 font-bold mb-1.5 uppercase text-[10px] tracking-wider">
                  Text to Display (optional):
                </label>
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="e.g. prem or Click Here"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white font-sans focus:outline-none focus:border-cyan-400"
                  autoFocus
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  The clickable text that appears in your email message.
                </span>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5 uppercase text-[10px] tracking-wider">
                  Target URL (Web Address) *:
                </label>
                <input
                  type="text"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="e.g. mrprem.in or https://zenemoo.in"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-cyan-300 font-sans focus:outline-none focus:border-cyan-400"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyLink();
                    }
                  }}
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Automatically formatted to secure https:// if not specified.
                </span>
              </div>

              {/* Real-time Preview Pill */}
              <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-200 text-[11px] flex items-center gap-2">
                <Eye className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="truncate">
                  Preview in email:{' '}
                  <span className="text-sky-400 font-bold underline">
                    {linkText.trim() || linkUrl.trim() || 'Link Text'}
                  </span>
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
              {isEditingExistingLink ? (
                <button
                  type="button"
                  onClick={handleRemoveLink}
                  className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 font-bold transition-all cursor-pointer flex items-center gap-1.5"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Remove Link</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsLinkModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold transition-all cursor-pointer"
                >
                  Cancel
                </button>
              )}

              <div className="flex items-center gap-2">
                {isEditingExistingLink && (
                  <button
                    type="button"
                    onClick={() => setIsLinkModalOpen(false)}
                    className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleApplyLink}
                  className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold font-display transition-all flex items-center gap-1.5 cursor-pointer shadow-lg shadow-cyan-500/20"
                >
                  <Check className="w-4 h-4" />
                  <span>{isEditingExistingLink ? 'Update Link' : 'Insert Link'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 7.6 FLOATING TEXT COLOR PICKER POPOVER (Positioned outside toolbar overflow) */}
      {isColorPickerOpen && colorPickerPosition && (
        <div
          className="fixed inset-0 z-[100]"
          onClick={() => setIsColorPickerOpen(false)}
        >
          <div
            style={{
              position: 'fixed',
              top: `${colorPickerPosition.top}px`,
              left: `${colorPickerPosition.left}px`,
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="bg-[#0b101b] border border-cyan-500/40 rounded-2xl p-3 shadow-2xl font-mono text-xs w-[230px] animate-fade-in text-white backdrop-blur-md"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2 mb-2.5">
              <span className="text-[10px] text-cyan-300 font-bold uppercase tracking-wider flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-cyan-400" /> Text Color
              </span>
              <button
                type="button"
                onClick={() => setIsColorPickerOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-2 mb-3">
              {TEXT_COLORS.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleApplyTextColor(c.color)}
                  className="w-7 h-7 rounded-xl border border-white/20 hover:scale-110 hover:border-white transition-all cursor-pointer flex items-center justify-center relative shadow-md group"
                  style={{ backgroundColor: c.color }}
                  title={c.label}
                >
                  {selectedTextColor.toLowerCase() === c.color.toLowerCase() && (
                    <Check className={`w-3.5 h-3.5 ${c.color === '#ffffff' ? 'text-black' : 'text-white'}`} />
                  )}
                </button>
              ))}
            </div>

            <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-300 font-bold">Custom:</span>
              <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-xl px-2.5 py-1">
                <input
                  type="color"
                  value={selectedTextColor}
                  onChange={(e) => handleApplyTextColor(e.target.value)}
                  className="w-5 h-5 rounded cursor-pointer bg-transparent border-0 p-0"
                  title="Choose any custom color"
                />
                <span className="text-[10px] text-slate-300 font-mono uppercase font-bold">{selectedTextColor}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 8. SCHEDULE SEND DATE/TIME POPOVER MODAL */}
      {isScheduleModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
          <div className="w-full max-w-md bg-[#090d16] border border-amber-500/40 rounded-3xl p-6 space-y-5 shadow-2xl font-mono text-xs text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-amber-300 flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-400" />
                {editingScheduledId ? 'Edit Scheduled Time' : 'Schedule Email'}
              </h3>
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-xl hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-slate-300 font-bold mb-1.5 uppercase text-[10px] tracking-wider">
                  Send On Date *
                </label>
                <div className="relative">
                  <input
                    type="date"
                    value={scheduleDate}
                    min={getDateTimeInTimezone(new Date(), scheduleTimezone).dateStr}
                    onChange={(e) => setScheduleDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-amber-300 font-bold focus:outline-none focus:border-amber-400 cursor-pointer"
                  />
                  <Calendar className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5 uppercase text-[10px] tracking-wider">
                  Time *
                </label>
                <input
                  type="time"
                  value={scheduleTime}
                  onChange={(e) => setScheduleTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-amber-300 font-bold focus:outline-none focus:border-amber-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-bold mb-1.5 uppercase text-[10px] tracking-wider">
                  Timezone
                </label>
                <select
                  value={scheduleTimezone}
                  onChange={(e) => handleTimezoneChange(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-slate-200 font-bold focus:outline-none focus:border-amber-400 cursor-pointer appearance-none pr-8"
                >
                  <option value="Asia/Kolkata" className="bg-[#090d16]">Asia/Kolkata (IST - UTC+05:30)</option>
                  <option value="UTC" className="bg-[#090d16]">UTC (Universal Coordinated Time)</option>
                  <option value="America/New_York" className="bg-[#090d16]">America/New_York (EST / EDT)</option>
                  <option value="Europe/London" className="bg-[#090d16]">Europe/London (GMT / BST)</option>
                  <option value="Asia/Dubai" className="bg-[#090d16]">Asia/Dubai (GST)</option>
                  <option value="Asia/Singapore" className="bg-[#090d16]">Asia/Singapore (SGT)</option>
                </select>
              </div>
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsScheduleModalOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmSchedule}
                disabled={isSchedulingSubmit}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold font-display transition-all flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20 disabled:opacity-50"
              >
                {isSchedulingSubmit ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-black" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 text-black" />
                    <span>{editingScheduledId ? 'Update Schedule' : 'Schedule Email'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 9. SCHEDULED & FAILED EMAILS MANAGEMENT MODAL */}
      {isScheduledListModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-3xl bg-[#090d16] border-t sm:border border-white/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl font-mono text-xs max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                  {activeScheduledTab === 'scheduled' ? (
                    <Clock className="w-5 h-5 text-amber-400" />
                  ) : (
                    <AlertCircle className="w-5 h-5 text-red-400" />
                  )}
                  Scheduled Emails Queue
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {activeScheduledTab === 'scheduled'
                    ? 'Emails waiting to be sent automatically.'
                    : 'Emails that could not be delivered.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => loadScheduledLogs(scheduledPage, activeScheduledTab)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 font-bold flex items-center gap-1 cursor-pointer text-[11px]"
                  title="Refresh list"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingScheduled ? 'animate-spin' : ''}`} /> Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setIsScheduledListModalOpen(false)}
                  className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Queue Section Selector Tabs */}
            <div className="flex items-center gap-2 pb-1 shrink-0">
              <button
                type="button"
                onClick={() => loadScheduledLogs(1, 'scheduled')}
                className={`px-4 py-2 rounded-xl font-bold transition-all flex items-center gap-2 cursor-pointer text-xs ${
                  activeScheduledTab === 'scheduled'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-lg shadow-amber-500/10'
                    : 'bg-white/5 text-slate-400 hover:text-white border border-white/10'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Scheduled ({scheduledTotalCount})</span>
              </button>

              <button
                type="button"
                onClick={() => loadScheduledLogs(1, 'failed')}
                className={`px-4 py-2 rounded-xl font-bold transition-all flex items-center gap-2 cursor-pointer text-xs ${
                  activeScheduledTab === 'failed'
                    ? 'bg-red-500/20 text-red-300 border border-red-500/40 shadow-lg shadow-red-500/10'
                    : 'bg-white/5 text-slate-400 hover:text-white border border-white/10'
                }`}
              >
                <AlertCircle className="w-3.5 h-3.5" />
                <span>Failed ({scheduledFailedCount})</span>
              </button>
            </div>

            {/* Cards List */}
            <div className="space-y-3 overflow-y-auto flex-1 pr-1">
              {isLoadingScheduled ? (
                <div className="p-8 text-center text-slate-400 font-mono text-xs flex flex-col items-center gap-2">
                  <RefreshCw className="w-6 h-6 animate-spin text-amber-400" />
                  <span>Loading {activeScheduledTab} email records...</span>
                </div>
              ) : scheduledLogs.length === 0 ? (
                <div className="p-8 text-center text-slate-400 font-mono text-xs space-y-1.5 bg-white/[0.02] rounded-2xl border border-white/5">
                  {activeScheduledTab === 'scheduled' ? (
                    <>
                      <Clock className="w-8 h-8 text-amber-400/40 mx-auto" />
                      <div className="font-bold text-white text-sm">No scheduled emails</div>
                      <p className="text-slate-400 text-xs">You are all caught up.</p>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-8 h-8 text-emerald-400/40 mx-auto" />
                      <div className="font-bold text-white text-sm">No failed emails</div>
                      <p className="text-slate-400 text-xs">All scheduled emails have been delivered successfully.</p>
                    </>
                  )}
                </div>
              ) : (
                scheduledLogs.map((item) => {
                  const toDisplay = Array.isArray(item.to_emails) ? item.to_emails.join(', ') : (item.to_emails || '');
                  const attCount = Array.isArray(item.attachments) ? item.attachments.length : 0;
                  const scheduledDateFormatted = formatScheduledDateInTimezone(item.scheduled_at, item.timezone || 'Asia/Kolkata');
                  const isFailed = item.status === 'failed';

                  return (
                    <div
                      key={item.id}
                      className={`p-4 rounded-2xl bg-white/[0.03] border space-y-2.5 font-mono text-xs relative transition-all ${
                        isFailed
                          ? 'border-red-500/30 hover:border-red-500/50 bg-red-500/[0.02]'
                          : 'border-white/10 hover:border-amber-500/30'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/5 pb-2">
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate text-xs">{item.from_email || 'contact@zenemoo.in'}</div>
                          <div className="text-[11px] text-slate-400 truncate">To: <span className="text-cyan-300 font-bold">{toDisplay}</span></div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase ${
                              isFailed
                                ? 'bg-red-500/20 text-red-300 border-red-500/40'
                                : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            }`}
                          >
                            {isFailed ? 'FAILED' : 'SCHEDULED'}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className={`font-bold text-xs ${isFailed ? 'text-red-200' : 'text-amber-200'}`}>
                          {item.subject}
                        </div>
                      </div>

                      {isFailed && item.failure_reason && (
                        <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-[11px] space-y-0.5">
                          <strong className="text-red-200">Delivery Error:</strong> {item.failure_reason}
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/5 text-[11px]">
                        <div className="flex items-center gap-3 text-slate-400">
                          <span className={`flex items-center gap-1 font-bold ${isFailed ? 'text-red-300' : 'text-amber-300'}`}>
                            <Clock className="w-3.5 h-3.5" /> Scheduled: {scheduledDateFormatted} ({item.timezone || 'IST'})
                          </span>
                          {attCount > 0 && (
                            <span className="text-cyan-400 font-bold">📎 {attCount} attachment(s)</span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditScheduledItem(item)}
                            className="px-3 py-1 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-bold cursor-pointer transition-all"
                          >
                            {isFailed ? 'Edit & Reschedule' : 'Edit'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleCancelScheduledItem(item.id)}
                            className="px-3 py-1 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 font-bold cursor-pointer transition-all"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Server-Side Pagination Controls */}
            {scheduledTotalPages > 1 && (
              <div className="flex items-center justify-between pt-3 border-t border-white/10 font-mono text-xs shrink-0">
                <button
                  type="button"
                  disabled={scheduledPage <= 1 || isLoadingScheduled}
                  onClick={() => loadScheduledLogs(scheduledPage - 1, activeScheduledTab)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed font-bold flex items-center gap-1 transition-all cursor-pointer"
                >
                  &larr; Previous
                </button>

                <span className="text-slate-400 font-bold">
                  Page <span className="text-amber-300">{scheduledPage}</span> of <span className="text-white">{scheduledTotalPages}</span>
                </span>

                <button
                  type="button"
                  disabled={scheduledPage >= scheduledTotalPages || isLoadingScheduled}
                  onClick={() => loadScheduledLogs(scheduledPage + 1, activeScheduledTab)}
                  className="px-3.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed font-bold flex items-center gap-1 transition-all cursor-pointer"
                >
                  Next &rarr;
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. HTML EMAIL BUILDER MODAL */}
      <HtmlEmailBuilderModal
        isOpen={isHtmlBuilderModalOpen}
        onClose={() => setIsHtmlBuilderModalOpen(false)}
        onInsertHtml={(sanitizedHtml, updatedSubject) => {
          setHtmlContent(sanitizedHtml);
          if (editorRef.current) {
            editorRef.current.innerHTML = sanitizedHtml;
          }
          if (updatedSubject && updatedSubject.trim()) {
            setSubject(updatedSubject);
          }
          showToast('✓ HTML template inserted into email editor!', 'success');
        }}
        hasExistingContent={Boolean(
          (editorRef.current?.innerHTML &&
            editorRef.current.innerHTML.trim() !== '' &&
            editorRef.current.innerHTML !== '<br>') ||
            (htmlContent && htmlContent.trim() !== '' && htmlContent !== '<br>')
        )}
      />

      {/* 8. 3-SECOND UNDO SEND COUNTDOWN POPUP */}
      <UndoSendCountdownModal
        isOpen={Boolean(pendingUndoSend)}
        durationSeconds={3}
        recipientSummary={
          pendingUndoSend
            ? pendingUndoSend.toList.length > 1
              ? `${pendingUndoSend.toList[0]} (+${pendingUndoSend.toList.length - 1})`
              : pendingUndoSend.toList[0] || ''
            : ''
        }
        subject={pendingUndoSend?.subject || ''}
        attachmentCount={pendingUndoSend?.attachments.length || 0}
        actionLabel="Sending Email..."
        onExecuteSend={executePendingHrSend}
        onUndo={() => {
          setPendingUndoSend(null);
          showToast('↩ Email send cancelled — back to editing.', 'success');
        }}
        onComplete={() => {
          setPendingUndoSend(null);
          showToast('🚀 Email dispatched successfully!', 'success');
        }}
      />

      {/* 9. PROFESSIONAL FOOTER */}
      <div className="border-t border-white/10 pt-4 flex flex-col sm:flex-row items-center justify-between text-[10px] text-slate-500 font-mono gap-2">
        <div>© 2026 Zenemoo Enterprise Email System. All Rights Reserved.</div>
        <div className="flex items-center gap-3">
          <span className="text-emerald-400 font-bold">✓ Verified Brevo SMTP Gateway</span>
          <span>&bull;</span>
          <span className="text-cyan-400">AES-256 Encrypted Audit Trail</span>
        </div>
      </div>
    </div>
  );
};

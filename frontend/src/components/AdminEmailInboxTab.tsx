import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Search,
  RefreshCw,
  Settings,
  Star,
  Archive,
  Trash2,
  Mail,
  Paperclip,
  Check,
  Copy,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Inbox,
  Send,
  Sliders,
  ShieldCheck,
  Download,
  Tag,
  Clock,
  Briefcase,
  User,
  FileText,
  X,
  CheckCircle2,
  Activity,
  Info,
  Calendar,
  Reply,
  Forward,
  Eye,
  ExternalLink,
  Maximize2,
  Loader2,
  AlertCircle,
  FileCode,
  FileSpreadsheet,
  FileArchive,
  Image as ImageIcon,
  MoreVertical,
  ArrowLeft,
  Filter,
  Users,
  Printer,
  PanelLeftClose,
  PanelLeftOpen,
  Minimize2,
} from 'lucide-react';
import { emailInboxApi, emailApi } from '../services/api';
import { AdminEmailSettingsModal } from './AdminEmailSettingsModal';
import { EmailComposeModal } from './EmailComposeModal';
import {
  CompanySenderRecord,
  FALLBACK_COMPANY_SENDERS,
  getCachedCompanySenders,
  parseAllowedSenders,
  resolveUserEmailRoleFlags,
} from '../lib/companySendersCache';
import {
  decodeMimeHeader,
  normalizeMojibake,
  normalizeEmailBody,
  extractCleanSnippet,
  NormalizedEmailBody,
  parseEmailTokens,
} from '../utils/emailEncodingHelper';
import { seedContactsFromList, syncGlobalContactsDirectoryOncePerDay } from '../utils/recentContactsService';

export interface EmailMessageRecord {
  id: string;
  message_id: string;
  mailbox_email: string;
  sender_name: string;
  sender_email: string;
  recipient_email: string;
  to_emails?: string[];
  cc?: string | string[];
  cc_emails?: string | string[];
  bcc?: string | string[];
  bcc_emails?: string | string[];
  reply_to?: string;
  subject: string;
  body_text?: string;
  body_html?: string;
  snippet: string;
  category: 'client' | 'partnership' | 'project_inquiry' | 'support' | 'career' | 'general' | 'important' | 'follow_up';
  is_read: boolean;
  is_starred: boolean;
  is_archived: boolean;
  is_trashed: boolean;
  status?: 'sent' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'failed';
  sent_at?: string;
  received_at: string;
  attachments?: {
    id: string;
    filename: string;
    contentType: string;
    size: number;
    url?: string;
  }[];
  auth_results?: {
    spf?: 'pass' | 'fail' | 'neutral';
    dkim?: 'pass' | 'fail' | 'neutral';
    dmarc?: 'pass' | 'fail' | 'neutral';
  };
  raw_headers?: string | Record<string, any>;
}

const EMAIL_RENDERER_STYLES = `
  .zenemoo-email-renderer,
  .zenemoo-email-renderer * {
    -webkit-user-select: text !important;
    user-select: text !important;
  }
  .zenemoo-email-renderer {
    color: #1e293b;
    background-color: #ffffff;
    overflow-wrap: anywhere;
    word-break: break-word;
    max-width: 100%;
    cursor: text;
  }
  .zenemoo-email-renderer::selection,
  .zenemoo-email-renderer *::selection {
    background-color: #bae6fd !important;
    color: #0f172a !important;
  }
  .zenemoo-email-renderer a {
    color: #0284c7;
    text-decoration: underline;
    overflow-wrap: anywhere;
    word-break: break-all;
    cursor: pointer;
  }
  .zenemoo-email-renderer blockquote {
    border-left: 3px solid #0891b2;
    padding-left: 12px;
    margin-left: 0;
    color: #475569;
  }
  .zenemoo-email-renderer ul {
    list-style-type: disc;
    padding-left: 20px;
    margin: 8px 0;
  }
  .zenemoo-email-renderer ol {
    list-style-type: decimal;
    padding-left: 20px;
    margin: 8px 0;
  }
  .zenemoo-email-renderer table {
    max-width: 100% !important;
    overflow-x: auto !important;
  }
  .zenemoo-email-renderer img {
    max-width: 100% !important;
  }
  .zenemoo-email-renderer img:not(.zenemoo-email-signature img) {
    height: auto !important;
    object-fit: contain !important;
  }
`;

export type InboxView =
  | { type: 'mailbox'; value: string }
  | { type: 'label'; value: string };

export type MobileNavState = 'mailboxes' | 'list' | 'detail';

export interface AdvancedFiltersState {
  fromSender: string;
  toRecipient: string;
  subjectQuery: string;
  dateRange: 'all' | 'today' | 'yesterday' | '7days' | '30days';
  statusFilter: 'all' | 'sent' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'failed';
  hasAttachment: 'any' | 'yes' | 'no';
  starredFilter: 'all' | 'starred' | 'not_starred';
  labelFilter: string;
}

const initialAdvancedFilters: AdvancedFiltersState = {
  fromSender: '',
  toRecipient: '',
  subjectQuery: '',
  dateRange: 'all',
  statusFilter: 'all',
  hasAttachment: 'any',
  starredFilter: 'all',
  labelFilter: 'all',
};

const LABEL_LIST = [
  { id: 'all', label: 'All Labels', icon: Tag, color: 'text-cyan-400' },
  { id: 'general', label: 'General', icon: Mail, color: 'text-slate-400' },
  { id: 'important', label: 'Important', icon: Star, color: 'text-amber-400' },
  { id: 'follow_up', label: 'Follow Up', icon: Clock, color: 'text-red-400' },
  { id: 'client', label: 'Client', icon: User, color: 'text-cyan-400' },
  { id: 'partnership', label: 'Partnership', icon: Briefcase, color: 'text-purple-400' },
  { id: 'project_inquiry', label: 'Project Inquiry', icon: FileText, color: 'text-emerald-400' },
];

interface AdminEmailInboxTabProps {
  addToast: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  showConfirm: (title: string, message: string, onConfirm: () => void, opts?: any) => void;
  onUnreadCountChange?: (count: number) => void;
  userProfile?: any;
}

function getAttachmentIcon(contentType: string, filename: string) {
  const type = (contentType || '').toLowerCase();
  const ext = filename.split('.').pop()?.toLowerCase() || '';

  if (type.includes('image') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    return <ImageIcon className="w-4 h-4 text-purple-400 shrink-0" />;
  }
  if (type.includes('pdf') || ext === 'pdf') {
    return <FileText className="w-4 h-4 text-rose-400 shrink-0" />;
  }
  if (type.includes('csv') || type.includes('sheet') || ['xls', 'xlsx', 'csv'].includes(ext)) {
    return <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />;
  }
  if (type.includes('zip') || type.includes('tar') || ['zip', 'rar', '7z', 'gz'].includes(ext)) {
    return <FileArchive className="w-4 h-4 text-amber-400 shrink-0" />;
  }
  if (type.includes('json') || type.includes('javascript') || type.includes('html') || ['js', 'ts', 'json', 'py', 'html'].includes(ext)) {
    return <FileCode className="w-4 h-4 text-cyan-400 shrink-0" />;
  }
  return <FileText className="w-4 h-4 text-cyan-400 shrink-0" />;
}

// Module-level persistent cache for loaded email details
const emailDetailCache: Record<string, EmailMessageRecord> = {};

export const AdminEmailInboxTab: React.FC<AdminEmailInboxTabProps> = ({
  addToast,
  showConfirm,
  onUnreadCountChange,
  userProfile,
}) => {
  const { isFullAdmin } = resolveUserEmailRoleFlags(userProfile);
  const [companySenders, setCompanySenders] = useState<CompanySenderRecord[]>(FALLBACK_COMPANY_SENDERS);

  useEffect(() => {
    let mounted = true;
    getCachedCompanySenders(false).then((list) => {
      if (mounted && Array.isArray(list) && list.length > 0) {
        setCompanySenders(list);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const scopedAssignedList = useMemo(() => {
    if (!userProfile || isFullAdmin) return null;
    return parseAllowedSenders(userProfile?.allowed_senders || userProfile?.allowedSenders);
  }, [userProfile, isFullAdmin]);

  const dynamicMailboxList = useMemo(() => {
    const colors = [
      'text-purple-400',
      'text-emerald-400',
      'text-amber-400',
      'text-blue-400',
      'text-indigo-400',
      'text-pink-400',
    ];

    if (scopedAssignedList !== null) {
      return [
        { email: 'all', label: 'All Inboxes', color: 'text-cyan-400' },
        ...scopedAssignedList.map((em, idx) => ({
          email: em,
          label: em,
          color: colors[idx % colors.length],
        })),
      ];
    }

    const filteredSenders = companySenders.filter((s) => {
      const clean = String(s.email || '').trim().toLowerCase();
      return Boolean(clean && String(s.status || 'verified').toLowerCase() !== 'disabled');
    });
    return [
      { email: 'all', label: 'All Inboxes', color: 'text-cyan-400' },
      ...filteredSenders.map((s, idx) => ({
        email: String(s.email).trim().toLowerCase(),
        label: String(s.email).trim().toLowerCase(),
        color: colors[idx % colors.length],
      })),
    ];
  }, [companySenders, scopedAssignedList]);
  // Navigation & View State
  const [mailTab, setMailTab] = useState<'incoming' | 'sent'>('incoming');
  const [activeSidebarView, setActiveSidebarView] = useState<InboxView>({ type: 'mailbox', value: 'all' });
  const [viewFilter, setViewFilter] = useState<'all' | 'unread' | 'starred' | 'archived' | 'trash'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearchQuery, setAppliedSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest'>('newest');

  // Responsive Navigation & Expandable Reader State
  // Mobile (<768px): 'mailboxes' -> 'list' -> 'detail'
  // Tablet (768px-1199px): 2-columns (Sidebar + List by default; Detail opens with Back button)
  const [mobileNavState, setMobileNavState] = useState<MobileNavState>('list');
  const [isTabletDetailOpen, setIsTabletDetailOpen] = useState<boolean>(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isReaderFocused, setIsReaderFocused] = useState<boolean>(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState<boolean>(false);
  const actionsMenuRef = useRef<HTMLDivElement | null>(null);

  // Server-Side Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [unreadTotalCount, setUnreadTotalCount] = useState<number>(0);

  // Email List & Detail State
  const [emailsList, setEmailsList] = useState<EmailMessageRecord[]>([]);
  const [selectedEmailId, setSelectedEmailId] = useState<string | null>(null);
  const [selectedEmailDetail, setSelectedEmailDetail] = useState<EmailMessageRecord | null>(null);

  // Loading States
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isDetailLoading, setIsDetailLoading] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isCopied, setIsCopied] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Advanced Filters
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState<boolean>(false);
  const [advancedFilters, setAdvancedFilters] = useState<AdvancedFiltersState>(initialAdvancedFilters);

  // Compose Modal State
  const [isComposeOpen, setIsComposeOpen] = useState<boolean>(false);
  const [composeMode, setComposeMode] = useState<'reply' | 'replyAll' | 'forward' | 'new'>('reply');

  // Attachment Preview & Download State (Egress Optimized Session Blob Cache)
  const [previewAttachment, setPreviewAttachment] = useState<{
    attachment: { id: string; filename: string; contentType: string; size: number };
    emailId: string;
  } | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewContentType, setPreviewContentType] = useState<string>('');
  const [previewTextContent, setPreviewTextContent] = useState<string | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [activeDownloadingId, setActiveDownloadingId] = useState<string | null>(null);
  const [activePreviewingId, setActivePreviewingId] = useState<string | null>(null);

  // In-memory Blob Cache across current inbox session to avoid re-downloading bytes
  const blobCacheRef = useRef<Map<string, { blob: Blob; url: string; filename: string; contentType: string; text?: string }>>(new Map());

  // Full Email Reader Modal & Recipient Popover State
  const [isFullEmailModalOpen, setIsFullEmailModalOpen] = useState<boolean>(false);
  const [activeRecipientPopover, setActiveRecipientPopover] = useState<
    'to' | 'cc' | 'bcc' | 'modal_to' | 'modal_cc' | 'modal_bcc' | null
  >(null);

  // Storage Stats State
  const [storageStats, setStorageStats] = useState<{
    used_formatted: string;
    max_formatted: string;
    percentage: number;
  }>({
    used_formatted: '0.0 KB',
    max_formatted: '500 MB',
    percentage: 0.0,
  });

  const activeMailbox = activeSidebarView.type === 'mailbox' ? activeSidebarView.value : 'all';
  const activeCategory = activeSidebarView.type === 'label' ? activeSidebarView.value : 'all';

  // Authenticated Attachment Preview Handler (Blob URL based)
  const handlePreviewAttachment = useCallback(async (emailId: string, att: any) => {
    const attachmentKey = `${emailId}_${att.id || att.filename}`;
    setPreviewAttachment({ attachment: att, emailId });
    setPreviewError(null);
    setPreviewTextContent(null);
    setActivePreviewingId(att.id || att.filename);

    const cached = blobCacheRef.current.get(attachmentKey);
    if (cached) {
      setPreviewBlobUrl(cached.url);
      setPreviewContentType(cached.contentType);
      setPreviewTextContent(cached.text || null);
      setIsPreviewLoading(false);
      setActivePreviewingId(null);
      return;
    }

    setIsPreviewLoading(true);
    try {
      const { blob, filename, contentType } = await emailInboxApi.downloadAttachmentBlob(
        emailId,
        att.id || att.filename,
        true
      );

      const effectiveType = (contentType && contentType !== 'application/octet-stream')
        ? contentType
        : (att.contentType || (att.filename?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'));

      const typedBlob = (blob.type && blob.type !== 'application/octet-stream')
        ? blob
        : new Blob([blob], { type: effectiveType });

      const objectUrl = URL.createObjectURL(typedBlob);
      let textContent: string | undefined = undefined;

      // If text/json/csv/xml, read as text for direct readable rendering
      if (
        effectiveType.includes('text') ||
        effectiveType.includes('json') ||
        effectiveType.includes('csv') ||
        effectiveType.includes('xml') ||
        filename.toLowerCase().endsWith('.txt') ||
        filename.toLowerCase().endsWith('.json') ||
        filename.toLowerCase().endsWith('.csv') ||
        filename.toLowerCase().endsWith('.log')
      ) {
        try {
          textContent = await typedBlob.text();
        } catch (_) {}
      }

      blobCacheRef.current.set(attachmentKey, {
        blob: typedBlob,
        url: objectUrl,
        filename,
        contentType: effectiveType,
        text: textContent,
      });

      setPreviewBlobUrl(objectUrl);
      setPreviewContentType(effectiveType);
      setPreviewTextContent(textContent || null);
      setPreviewError(null);
    } catch (err: any) {
      console.error('Attachment preview fetch failed:', err);
      const isAuthError = err.response?.status === 401 || err.response?.data?.code === 'UNAUTHORIZED_MISSING_TOKEN';
      const isForbidden = err.response?.status === 403;
      const isNotFound = err.response?.status === 404;

      if (isAuthError) {
        setPreviewError('Session expired or unauthorized. Please log in again to view this encrypted attachment.');
      } else if (isForbidden) {
        setPreviewError('Access denied: You do not have permission to view attachments from this mailbox.');
      } else if (isNotFound) {
        setPreviewError('Attachment content is not available or has expired.');
      } else {
        setPreviewError(err.response?.data?.message || err.message || 'Unable to load attachment preview.');
      }
    } finally {
      setIsPreviewLoading(false);
      setActivePreviewingId(null);
    }
  }, []);

  // Authenticated Attachment Download Handler
  const handleDownloadAttachment = useCallback(async (emailId: string, att: any, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const attachmentKey = `${emailId}_${att.id || att.filename}`;
    const targetFilename = att.filename || att.name || 'attachment';
    setActiveDownloadingId(att.id || att.filename);

    try {
      let objectUrl: string;
      let finalFilename = targetFilename;

      const cached = blobCacheRef.current.get(attachmentKey);
      if (cached) {
        objectUrl = cached.url;
        finalFilename = cached.filename || targetFilename;
      } else {
        const { blob, filename, contentType } = await emailInboxApi.downloadAttachmentBlob(
          emailId,
          att.id || att.filename,
          false
        );
        objectUrl = URL.createObjectURL(blob);
        finalFilename = filename || targetFilename;
        blobCacheRef.current.set(attachmentKey, {
          blob,
          url: objectUrl,
          filename: finalFilename,
          contentType,
        });
      }

      // Trigger browser download via clean ephemeral anchor element
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = finalFilename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      addToast('Download started', `Downloading ${finalFilename}`, 'success');
    } catch (err: any) {
      console.error('Attachment download failed:', err);
      const isAuthError = err.response?.status === 401;
      const errorMsg = isAuthError
        ? 'Session expired. Please log in again.'
        : (err.response?.data?.message || err.message || 'Failed to download attachment.');
      addToast('Download Failed', errorMsg, 'error');
    } finally {
      setActiveDownloadingId(null);
    }
  }, [addToast]);

  // Clean up object URLs on component unmount and sync contacts directory (Admin only)
  useEffect(() => {
    if (isFullAdmin) {
      // Silently sync global contacts directory once per day per device (0 egress after)
      syncGlobalContactsDirectoryOncePerDay();
    }

    return () => {
      blobCacheRef.current.forEach((item) => {
        try {
          URL.revokeObjectURL(item.url);
        } catch (_) {}
      });
      blobCacheRef.current.clear();
    };
  }, [isFullAdmin]);

  // Fetch Storage Usage
  const fetchStorageUsage = useCallback(async () => {
    if (!isFullAdmin) return;
    try {
      const res = await emailInboxApi.getStorageUsage();
      if (res.data?.success) {
        setStorageStats({
          used_formatted: res.data.used_formatted || '0.0 KB',
          max_formatted: res.data.max_formatted || '500 MB',
          percentage: typeof res.data.percentage === 'number' ? res.data.percentage : 0.0,
        });
      }
    } catch (_) {}
  }, [isFullAdmin]);

  // Fetch Emails via Server-Side API
  const fetchEmails = useCallback(
    async (targetPage = currentPage, isSilent = false) => {
      if (isSilent) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setLoadError(null);

      if (scopedAssignedList !== null && scopedAssignedList.length === 0) {
        setEmailsList([]);
        setTotalCount(0);
        setUnreadTotalCount(0);
        setTotalPages(1);
        setSelectedEmailId(null);
        setIsLoading(false);
        setIsRefreshing(false);
        onUnreadCountChange?.(0);
        return;
      }

      fetchStorageUsage();

      try {
        if (mailTab === 'incoming') {
          const res = await emailInboxApi.getEmails({
            search: appliedSearchQuery || undefined,
            mailbox: activeMailbox !== 'all' ? activeMailbox : undefined,
            category: activeCategory !== 'all' ? activeCategory : undefined,
            view: viewFilter,
            sortBy,
            order: sortBy === 'oldest' ? 'asc' : 'desc',
            page: targetPage,
            pageSize,
            fromSender: advancedFilters.fromSender.trim() || undefined,
            toRecipient: advancedFilters.toRecipient.trim() || undefined,
            subjectQuery: advancedFilters.subjectQuery.trim() || undefined,
            dateRange: advancedFilters.dateRange !== 'all' ? advancedFilters.dateRange : undefined,
            hasAttachment: advancedFilters.hasAttachment !== 'any' ? advancedFilters.hasAttachment : undefined,
            starredFilter: advancedFilters.starredFilter !== 'all' ? advancedFilters.starredFilter : undefined,
            labelFilter: advancedFilters.labelFilter !== 'all' ? advancedFilters.labelFilter : undefined,
          });

          if (res.data?.success && Array.isArray(res.data.emails)) {
            const list = res.data.emails;
            setEmailsList(list);

            // Harvest contacts into client cache (Zero network egress)
            try {
              const harvested: Array<{ email?: string; name?: string; role?: string }> = [];
              list.forEach((em: any) => {
                if (em.sender_email) {
                  harvested.push({ email: em.sender_email, name: em.sender_name, role: 'Contact' });
                }
                if (em.recipient_email) {
                  harvested.push({ email: em.recipient_email, role: 'Contact' });
                }
              });
              seedContactsFromList(harvested);
            } catch (_) {}

            const total = typeof res.data.total === 'number' ? res.data.total : list.length;
            const unread = typeof res.data.unreadCount === 'number' ? res.data.unreadCount : 0;
            const tPages = typeof res.data.totalPages === 'number' ? res.data.totalPages : Math.max(1, Math.ceil(total / pageSize));

            setTotalCount(total);
            setUnreadTotalCount(unread);
            setTotalPages(tPages);
            setCurrentPage(targetPage);

            if (onUnreadCountChange) {
              onUnreadCountChange(unread);
            }

            // Auto-select first email on desktop/laptop if none selected
            if (!selectedEmailId && list.length > 0) {
              setSelectedEmailId(list[0].id);
            }
          }
        } else {
          // Sent emails
          const res = await emailInboxApi.getSentEmails({
            search: appliedSearchQuery || undefined,
            mailbox: activeMailbox !== 'all' ? activeMailbox : undefined,
            category: activeCategory !== 'all' ? activeCategory : undefined,
            status: advancedFilters.statusFilter !== 'all' ? advancedFilters.statusFilter : undefined,
            view: viewFilter,
            sortBy,
            order: sortBy === 'oldest' ? 'asc' : 'desc',
            page: targetPage,
            pageSize,
          });

          if (res.data?.success && Array.isArray(res.data.emails)) {
            const list = res.data.emails;
            setEmailsList(list);

            // Harvest contacts into client cache (Zero network egress)
            try {
              const harvested: Array<{ email?: string; name?: string; role?: string }> = [];
              list.forEach((em: any) => {
                if (em.sender_email) {
                  harvested.push({ email: em.sender_email, name: em.sender_name, role: 'Contact' });
                }
                if (em.recipient_email) {
                  harvested.push({ email: em.recipient_email, role: 'Contact' });
                }
              });
              seedContactsFromList(harvested);
            } catch (_) {}

            const total = typeof res.data.total === 'number' ? res.data.total : (res.data.count ?? list.length);
            const tPages = typeof res.data.totalPages === 'number' ? res.data.totalPages : Math.max(1, Math.ceil(total / pageSize));

            setTotalCount(total);
            setTotalPages(tPages);
            setCurrentPage(targetPage);

            if (!selectedEmailId && list.length > 0) {
              setSelectedEmailId(list[0].id);
            }
          }
        }
      } catch (err: any) {
        console.warn('Failed to fetch emails:', err);
        setLoadError(err?.response?.data?.message || 'Unable to connect to email inbox service. Please retry.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [
      mailTab,
      activeMailbox,
      activeCategory,
      viewFilter,
      appliedSearchQuery,
      sortBy,
      pageSize,
      advancedFilters,
      selectedEmailId,
      onUnreadCountChange,
      fetchStorageUsage,
      scopedAssignedList,
    ]
  );

  // Trigger fetch when tab, filters, page, sort, or assigned mailboxes change
  useEffect(() => {
    fetchEmails(currentPage);
  }, [mailTab, activeSidebarView, viewFilter, appliedSearchQuery, sortBy, pageSize, currentPage, scopedAssignedList]);

  // Lazy Load Selected Email Full Detail
  useEffect(() => {
    if (!selectedEmailId) {
      setSelectedEmailDetail(null);
      return;
    }

    // Check memory cache first
    if (emailDetailCache[selectedEmailId]) {
      setSelectedEmailDetail(emailDetailCache[selectedEmailId]);
      return;
    }

    // Find in current lightweight list
    const currentListItem = emailsList.find((e) => e.id === selectedEmailId);
    if (currentListItem) {
      setSelectedEmailDetail(currentListItem);
    }

    // If sent email, fetch full detail on demand
    if (mailTab === 'sent') {
      setIsDetailLoading(true);
      emailApi
        .getHistoryById(selectedEmailId)
        .then((res: any) => {
          if (res.data?.success && res.data.data) {
            const historyItem = res.data.data;
            const detail: EmailMessageRecord = {
              id: historyItem.id,
              message_id: historyItem.messageId || historyItem.id,
              mailbox_email: historyItem.sender || 'contact@zenemoo.in',
              sender_name: 'Zenemoo',
              sender_email: historyItem.sender || 'contact@zenemoo.in',
              recipient_email: Array.isArray(historyItem.recipients) ? historyItem.recipients.join(', ') : String(historyItem.recipients || ''),
              to_emails: parseEmailTokens(historyItem.recipients),
              cc: parseEmailTokens(historyItem.cc),
              cc_emails: parseEmailTokens(historyItem.cc),
              bcc: parseEmailTokens(historyItem.bcc),
              bcc_emails: parseEmailTokens(historyItem.bcc),
              reply_to: historyItem.sender || 'contact@zenemoo.in',
              subject: historyItem.subject || '(No Subject)',
              body_html: historyItem.html || '',
              body_text: (historyItem.html || '').replace(/<[^>]+>/g, ' ').trim(),
              snippet: (historyItem.html || '').replace(/<[^>]+>/g, ' ').trim().substring(0, 160),
              category: 'general',
              is_read: true,
              is_starred: false,
              is_archived: false,
              is_trashed: false,
              received_at: historyItem.createdAt || new Date().toISOString(),
              sent_at: historyItem.createdAt || new Date().toISOString(),
              status: historyItem.status || 'sent',
              attachments: Array.isArray(historyItem.attachments_meta)
                ? historyItem.attachments_meta.map((a: any, idx: number) => ({
                    id: a.id || `att_${idx}`,
                    filename: a.filename || a.name || 'attachment',
                    contentType: a.contentType || a.type || 'application/octet-stream',
                    size: typeof a.size === 'number' ? a.size : 1024,
                  }))
                : [],
            };
            emailDetailCache[selectedEmailId] = detail;
            setSelectedEmailDetail(detail);
          }
        })
        .catch((err) => {
          console.warn('Failed to fetch sent email detail:', err);
        })
        .finally(() => {
          setIsDetailLoading(false);
        });
      return;
    }

    // Fetch complete detail on demand (includes body_html, body_text, raw_headers)
    setIsDetailLoading(true);
    emailInboxApi
      .getEmailById(selectedEmailId)
      .then((res) => {
        if (res.data?.success && res.data.email) {
          const detail = res.data.email;
          emailDetailCache[selectedEmailId] = detail;
          setSelectedEmailDetail(detail);

          // Update read state in list view
          setEmailsList((prev) =>
            prev.map((e) => (e.id === selectedEmailId ? { ...e, is_read: true } : e))
          );
        }
      })
      .catch((err) => {
        console.warn('Failed to fetch email detail:', err);
      })
      .finally(() => {
        setIsDetailLoading(false);
      });
  }, [selectedEmailId, mailTab, emailsList]);

  // Periodic Silent Background Sync (Every 30s)
  useEffect(() => {
    const timer = setInterval(() => {
      fetchEmails(currentPage, true);
    }, 30000);
    return () => clearInterval(timer);
  }, [fetchEmails, currentPage]);

  // Keyboard & outside-click accessibility: Close modals & popovers
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeRecipientPopover) setActiveRecipientPopover(null);
        if (isActionsMenuOpen) setIsActionsMenuOpen(false);
        if (isFullEmailModalOpen) setIsFullEmailModalOpen(false);
        if (previewAttachment) setPreviewAttachment(null);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setIsActionsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [activeRecipientPopover, isActionsMenuOpen, isFullEmailModalOpen, previewAttachment]);

  useEffect(() => {
    setActiveRecipientPopover(null);
    setIsActionsMenuOpen(false);
  }, [selectedEmailId, isFullEmailModalOpen]);

  // Parse structured To / CC / BCC recipients for clean collapsing & Reply All accuracy
  const extractHeaderFieldTokens = useCallback((rawHeaders: EmailMessageRecord['raw_headers'], key: 'to' | 'cc' | 'bcc') => {
    if (!rawHeaders) return [];
    if (typeof rawHeaders === 'object') {
      const val = (rawHeaders as Record<string, any>)[key] ?? (rawHeaders as Record<string, any>)[key.toUpperCase()];
      return parseEmailTokens(Array.isArray(val) ? val : typeof val === 'string' ? val : '');
    }
    if (typeof rawHeaders === 'string' && rawHeaders.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawHeaders);
        const val = parsed?.[key];
        return parseEmailTokens(Array.isArray(val) ? val : typeof val === 'string' ? val : '');
      } catch (_) {}
    }
    return [];
  }, []);

  const mergeUniqueAddresses = useCallback((...lists: string[][]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const list of lists) {
      for (const addr of list) {
        const clean = addr.trim().toLowerCase();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    }
    return out;
  }, []);

  const recipientList = useMemo(() => {
    if (!selectedEmailDetail) return [];
    return mergeUniqueAddresses(
      parseEmailTokens(selectedEmailDetail.to_emails),
      extractHeaderFieldTokens(selectedEmailDetail.raw_headers, 'to'),
      parseEmailTokens(selectedEmailDetail.recipient_email)
    );
  }, [selectedEmailDetail, extractHeaderFieldTokens, mergeUniqueAddresses]);

  const ccList = useMemo(() => {
    if (!selectedEmailDetail) return [];
    return mergeUniqueAddresses(
      parseEmailTokens(selectedEmailDetail.cc_emails),
      parseEmailTokens(selectedEmailDetail.cc),
      extractHeaderFieldTokens(selectedEmailDetail.raw_headers, 'cc')
    );
  }, [selectedEmailDetail, extractHeaderFieldTokens, mergeUniqueAddresses]);

  const bccList = useMemo(() => {
    if (!selectedEmailDetail) return [];
    return mergeUniqueAddresses(
      parseEmailTokens(selectedEmailDetail.bcc_emails),
      parseEmailTokens(selectedEmailDetail.bcc),
      extractHeaderFieldTokens(selectedEmailDetail.raw_headers, 'bcc')
    );
  }, [selectedEmailDetail, extractHeaderFieldTokens, mergeUniqueAddresses]);

  const renderRecipientRow = ({
    label,
    addresses,
    popoverKey,
    badgeColor = 'text-cyan-300',
    pillBg = 'bg-white/10 hover:bg-white/20 text-cyan-300',
  }: {
    label: string;
    addresses: string[];
    popoverKey: 'to' | 'cc' | 'bcc' | 'modal_to' | 'modal_cc' | 'modal_bcc';
    badgeColor?: string;
    pillBg?: string;
  }) => {
    const isOpen = activeRecipientPopover === popoverKey;
    return (
      <div className="text-[11px] text-slate-400 relative flex items-center gap-1.5 flex-wrap">
        <span className="text-slate-400 shrink-0">{label}:</span>
        {addresses.length > 0 ? (
          <>
            <span className={`${badgeColor} font-medium truncate max-w-[200px] sm:max-w-xs`}>
              {addresses[0]}
            </span>
            {addresses.length > 1 && (
              <div className="relative inline-block">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveRecipientPopover((prev) => (prev === popoverKey ? null : popoverKey));
                  }}
                  className={`px-1.5 py-0.5 rounded-md ${pillBg} text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors`}
                >
                  <span>+{addresses.length - 1} more</span>
                  <ChevronDown className={`w-2.5 h-2.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>

                {isOpen && (
                  <div className="absolute left-0 top-full mt-1.5 z-40 p-3 rounded-2xl bg-[#090d16] border border-white/20 shadow-2xl min-w-[260px] max-w-sm space-y-2 text-xs font-mono">
                    <div className="flex items-center justify-between pb-1.5 border-b border-white/10 text-slate-400 font-bold text-[10px]">
                      <span>{label} Recipients ({addresses.length})</span>
                      <button
                        type="button"
                        onClick={() => setActiveRecipientPopover(null)}
                        className="text-slate-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                      {addresses.map((rec, i) => (
                        <div key={i} className="text-slate-200 text-[11px] truncate flex items-center gap-2">
                          <span className={`${badgeColor} text-xs`}>•</span>
                          <span className="truncate">{rec}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <span className="text-cyan-300">{selectedEmailDetail?.recipient_email}</span>
        )}
      </div>
    );
  };

  // Handlers
  const handleSelectEmail = (email: EmailMessageRecord) => {
    setSelectedEmailId(email.id);
    setMobileNavState('detail');
    setIsTabletDetailOpen(true);
  };

  const handleToggleStar = async (e: React.MouseEvent, email: EmailMessageRecord) => {
    e.stopPropagation();
    const nextStarred = !email.is_starred;
    setEmailsList((prev) =>
      prev.map((item) => (item.id === email.id ? { ...item, is_starred: nextStarred } : item))
    );
    if (selectedEmailDetail?.id === email.id) {
      setSelectedEmailDetail({ ...selectedEmailDetail, is_starred: nextStarred });
    }
    try {
      await emailInboxApi.updateEmailState(email.id, { is_starred: nextStarred });
    } catch (_) {}
  };

  const handleToggleRead = async (email: EmailMessageRecord) => {
    const nextRead = !email.is_read;
    setEmailsList((prev) =>
      prev.map((item) => (item.id === email.id ? { ...item, is_read: nextRead } : item))
    );
    if (selectedEmailDetail?.id === email.id) {
      setSelectedEmailDetail({ ...selectedEmailDetail, is_read: nextRead });
    }
    setUnreadTotalCount((prev) => Math.max(0, prev + (nextRead ? -1 : 1)));
    try {
      await emailInboxApi.updateEmailState(email.id, { is_read: nextRead });
    } catch (_) {}
  };

  const handleArchive = async (email: EmailMessageRecord) => {
    setEmailsList((prev) => prev.filter((item) => item.id !== email.id));
    if (selectedEmailId === email.id) {
      const remaining = emailsList.filter((item) => item.id !== email.id);
      setSelectedEmailId(remaining[0]?.id || null);
    }
    addToast('Email Archived', `Archived email: ${email.subject}`, 'info');
    try {
      await emailInboxApi.updateEmailState(email.id, { is_archived: true });
    } catch (_) {}
  };

  const handleDelete = (email: EmailMessageRecord) => {
    showConfirm(
      'Move to Trash?',
      `Are you sure you want to move "${email.subject}" to Trash?`,
      async () => {
        setEmailsList((prev) => prev.filter((item) => item.id !== email.id));
        if (selectedEmailId === email.id) {
          const remaining = emailsList.filter((item) => item.id !== email.id);
          setSelectedEmailId(remaining[0]?.id || null);
        }
        addToast('Moved to Trash', `Email moved to Trash`, 'warning');
        try {
          await emailInboxApi.updateEmailState(email.id, { is_trashed: true });
        } catch (_) {}
      }
    );
  };

  const handleCopyBody = () => {
    if (!selectedEmailDetail) return;
    const norm = normalizeEmailBody(selectedEmailDetail.body_text, selectedEmailDetail.body_html);
    navigator.clipboard.writeText(norm.plainText);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
    addToast('Copied', 'Email text copied to clipboard', 'success');
  };

  const handleEmailBodyKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Scope Ctrl+A / Cmd+A to the email content box rather than selecting the entire Admin dashboard
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(e.currentTarget);
        selection.removeAllRanges();
        selection.addRange(range);
      }
    }
  };

  const handlePrintEmail = () => {
    if (!selectedEmailDetail) return;
    const printWindow = window.open('', '_blank');
    const norm = normalizeEmailBody(selectedEmailDetail.body_text, selectedEmailDetail.body_html);
    const subjectDisplay = decodeMimeHeader(selectedEmailDetail.subject) || '(No Subject)';
    const senderDisplay = decodeMimeHeader(selectedEmailDetail.sender_name) || selectedEmailDetail.sender_email;
    const dateStr = new Date(selectedEmailDetail.received_at).toLocaleString();

    const escapeHtmlSimple = (str: string) =>
      (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    if (!printWindow) {
      window.print();
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${escapeHtmlSimple(subjectDisplay)}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 28px; color: #1e293b; line-height: 1.6; }
            .header { border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 20px; }
            h1 { font-size: 20px; margin: 0 0 12px 0; color: #0f172a; }
            .meta { font-size: 13px; color: #64748b; margin-bottom: 4px; }
            .body { font-size: 14px; }
            img { max-width: 100%; height: auto; }
            table { width: 100%; border-collapse: collapse; }
          </style>
        </head>
        <body>
          <div class="header">
            <h1>${escapeHtmlSimple(subjectDisplay)}</h1>
            <div className="meta"><strong>From:</strong> ${escapeHtmlSimple(senderDisplay)} &lt;${escapeHtmlSimple(selectedEmailDetail.sender_email)}&gt;</div>
            <div class="meta"><strong>To:</strong> ${escapeHtmlSimple(recipientList.length > 0 ? recipientList.join(', ') : selectedEmailDetail.recipient_email)}</div>
            ${ccList.length > 0 ? `<div class="meta"><strong>CC:</strong> ${escapeHtmlSimple(ccList.join(', '))}</div>` : ''}
            ${bccList.length > 0 ? `<div class="meta"><strong>BCC:</strong> ${escapeHtmlSimple(bccList.join(', '))}</div>` : ''}
            <div class="meta"><strong>Date:</strong> ${dateStr}</div>
          </div>
          <div class="body">
            ${norm.isHtml && norm.sanitizedHtml ? norm.sanitizedHtml : `<div style="white-space: pre-wrap;">${escapeHtmlSimple(norm.plainText)}</div>`}
          </div>
          <script>
            window.onload = function() { window.print(); }
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  const handleOpenReply = (email?: EmailMessageRecord) => {
    const target = email || selectedEmailDetail;
    if (target) {
      setSelectedEmailId(target.id);
      setComposeMode('reply');
      setIsComposeOpen(true);
    }
  };

  const handleOpenReplyAll = (email?: EmailMessageRecord) => {
    const target = email || selectedEmailDetail;
    if (target) {
      setSelectedEmailId(target.id);
      setComposeMode('replyAll');
      setIsComposeOpen(true);
    }
  };

  const handleOpenForward = (email?: EmailMessageRecord) => {
    const target = email || selectedEmailDetail;
    if (target) {
      setSelectedEmailId(target.id);
      setComposeMode('forward');
      setIsComposeOpen(true);
    }
  };

  const handleSendSuccess = (sentRecord: EmailMessageRecord) => {
    if (mailTab === 'sent') {
      setEmailsList((prev) => [sentRecord, ...prev]);
    }
    fetchStorageUsage();
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearchQuery(searchQuery);
    setCurrentPage(1);
    if (mobileNavState === 'mailboxes') {
      setMobileNavState('list');
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setAppliedSearchQuery('');
    setCurrentPage(1);
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  // Robust Presentation-Layer Email Body Normalizer & Sanitizer
  const normalizedEmailData: NormalizedEmailBody | null = useMemo(() => {
    if (!selectedEmailDetail) return null;
    return normalizeEmailBody(selectedEmailDetail.body_text, selectedEmailDetail.body_html);
  }, [selectedEmailDetail?.body_html, selectedEmailDetail?.body_text]);

  return (
    <div className="space-y-2.5 max-w-full overflow-hidden">
      {/* TOP COMPACT HEADER: STORAGE & METRICS BAR */}
      <div className="glass-panel px-3.5 py-2.5 sm:px-4 sm:py-3 rounded-2xl border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 font-mono">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shrink-0">
            <Inbox className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="min-w-0 flex items-center gap-2 flex-wrap">
            <h3 className="text-xs sm:text-sm font-bold text-white font-display truncate">
              Zenemoo Email Inbox
            </h3>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold shrink-0">
              ● Live Sync
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isFullAdmin ? (
            <div className="px-2.5 py-1 rounded-xl bg-white/[0.03] border border-white/10 text-[11px] text-slate-300 flex items-center gap-1.5 min-h-[34px]">
              <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">
                Storage: <strong className="text-white">{storageStats.used_formatted}</strong> / {storageStats.max_formatted}
              </span>
            </div>
          ) : (
            <div className="px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 flex items-center gap-1.5 min-h-[34px]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">
                Scoped Access: <strong>{scopedAssignedList?.length || 0} Mailbox{scopedAssignedList?.length === 1 ? '' : 'es'}</strong>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => fetchEmails(currentPage, false)}
            disabled={isLoading || isRefreshing}
            className="px-3 py-1 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50 min-h-[34px]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {isFullAdmin && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 cursor-pointer transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
              title="Email Settings & Sender Registry"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* MAIN RESPONSIVE INBOX CONTAINER */}
      {/* Desktop (>= 1200px): 3 Columns (collapsible Folders + Focus Reader toggle for wide reading) */}
      {/* Tablet (768px-1199px): 2-Stage Navigation */}
      {/* Mobile (<= 767px): 1 Column Multi-State */}
      <div className="glass-panel rounded-2xl sm:rounded-3xl border border-white/10 overflow-x-hidden md:overflow-hidden flex flex-col md:flex-row md:h-[calc(100vh-145px)] md:min-h-[680px] relative">
        
        {/* ========================================================================= */}
        {/* COLUMN 1: SIDEBAR (Mailboxes, Folders, Views, Storage) */}
        {/* ========================================================================= */}
        <div
          className={`w-full md:w-52 lg:w-56 md:h-full md:min-h-0 border-r border-white/10 p-3.5 space-y-4 overflow-y-auto shrink-0 bg-[#070a11]/90 font-mono text-xs ${
            mobileNavState === 'mailboxes' ? 'block' : 'hidden'
          } ${
            isReaderFocused || isSidebarCollapsed
              ? 'md:hidden'
              : isTabletDetailOpen
              ? 'md:hidden lg:block'
              : 'md:block'
          }`}
        >
          {/* MOBILE HEADER FOR MAILBOXES VIEW */}
          <div className="flex md:hidden items-center justify-between pb-2 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Inbox className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-white text-sm">Email Inboxes</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavState('list')}
              className="px-2.5 py-1 rounded-xl bg-white/5 text-slate-300 text-xs font-bold"
            >
              View Messages &rarr;
            </button>
          </div>

          {/* COMPOSE BUTTON */}
          <button
            type="button"
            onClick={() => {
              setSelectedEmailId(null);
              setComposeMode('reply');
              setIsComposeOpen(true);
            }}
            className="w-full py-2.5 px-4 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-black font-bold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/20 transition-all min-h-[44px]"
          >
            <Send className="w-4 h-4" />
            <span>Compose Email</span>
          </button>

          {/* TAB SELECTOR: INCOMING VS SENT */}
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-white/[0.04] border border-white/10">
            <button
              type="button"
              onClick={() => {
                setMailTab('incoming');
                setCurrentPage(1);
                setMobileNavState('list');
              }}
              className={`flex-1 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all min-h-[38px] ${
                mailTab === 'incoming'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Inbox className="w-3.5 h-3.5" />
              <span>Inbox ({unreadTotalCount})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMailTab('sent');
                setCurrentPage(1);
                setMobileNavState('list');
              }}
              className={`flex-1 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all min-h-[38px] ${
                mailTab === 'sent'
                  ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Send className="w-3.5 h-3.5" />
              <span>Sent</span>
            </button>
          </div>

          {/* FOLDERS / VIEWS */}
          <div className="space-y-1">
            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block px-2">Folders</span>
            {[
              { id: 'all', label: 'All Mail', icon: Mail, badge: totalCount },
              { id: 'unread', label: 'Unread', icon: CheckCircle2, badge: unreadTotalCount },
              { id: 'starred', label: 'Starred', icon: Star },
              { id: 'archived', label: 'Archived', icon: Archive },
              ...(isFullAdmin ? [{ id: 'trash', label: 'Trash', icon: Trash2 }] : []),
            ].map((v) => {
              const Icon = v.icon;
              const isActive = viewFilter === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setViewFilter(v.id as any);
                    setCurrentPage(1);
                    setMobileNavState('list');
                  }}
                  className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-xs cursor-pointer transition-colors min-h-[40px] ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-300 font-bold border border-cyan-500/20'
                      : 'text-slate-400 hover:bg-white/[0.03] hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    <span>{v.label}</span>
                  </div>
                  {v.badge !== undefined && v.badge > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 text-[10px] font-bold">
                      {v.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* MAILBOX ACCOUNTS */}
          <div className="space-y-1 pt-2 border-t border-white/5">
            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block px-2">
              Mailboxes
            </span>
            {dynamicMailboxList.map((mb) => {
              const isActive = activeSidebarView.type === 'mailbox' && activeSidebarView.value === mb.email;
              return (
                <button
                  key={mb.email}
                  type="button"
                  onClick={() => {
                    setActiveSidebarView({ type: 'mailbox', value: mb.email });
                    setCurrentPage(1);
                    setMobileNavState('list');
                  }}
                  className={`w-full px-3 py-2 rounded-xl flex items-center justify-between text-xs cursor-pointer transition-colors min-h-[38px] ${
                    isActive
                      ? 'bg-white/10 text-white font-bold border border-white/15'
                      : 'text-slate-400 hover:bg-white/[0.03] hover:text-white'
                  }`}
                >
                  <span className="truncate">{mb.label}</span>
                </button>
              );
            })}
          </div>

          {/* LABELS & CATEGORIES */}
          <div className="space-y-1 pt-2 border-t border-white/5">
            <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider block px-2">Labels</span>
            {LABEL_LIST.map((lbl) => {
              const Icon = lbl.icon;
              const isActive = activeSidebarView.type === 'label' && activeSidebarView.value === lbl.id;
              return (
                <button
                  key={lbl.id}
                  type="button"
                  onClick={() => {
                    setActiveSidebarView({ type: 'label', value: lbl.id });
                    setCurrentPage(1);
                    setMobileNavState('list');
                  }}
                  className={`w-full px-3 py-2 rounded-xl flex items-center gap-2 text-xs cursor-pointer transition-colors min-h-[38px] ${
                    isActive
                      ? 'bg-white/10 text-white font-bold border border-white/15'
                      : 'text-slate-400 hover:bg-white/[0.03] hover:text-white'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${lbl.color}`} />
                  <span className="truncate">{lbl.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ========================================================================= */}
        {/* COLUMN 2: EMAIL LIST (Search, Sort, Paginated List, Bottom Pagination) */}
        {/* ========================================================================= */}
        <div
          className={`w-full md:w-72 xl:w-80 md:h-full md:min-h-0 border-r border-white/10 flex flex-col shrink-0 bg-[#090d16]/80 ${
            mobileNavState === 'list' ? 'flex' : 'hidden'
          } ${
            isReaderFocused
              ? 'md:hidden'
              : isTabletDetailOpen
              ? 'md:hidden lg:flex'
              : 'md:flex'
          }`}
        >
          {/* TOP CONTROLS & SEARCH BAR */}
          <div className="p-3 border-b border-white/10 space-y-2 bg-[#070a11]/60 font-mono text-xs">
            {/* MOBILE BACK TO MAILBOXES BUTTON */}
            <div className="flex md:hidden items-center justify-between pb-1">
              <button
                type="button"
                onClick={() => setMobileNavState('mailboxes')}
                className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 font-bold text-xs flex items-center gap-1.5 min-h-[36px]"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Mailboxes</span>
              </button>
              <span className="text-[11px] text-slate-400 font-bold">
                {activeMailbox === 'all' ? 'All Inboxes' : activeMailbox}
              </span>
            </div>

            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search emails, senders, or subjects..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-16 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white text-xs focus:outline-none focus:border-cyan-400 min-h-[38px]"
              />
              <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                {searchQuery && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="p-1 text-slate-400 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="submit"
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/20 text-cyan-300 text-[10px] font-bold hover:bg-cyan-500/30 cursor-pointer min-h-[26px]"
                >
                  Find
                </button>
              </div>
            </form>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <div className="flex items-center gap-1.5">
                <span>Sort:</span>
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as any);
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white cursor-pointer"
                >
                  <option value="newest" className="bg-[#090d16] text-white">Newest First</option>
                  <option value="oldest" className="bg-[#090d16] text-white">Oldest First</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <span>Rows:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    const newSize = Number(e.target.value);
                    setPageSize(newSize);
                    setCurrentPage(1);
                  }}
                  className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-white cursor-pointer"
                >
                  <option value={20} className="bg-[#090d16] text-white">20</option>
                  <option value={50} className="bg-[#090d16] text-white">50</option>
                  <option value={100} className="bg-[#090d16] text-white">100</option>
                </select>
              </div>
            </div>

            {totalCount > 0 && totalPages > 1 && (
              <div className="flex md:hidden items-center justify-between pt-1.5 border-t border-white/10 text-[11px] text-slate-400">
                <span className="truncate">
                  {((currentPage - 1) * pageSize) + 1}–{Math.min(currentPage * pageSize, totalCount)} of {totalCount}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage <= 1 || isLoading}
                    className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-30 cursor-pointer"
                    title="Previous Page"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-white font-bold px-1">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage >= totalPages || isLoading}
                    className="p-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-30 cursor-pointer"
                    title="Next Page"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* EMAIL LIST CONTENT */}
          <div className="md:flex-1 md:min-h-0 md:overflow-y-auto divide-y divide-white/5">
            {isLoading ? (
              // SKELETON LOADERS
              <div className="p-4 space-y-3">
                {[1, 2, 3, 4, 5].map((idx) => (
                  <div key={idx} className="p-3 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2 animate-pulse">
                    <div className="flex items-center justify-between">
                      <div className="h-3.5 bg-white/10 rounded w-28" />
                      <div className="h-2.5 bg-white/10 rounded w-12" />
                    </div>
                    <div className="h-3 bg-white/15 rounded w-3/4" />
                    <div className="h-2.5 bg-white/5 rounded w-5/6" />
                  </div>
                ))}
              </div>
            ) : loadError ? (
              <div className="p-8 text-center text-rose-400 space-y-3 font-mono text-xs">
                <AlertCircle className="w-8 h-8 mx-auto" />
                <p className="font-bold">{loadError}</p>
                <button
                  type="button"
                  onClick={() => fetchEmails(currentPage, false)}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-bold text-xs"
                >
                  Retry
                </button>
              </div>
            ) : emailsList.length === 0 ? (
              <div className="p-10 text-center text-slate-400 space-y-2 font-mono text-xs">
                <Mail className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="font-bold text-white">
                  {scopedAssignedList !== null && scopedAssignedList.length === 0
                    ? 'No Sender Emails Assigned'
                    : 'No Emails Found'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {scopedAssignedList !== null && scopedAssignedList.length === 0
                    ? 'Ask your Administrator to assign company email access for your account under User Access & RBAC or Authorized Administrators.'
                    : appliedSearchQuery || viewFilter !== 'all'
                    ? 'No messages match your search or filter.'
                    : 'This mailbox folder is currently clear.'}
                </p>
              </div>
            ) : (
              emailsList.map((email) => {
                const isSelected = selectedEmailId === email.id;
                const isSentFolder = mailTab === 'sent';
                let displayTitle = '';
                let additionalRecipientsCount = 0;
                let allRecipientsList: string[] = [];

                if (isSentFolder) {
                  allRecipientsList = parseEmailTokens(email.recipient_email);
                  if (allRecipientsList.length > 0) {
                    displayTitle = `To: ${allRecipientsList[0]}`;
                    additionalRecipientsCount = allRecipientsList.length - 1;
                  } else {
                    displayTitle = 'To: (No recipient)';
                  }
                } else {
                  displayTitle = decodeMimeHeader(email.sender_name) || email.sender_email;
                }

                const subjectDisplay = decodeMimeHeader(email.subject) || '(No Subject)';
                const hasAtts = email.attachments && email.attachments.length > 0;

                return (
                  <div
                    key={email.id}
                    onClick={() => handleSelectEmail(email)}
                    className={`p-3 sm:p-3.5 cursor-pointer transition-all min-h-[72px] ${
                      isSelected
                        ? 'bg-cyan-500/15 border-l-2 border-cyan-400'
                        : 'hover:bg-white/[0.03]'
                    } ${!email.is_read ? 'bg-white/[0.02]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs mb-1">
                      <div
                        className="flex items-center gap-1.5 min-w-0"
                        title={isSentFolder && allRecipientsList.length > 0 ? allRecipientsList.map((r) => `To: ${r}`).join('\n') : undefined}
                      >
                        <button
                          type="button"
                          onClick={(e) => handleToggleStar(e, email)}
                          className="text-slate-400 hover:text-amber-400 cursor-pointer shrink-0 p-1 -m-1"
                        >
                          <Star className={`w-3.5 h-3.5 ${email.is_starred ? 'text-amber-400 fill-amber-400' : ''}`} />
                        </button>
                        <span
                          className={`truncate text-xs ${
                            !email.is_read ? 'font-bold text-white' : 'font-medium text-slate-300'
                          }`}
                        >
                          {displayTitle}
                        </span>
                        {isSentFolder && additionalRecipientsCount > 0 && (
                          <span
                            className="text-[10px] px-1.5 py-0.2 rounded-md bg-cyan-500/15 text-cyan-300 font-mono font-semibold shrink-0 border border-cyan-500/30"
                            title={allRecipientsList.join(', ')}
                          >
                            +{additionalRecipientsCount}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                        {new Date(email.received_at).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>

                    <p
                      className={`text-xs truncate mb-1 ${
                        !email.is_read ? 'font-bold text-white' : 'text-slate-300'
                      }`}
                    >
                      {subjectDisplay}
                    </p>

                    <p className="text-[11px] text-slate-400 truncate line-clamp-1">
                      {extractCleanSnippet(email.snippet || email.body_text || email.body_html || '')}
                    </p>

                    <div className="flex items-center gap-2 mt-2 font-mono text-[10px]">
                      <span className="px-1.5 py-0.5 rounded bg-white/5 text-slate-400 border border-white/10">
                        {email.category || 'general'}
                      </span>
                      {hasAtts && (
                        <span className="flex items-center gap-1 text-slate-400">
                          <Paperclip className="w-3 h-3 text-cyan-400" />
                          <span>{email.attachments!.length}</span>
                        </span>
                      )}
                      {!email.is_read && (
                        <span className="w-2 h-2 rounded-full bg-cyan-400 ml-auto" />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* BOTTOM PAGINATION BAR */}
          {totalCount > 0 && (
            <div className="p-3 border-t border-white/10 bg-[#070a11] flex items-center justify-between font-mono text-xs text-slate-400 min-h-[46px]">
              <span className="text-[11px] truncate">
                Showing {((currentPage - 1) * pageSize) + 1}–{Math.min(currentPage * pageSize, totalCount)} of {totalCount}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1 || isLoading}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
                  title="Previous Page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                <span className="px-2 text-white font-bold text-[11px]">
                  {currentPage} / {totalPages}
                </span>

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages || isLoading}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center"
                  title="Next Page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* COLUMN 3: EMAIL DETAIL VIEW */}
        {/* Mobile: visible when mobileNavState === 'detail' */}
        {/* Tablet: visible when isTabletDetailOpen */}
        {/* Desktop: always visible */}
        {/* ========================================================================= */}
        <div
          className={`flex-1 flex flex-col bg-[#0b0f19] md:h-full md:min-h-0 md:overflow-hidden ${
            mobileNavState === 'detail' ? 'flex' : 'hidden'
          } ${isTabletDetailOpen ? 'md:flex' : 'md:hidden lg:flex'}`}
        >
          {selectedEmailDetail ? (
            <>
              {/* SINGLE CLEAN TOOLBAR (No horizontal scroll — Copy outside + Menu dropdown for extra actions) */}
              <div className="px-3 py-2 sm:px-4 border-b border-white/10 bg-[#070a11]/95 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 font-mono text-xs shrink-0 relative z-20">
                <div className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap min-w-0">
                  {/* MOBILE & TABLET BACK BUTTON */}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavState('list');
                      setIsTabletDetailOpen(false);
                      setIsReaderFocused(false);
                    }}
                    className="lg:hidden px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 font-bold flex items-center gap-1 min-h-[34px] shrink-0"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span className="text-xs">Back</span>
                  </button>

                  {/* DESKTOP SIDEBAR COLLAPSE & WIDE READER ICON TOGGLES */}
                  <button
                    type="button"
                    onClick={() => {
                      if (isReaderFocused) {
                        setIsReaderFocused(false);
                      } else {
                        setIsSidebarCollapsed((prev) => !prev);
                      }
                    }}
                    className="hidden lg:inline-flex items-center justify-center p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border border-white/10 cursor-pointer transition-colors min-h-[34px] min-w-[34px] shrink-0"
                    title={isSidebarCollapsed || isReaderFocused ? 'Show Folders Sidebar' : 'Hide Folders Sidebar'}
                  >
                    {isSidebarCollapsed || isReaderFocused ? (
                      <PanelLeftOpen className="w-3.5 h-3.5 text-cyan-400" />
                    ) : (
                      <PanelLeftClose className="w-3.5 h-3.5 text-slate-300" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsReaderFocused((prev) => !prev)}
                    className={`hidden md:inline-flex items-center justify-center p-2 rounded-xl border cursor-pointer transition-colors min-h-[34px] min-w-[34px] shrink-0 ${
                      isReaderFocused
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white border-white/10'
                    }`}
                    title={isReaderFocused ? 'Exit Wide Reading Mode' : 'Wide Reading Mode'}
                  >
                    {isReaderFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5 text-cyan-400" />}
                  </button>

                  <div className="w-[1px] h-5 bg-white/10 hidden md:block mx-0.5 shrink-0" />

                  <button
                    type="button"
                    onClick={() => handleOpenReply()}
                    className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-cyan-500/10 transition-all min-h-[34px] whitespace-nowrap shrink-0"
                  >
                    <Reply className="w-3.5 h-3.5" />
                    <span>Reply</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenReplyAll()}
                    className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 font-bold flex items-center gap-1.5 cursor-pointer transition-all min-h-[34px] whitespace-nowrap shrink-0"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Reply All</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenForward()}
                    className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 font-bold flex items-center gap-1.5 cursor-pointer transition-all min-h-[34px] whitespace-nowrap shrink-0"
                  >
                    <Forward className="w-3.5 h-3.5" />
                    <span>Forward</span>
                  </button>
                </div>

                {/* OUTSIDE COPY BUTTON + MORE ACTIONS MENU DROPDOWN */}
                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  <button
                    type="button"
                    onClick={handleCopyBody}
                    className={`px-2.5 py-1.5 rounded-xl border transition-colors min-h-[34px] flex items-center gap-1.5 cursor-pointer font-bold text-[11px] shrink-0 ${
                      isCopied
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
                    }`}
                    title="Copy Email Body"
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
                    <span className="hidden sm:inline">{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>

                  <div className="relative" ref={actionsMenuRef}>
                    <button
                      type="button"
                      onClick={() => setIsActionsMenuOpen((prev) => !prev)}
                      className={`p-2 rounded-xl border transition-colors min-h-[34px] min-w-[34px] flex items-center justify-center cursor-pointer ${
                        isActionsMenuOpen
                          ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                          : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300 hover:text-white'
                      }`}
                      title="More Email Actions"
                      aria-expanded={isActionsMenuOpen}
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {isActionsMenuOpen && (
                      <div className="absolute right-0 top-full mt-1.5 z-50 w-52 p-1.5 rounded-2xl bg-[#090d16] border border-white/15 shadow-2xl space-y-0.5 text-xs font-mono">
                        <button
                          type="button"
                          onClick={() => {
                            setIsActionsMenuOpen(false);
                            setIsFullEmailModalOpen(true);
                          }}
                          className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-cyan-300 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span>View Full Email</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsActionsMenuOpen(false);
                            handlePrintEmail();
                          }}
                          className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-slate-200 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                        >
                          <Printer className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>Print Email</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsActionsMenuOpen(false);
                            handleToggleRead(selectedEmailDetail);
                          }}
                          className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-slate-200 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                        >
                          <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{selectedEmailDetail.is_read ? 'Mark as Unread' : 'Mark as Read'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setIsActionsMenuOpen(false);
                            handleArchive(selectedEmailDetail);
                          }}
                          className="w-full px-3 py-2 rounded-xl hover:bg-white/10 text-slate-200 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                        >
                          <Archive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>Archive Email</span>
                        </button>

                        {isFullAdmin && (
                          <>
                            <div className="my-1 border-t border-white/10" />
                            <button
                              type="button"
                              onClick={() => {
                                setIsActionsMenuOpen(false);
                                handleDelete(selectedEmailDetail);
                              }}
                              className="w-full px-3 py-2 rounded-xl hover:bg-rose-500/15 text-rose-400 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Delete Email</span>
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* UNIFIED SCROLLABLE READING WORKSPACE (Metadata + Attachments + Body scroll cleanly together) */}
              <div className="min-h-[420px] md:min-h-0 md:flex-1 md:overflow-y-auto flex flex-col">
                {/* COMPACT EMAIL SENDER & METADATA HEADER */}
                <div className="px-3.5 py-3 sm:px-5 sm:py-3.5 border-b border-white/10 space-y-2.5 bg-[#080c16]/60 shrink-0">
                  <h2 className="text-sm sm:text-base font-bold text-white font-display break-words">
                    {decodeMimeHeader(selectedEmailDetail.subject) || '(No Subject)'}
                  </h2>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-cyan-500 to-purple-600 flex items-center justify-center text-white font-bold text-xs shadow-md shrink-0">
                        {(selectedEmailDetail.sender_name || selectedEmailDetail.sender_email || 'Z')[0].toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <strong className="text-white text-xs sm:text-sm truncate">
                            {decodeMimeHeader(selectedEmailDetail.sender_name) || selectedEmailDetail.sender_email}
                          </strong>
                          <span className="text-slate-400 text-[11px] truncate">&lt;{selectedEmailDetail.sender_email}&gt;</span>
                        </div>

                        {/* RECIPIENT / CC / BCC COMPACT COLLAPSED DISPLAY */}
                        <div className="mt-0.5 space-y-0.5">
                          {renderRecipientRow({
                            label: 'To',
                            addresses: recipientList,
                            popoverKey: 'to',
                            badgeColor: 'text-cyan-300',
                            pillBg: 'bg-white/10 hover:bg-white/20 text-cyan-300',
                          })}
                          {ccList.length > 0 &&
                            renderRecipientRow({
                              label: 'CC',
                              addresses: ccList,
                              popoverKey: 'cc',
                              badgeColor: 'text-indigo-300',
                              pillBg: 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300',
                            })}
                          {bccList.length > 0 &&
                            renderRecipientRow({
                              label: 'BCC',
                              addresses: bccList,
                              popoverKey: 'bcc',
                              badgeColor: 'text-amber-300',
                              pillBg: 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300',
                            })}
                        </div>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-400 sm:text-right shrink-0">
                      <div>{new Date(selectedEmailDetail.received_at).toLocaleString()}</div>
                      <div className="flex items-center gap-1.5 text-[10px] text-emerald-400 pt-0.5 sm:justify-end">
                        <ShieldCheck className="w-3 h-3" />
                        <span>SPF: {selectedEmailDetail.auth_results?.spf || 'pass'}</span>
                        <span>&bull;</span>
                        <span>DKIM: {selectedEmailDetail.auth_results?.dkim || 'pass'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ATTACHMENTS LIST BAR */}
                {selectedEmailDetail.attachments && selectedEmailDetail.attachments.length > 0 && (
                  <div className="px-3.5 py-2.5 sm:px-5 bg-white/[0.02] border-b border-white/10 font-mono text-xs space-y-2 shrink-0">
                    <span className="text-slate-400 font-bold flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-cyan-400" />
                      <span>Attachments ({selectedEmailDetail.attachments.length})</span>
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {selectedEmailDetail.attachments.map((att) => {
                        const attFilename = att.filename || (att as any).name || '';
                        const lowerName = attFilename.toLowerCase();
                        const lowerType = (att.contentType || (att as any).type || '').toLowerCase();
                        const isPreviewable =
                          lowerType.includes('pdf') ||
                          lowerType.includes('image') ||
                          lowerType.includes('text') ||
                          lowerType.includes('json') ||
                          lowerType.includes('csv') ||
                          ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'txt', 'csv', 'json', 'log', 'xml', 'md'].some((ext) =>
                            lowerName.endsWith('.' + ext)
                          );

                        const isDownloading = activeDownloadingId === (att.id || att.filename);
                        const isPreviewing = activePreviewingId === (att.id || att.filename);

                        return (
                          <div
                            key={att.id || att.filename}
                            className="p-2 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-2 hover:border-cyan-500/30 transition-all min-h-[44px]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {getAttachmentIcon(att.contentType, att.filename)}
                              <div className="min-w-0">
                                <p className="text-white truncate font-medium text-[11px]">{att.filename}</p>
                                <p className="text-[10px] text-slate-500">{formatFileSize(att.size)}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {isPreviewable && (
                                <button
                                  type="button"
                                  disabled={isPreviewing}
                                  onClick={() => handlePreviewAttachment(selectedEmailDetail.id, att)}
                                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-cyan-400 hover:text-cyan-300 min-h-[30px] min-w-[30px] flex items-center justify-center cursor-pointer disabled:opacity-50"
                                  title="Preview Attachment"
                                >
                                  {isPreviewing ? (
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isDownloading}
                                onClick={(e) => handleDownloadAttachment(selectedEmailDetail.id, att, e)}
                                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white min-h-[30px] min-w-[30px] flex items-center justify-center cursor-pointer disabled:opacity-50"
                                title="Download Attachment"
                              >
                                {isDownloading ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* ROOMY EDGE-TO-EDGE EMAIL BODY SHEET (No dead banner or double margins) */}
                <div className="flex-1 p-2.5 sm:p-4 font-sans leading-relaxed bg-[#080c16]/25">
                  <style>{EMAIL_RENDERER_STYLES}</style>
                  {isDetailLoading ? (
                    <div className="p-12 text-center text-slate-400 font-mono text-xs space-y-2">
                      <Loader2 className="w-6 h-6 text-cyan-400 animate-spin mx-auto" />
                      <p>Loading complete email content...</p>
                    </div>
                  ) : (
                    <div
                      tabIndex={0}
                      onKeyDown={handleEmailBodyKeyDown}
                      className="rounded-xl sm:rounded-2xl bg-white text-slate-800 border border-slate-200/80 shadow-md p-4 sm:p-6 min-h-[260px] select-text cursor-text selection:bg-sky-200 selection:text-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
                    >
                      {normalizedEmailData?.isHtml && normalizedEmailData.sanitizedHtml ? (
                        <div
                          className="zenemoo-email-renderer max-w-full overflow-x-auto text-sm leading-relaxed select-text cursor-text"
                          dangerouslySetInnerHTML={{ __html: normalizedEmailData.sanitizedHtml }}
                        />
                      ) : (
                        <div className="whitespace-pre-wrap font-sans text-slate-800 text-sm leading-relaxed [overflow-wrap:anywhere] [word-break:break-word] select-text cursor-text selection:bg-sky-200 selection:text-slate-900">
                          {normalizedEmailData?.plainText || selectedEmailDetail.snippet}
                        </div>
                      )}
                    </div>
                  )}

                  {/* INLINE QUICK REPLY BAR AT END OF MESSAGE (Does not consume fixed vertical viewport space) */}
                  <div className="pt-3 flex items-center gap-2 font-mono text-xs flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleOpenReply()}
                      className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold flex items-center gap-1.5 cursor-pointer shadow-lg shadow-cyan-500/10"
                    >
                      <Reply className="w-3.5 h-3.5" />
                      <span>Reply</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenReplyAll()}
                      className="px-3.5 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>Reply All</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenForward()}
                      className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Forward className="w-3.5 h-3.5" />
                      <span>Forward</span>
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 font-mono text-xs space-y-2">
              <Inbox className="w-10 h-10 text-slate-600" />
              <p className="text-white font-bold">Select an email to view</p>
              <p className="text-slate-500 text-[11px]">Messages are securely synced from Cloudflare &amp; Brevo.</p>
            </div>
          )}
        </div>
      </div>

      {/* FULL-SCREEN / LARGE MODAL EMAIL READER */}
      {isFullEmailModalOpen && selectedEmailDetail && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/85 backdrop-blur-md p-0 sm:p-4 lg:p-6 animate-fade-in">
          <div className="bg-[#090d16] border border-white/15 w-full h-full sm:h-[92vh] sm:max-w-5xl sm:rounded-3xl overflow-hidden shadow-2xl flex flex-col">
            {/* MODAL HEADER & TOOLBAR */}
            <div className="p-3.5 sm:p-5 bg-[#070a11] border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-mono text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 flex items-center justify-center font-bold shrink-0">
                  {(selectedEmailDetail.sender_name || selectedEmailDetail.sender_email || 'Z')[0].toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-white font-bold text-sm truncate font-display">
                    {decodeMimeHeader(selectedEmailDetail.subject) || '(No Subject)'}
                  </h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    {decodeMimeHeader(selectedEmailDetail.sender_name) || selectedEmailDetail.sender_email} &lt;{selectedEmailDetail.sender_email}&gt;
                  </p>
                </div>
              </div>

              {/* ACTION TOOLBAR */}
              <div className="flex items-center gap-1.5 flex-wrap self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => handleOpenReply()}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold flex items-center gap-1.5 text-xs cursor-pointer min-h-[36px]"
                >
                  <Reply className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reply</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenReplyAll()}
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/30 font-bold flex items-center gap-1.5 text-xs cursor-pointer min-h-[36px]"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Reply All</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenForward()}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 font-bold flex items-center gap-1.5 text-xs cursor-pointer min-h-[36px]"
                >
                  <Forward className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Forward</span>
                </button>
                <button
                  type="button"
                  onClick={() => handlePrintEmail()}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
                  title="Print Email"
                >
                  <Printer className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullEmailModalOpen(false)}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white border border-white/15 transition-colors min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer ml-1"
                  title="Close Full Reader (Esc)"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* METADATA BAR */}
            <div className="px-4 sm:px-6 py-3 bg-[#080c16]/80 border-b border-white/10 font-mono text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2 shrink-0">
              <div className="space-y-1">
                {renderRecipientRow({
                  label: 'To',
                  addresses: recipientList,
                  popoverKey: 'modal_to',
                  badgeColor: 'text-cyan-300',
                  pillBg: 'bg-white/10 hover:bg-white/20 text-cyan-300',
                })}
                {ccList.length > 0 &&
                  renderRecipientRow({
                    label: 'CC',
                    addresses: ccList,
                    popoverKey: 'modal_cc',
                    badgeColor: 'text-indigo-300',
                    pillBg: 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300',
                  })}
                {bccList.length > 0 &&
                  renderRecipientRow({
                    label: 'BCC',
                    addresses: bccList,
                    popoverKey: 'modal_bcc',
                    badgeColor: 'text-amber-300',
                    pillBg: 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-300',
                  })}
              </div>

              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span>{new Date(selectedEmailDetail.received_at).toLocaleString()}</span>
                <span className="text-emerald-400 flex items-center gap-1 text-[10px]">
                  <ShieldCheck className="w-3 h-3" />
                  SPF: {selectedEmailDetail.auth_results?.spf || 'pass'} • DKIM: {selectedEmailDetail.auth_results?.dkim || 'pass'}
                </span>
              </div>
            </div>

            {/* ATTACHMENTS STRIP IN MODAL (IF ANY) */}
            {selectedEmailDetail.attachments && selectedEmailDetail.attachments.length > 0 && (
              <div className="px-4 sm:px-6 py-2.5 bg-white/[0.02] border-b border-white/10 font-mono text-xs flex items-center gap-2 overflow-x-auto shrink-0">
                <Paperclip className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="text-slate-400 font-bold shrink-0">Attachments:</span>
                <div className="flex items-center gap-2">
                  {selectedEmailDetail.attachments.map((att) => {
                    const isDownloading = activeDownloadingId === (att.id || att.filename);
                    const attFilename = att.filename || (att as any).name || '';
                    const lowerName = attFilename.toLowerCase();
                    const lowerType = (att.contentType || (att as any).type || '').toLowerCase();
                    const isPreviewable =
                      lowerType.includes('pdf') ||
                      lowerType.includes('image') ||
                      lowerType.includes('text') ||
                      lowerType.includes('json') ||
                      lowerType.includes('csv') ||
                      ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'txt', 'csv', 'json', 'log', 'xml', 'md'].some((ext) =>
                        lowerName.endsWith('.' + ext)
                      );

                    return (
                      <div
                        key={att.id || att.filename}
                        className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white text-[11px] flex items-center gap-2 shrink-0"
                      >
                        {getAttachmentIcon(att.contentType, att.filename)}
                        <span className="truncate max-w-[140px]">{att.filename}</span>
                        {isPreviewable && (
                          <button
                            type="button"
                            onClick={() => handlePreviewAttachment(selectedEmailDetail.id, att)}
                            className="p-0.5 text-cyan-400 hover:text-cyan-300 cursor-pointer transition-colors"
                            title="Preview Attachment"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={(e) => handleDownloadAttachment(selectedEmailDetail.id, att, e)}
                          className="p-0.5 text-slate-400 hover:text-white cursor-pointer transition-colors disabled:opacity-50"
                          title="Download Attachment"
                        >
                          {isDownloading ? (
                            <RefreshCw className="w-3 h-3 text-cyan-400 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* FULL EMAIL SCROLLABLE BODY */}
            <div className="flex-1 p-4 sm:p-8 overflow-y-auto bg-[#080c16]/40 font-sans leading-relaxed">
              <style>{EMAIL_RENDERER_STYLES}</style>
              <div
                tabIndex={0}
                onKeyDown={handleEmailBodyKeyDown}
                className="max-w-4xl mx-auto w-full rounded-2xl bg-white text-slate-800 border border-slate-200/80 shadow-xl p-5 sm:p-8 select-text cursor-text selection:bg-sky-200 selection:text-slate-900 focus:outline-none focus:ring-2 focus:ring-cyan-500/40"
              >
                {normalizedEmailData?.isHtml && normalizedEmailData.sanitizedHtml ? (
                  <div
                    className="zenemoo-email-renderer w-full overflow-x-auto text-sm sm:text-base leading-relaxed select-text cursor-text"
                    dangerouslySetInnerHTML={{ __html: normalizedEmailData.sanitizedHtml }}
                  />
                ) : (
                  <div className="w-full whitespace-pre-wrap font-sans text-slate-800 text-sm sm:text-base leading-relaxed [overflow-wrap:anywhere] [word-break:break-word] select-text cursor-text selection:bg-sky-200 selection:text-slate-900">
                    {normalizedEmailData?.plainText || selectedEmailDetail.snippet}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EMAIL COMPOSE MODAL */}
      {isComposeOpen && (
        <EmailComposeModal
          isOpen={isComposeOpen}
          onClose={() => setIsComposeOpen(false)}
          mode={composeMode}
          originalEmail={selectedEmailDetail || undefined}
          onSendSuccess={handleSendSuccess}
          addToast={addToast}
          userProfile={userProfile}
        />
      )}

      {/* ATTACHMENT PREVIEW MODAL */}
      {previewAttachment && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 backdrop-blur-md p-3 sm:p-4 animate-fade-in">
          <div className="bg-[#0b0f19] border border-white/15 w-full max-w-5xl rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
            {/* Header */}
            <div className="p-3.5 sm:p-4 bg-[#070a11] border-b border-white/10 flex items-center justify-between font-mono text-xs">
              <div className="flex items-center gap-2 text-white font-bold truncate">
                <Eye className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="truncate">{previewAttachment.attachment.filename}</span>
                <span className="text-slate-500 font-normal shrink-0">
                  ({formatFileSize(previewAttachment.attachment.size)})
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {previewBlobUrl && (
                  <a
                    href={previewBlobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-slate-300 hover:text-white text-xs font-mono font-medium cursor-pointer transition-all flex items-center gap-1.5 min-h-[36px]"
                    title="Open in new window / tab"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
                    <span className="hidden sm:inline">Open in Tab</span>
                  </a>
                )}

                <button
                  type="button"
                  disabled={activeDownloadingId === (previewAttachment.attachment.id || previewAttachment.attachment.filename)}
                  onClick={(e) => handleDownloadAttachment(previewAttachment.emailId, previewAttachment.attachment, e)}
                  className="px-3.5 py-1.5 rounded-xl bg-cyan-500/20 text-cyan-300 font-bold flex items-center gap-1.5 text-xs hover:bg-cyan-500/30 min-h-[36px] cursor-pointer transition-all disabled:opacity-50"
                >
                  {activeDownloadingId === (previewAttachment.attachment.id || previewAttachment.attachment.filename) ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>Download</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPreviewAttachment(null);
                    setPreviewBlobUrl(null);
                    setPreviewError(null);
                    setPreviewTextContent(null);
                  }}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer transition-all"
                  title="Close Preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-black/40 min-h-[350px] sm:min-h-[500px]">
              {isPreviewLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                  <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white">Loading encrypted attachment...</p>
                    <p className="text-xs font-mono text-slate-400">Decrypting authorized file from server</p>
                  </div>
                </div>
              ) : previewError ? (
                <div className="p-8 text-center max-w-md space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center mx-auto">
                    <AlertCircle className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-base font-bold text-white">Unable to load preview</h4>
                    <p className="text-xs font-mono text-red-300">{previewError}</p>
                  </div>
                  <div className="flex items-center justify-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => handlePreviewAttachment(previewAttachment.emailId, previewAttachment.attachment)}
                      className="px-4 py-2 rounded-xl bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 text-xs font-mono font-bold cursor-pointer transition-all flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleDownloadAttachment(previewAttachment.emailId, previewAttachment.attachment, e)}
                      className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 text-slate-300 text-xs font-mono cursor-pointer transition-all flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                </div>
              ) : previewBlobUrl ? (
                (() => {
                  const targetFilename = previewAttachment.attachment.filename || (previewAttachment.attachment as any).name || 'document';
                  const lowerName = targetFilename.toLowerCase();
                  const effectiveType = (previewContentType || previewAttachment.attachment.contentType || '').toLowerCase();

                  const isPdf = effectiveType.includes('pdf') || lowerName.endsWith('.pdf');
                  const isImage =
                    effectiveType.includes('image') ||
                    ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico'].some((ext) => lowerName.endsWith('.' + ext));
                  const isText =
                    previewTextContent !== null ||
                    effectiveType.includes('text') ||
                    effectiveType.includes('json') ||
                    effectiveType.includes('csv') ||
                    ['txt', 'json', 'csv', 'log', 'xml', 'md'].some((ext) => lowerName.endsWith('.' + ext));

                  if (isPdf) {
                    return (
                      <div className="w-full h-[75vh] flex flex-col rounded-2xl border border-white/10 bg-[#0c101d] overflow-hidden shadow-2xl">
                        <object
                          data={previewBlobUrl}
                          type="application/pdf"
                          className="w-full flex-1 border-0 rounded-2xl bg-[#0c101d]"
                        >
                          <iframe
                            src={previewBlobUrl}
                            title={targetFilename}
                            className="w-full h-full border-0"
                          >
                            <div className="p-8 text-center space-y-4 flex flex-col items-center justify-center h-full">
                              <FileText className="w-12 h-12 text-rose-400" />
                              <div className="space-y-1">
                                <h4 className="text-base font-bold text-white">{targetFilename}</h4>
                                <p className="text-xs text-slate-400">
                                  Your browser does not support embedding PDF files inline in this view.
                                </p>
                              </div>
                              <div className="flex items-center gap-3">
                                <a
                                  href={previewBlobUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs hover:bg-cyan-400 transition-all flex items-center gap-1.5"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>Open PDF in Tab</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={(e) => handleDownloadAttachment(previewAttachment.emailId, previewAttachment.attachment, e)}
                                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold text-xs transition-all flex items-center gap-1.5"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>Download PDF</span>
                                </button>
                              </div>
                            </div>
                          </iframe>
                        </object>
                      </div>
                    );
                  }

                  if (isImage) {
                    return (
                      <div className="max-w-full max-h-[75vh] flex items-center justify-center p-2">
                        <img
                          src={previewBlobUrl}
                          alt={targetFilename}
                          className="max-w-full max-h-[70vh] object-contain rounded-2xl shadow-2xl border border-white/10"
                        />
                      </div>
                    );
                  }

                  if (isText && previewTextContent !== null) {
                    return (
                      <div className="w-full h-[75vh] rounded-2xl border border-white/10 bg-[#070a11] p-4 overflow-auto font-mono text-xs text-slate-200 whitespace-pre-wrap select-text leading-relaxed">
                        {previewTextContent}
                      </div>
                    );
                  }

                  return (
                    <div className="p-8 text-center max-w-sm space-y-4">
                      {getAttachmentIcon(previewAttachment.attachment.contentType, targetFilename)}
                      <div className="space-y-1">
                        <p className="text-sm font-bold text-white truncate">{targetFilename}</p>
                        <p className="text-xs font-mono text-slate-400">
                          {formatFileSize(previewAttachment.attachment.size)} &bull; {previewAttachment.attachment.contentType || 'Binary Document'}
                        </p>
                      </div>
                      <p className="text-xs text-slate-400">
                        Direct browser preview is not supported for this file type. Click download to view the file locally.
                      </p>
                      <button
                        type="button"
                        onClick={(e) => handleDownloadAttachment(previewAttachment.emailId, previewAttachment.attachment, e)}
                        className="w-full py-2.5 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs cursor-pointer hover:bg-cyan-400 transition-all flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download {targetFilename}</span>
                      </button>
                    </div>
                  );
                })()
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS MODAL */}
      {isSettingsOpen && isFullAdmin && (
        <AdminEmailSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          addToast={addToast}
          onAddressesChanged={(updatedList) => setCompanySenders(updatedList)}
        />
      )}
    </div>
  );
};

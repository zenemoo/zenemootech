import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  X,
  Send,
  CornerUpLeft,
  Forward as ForwardIcon,
  ChevronDown,
  Paperclip,
  Loader2,
  AlertCircle,
  FileText,
  Trash2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  Quote,
  Link2,
  Unlink,
  RotateCcw,
  RotateCw,
  RemoveFormatting,
  Heading1,
  Heading2,
  Heading3,
  Check,
  Users,
  Eye,
  Download,
  Info,
  Clock,
  Calendar,
} from 'lucide-react';
import { emailApi, emailInboxApi, scheduledEmailApi } from '../services/api';
import { UndoSendCountdownModal, UndoSendExecuteResult } from './UndoSendCountdownModal';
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
import { EmailMessageRecord } from './AdminEmailInboxTab';
import {
  decodeMimeHeader,
  normalizeMojibake,
  normalizeEmailBody,
  formatReplySubject,
  formatForwardSubject,
  getSignatureForSender,
  SIGNATURE_PRESETS,
  parseEmailTokens,
  isValidEmail,
  htmlToPlainText,
} from '../utils/emailEncodingHelper';
import {
  searchContacts,
  recordRecentRecipient,
  RecentContact,
} from '../utils/recentContactsService';
import { EmailRecipientAutocompleteDropdown } from './EmailRecipientAutocompleteDropdown';

const VERIFIED_SENDERS = [
  { email: 'contact@zenemoo.in', label: 'Zenemoo Business Team (contact@zenemoo.in)' },
  { email: 'support@zenemoo.in', label: 'Zenemoo Customer Support (support@zenemoo.in)' },
  { email: 'info@zenemoo.in', label: 'Zenemoo Information Desk (info@zenemoo.in)' },
  { email: 'prem@zenemoo.in', label: 'Prem Founder (prem@zenemoo.in)' },
  { email: 'hemanta@zenemoo.in', label: 'Hemanta Kumar Sahu (hemanta@zenemoo.in)' },
  { email: 'sangita@zenemoo.in', label: 'Sangita HR (sangita@zenemoo.in)' },
  { email: 'noreply@zenemoo.in', label: 'Zenemoo System (noreply@zenemoo.in)' },
];

export function isZenemooMailbox(email: string): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return VERIFIED_SENDERS.some((s) => s.email.toLowerCase() === clean) || clean.endsWith('@zenemoo.in');
}

export interface AttachmentFileItem {
  id: string;
  file?: File;
  name: string;
  size: number;
  type: string;
  url?: string;
  isOriginal?: boolean;
  content?: string;
  progress?: number;
  status?: 'uploading' | 'ready' | 'error';
  errorMsg?: string;
  r2_key?: string;
}

export interface ComposerDraft {
  fromSender: string;
  toRecipients: string[];
  showCc: boolean;
  ccRecipients: string[];
  showBcc: boolean;
  bccRecipients: string[];
  subject: string;
  messageHtml: string;
  messageText: string;
  selectedSignatureId: string;
  appliedSignatureText: string;
  attachments: AttachmentFileItem[];
  forwardOriginalAttachments: boolean;
  errorMsg: string | null;
}

// Module-level persistent drafts store (Survives inbox polling & component re-renders)
const composerDraftsStore: Record<string, ComposerDraft> = {};

function escapeHtml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const readFileAsDataUrl = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
};

// ============================================================================
// RECIPIENT CHIP INPUT COMPONENT (To / CC / BCC)
// ============================================================================
interface RecipientChipInputProps {
  label: string;
  recipients: string[];
  onChange: (recipients: string[]) => void;
  placeholder?: string;
  onCcClick?: () => void;
  onBccClick?: () => void;
  showCcButton?: boolean;
  showBccButton?: boolean;
}

const RecipientChipInput: React.FC<RecipientChipInputProps> = ({
  label,
  recipients,
  onChange,
  placeholder = 'Type email and press Enter...',
  onCcClick,
  onBccClick,
  showCcButton,
  showBccButton,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [suggestions, setSuggestions] = useState<RecentContact[]>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [showDropdown, setShowDropdown] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleInputChange = (val: string) => {
    setInputValue(val);
    if (val.trim()) {
      const results = searchContacts(val, recipients, 8);
      setSuggestions(results);
      setHighlightedIndex(0);
      setShowDropdown(results.length > 0);
    } else {
      setSuggestions([]);
      setShowDropdown(false);
    }
  };

  const handleSelectContact = (contact: RecentContact) => {
    const cleanEmail = contact.email.trim();
    if (cleanEmail) {
      const currentSet = new Set(recipients.map((r) => r.toLowerCase()));
      if (!currentSet.has(cleanEmail.toLowerCase())) {
        onChange([...recipients, cleanEmail]);
      }
      recordRecentRecipient(contact.email, contact.name, contact.role);
    }
    setInputValue('');
    setSuggestions([]);
    setShowDropdown(false);
    inputRef.current?.focus();
  };

  const addRecipients = (raw: string) => {
    const tokens = parseEmailTokens(raw);
    if (tokens.length === 0) return;

    const currentSet = new Set(recipients.map((r) => r.toLowerCase()));
    const updated = [...recipients];

    tokens.forEach((t) => {
      if (!currentSet.has(t)) {
        currentSet.add(t);
        updated.push(t);
        recordRecentRecipient(t);
      }
    });

    onChange(updated);
    setInputValue('');
    setSuggestions([]);
    setShowDropdown(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showDropdown && suggestions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (highlightedIndex >= 0 && highlightedIndex < suggestions.length) {
          e.preventDefault();
          handleSelectContact(suggestions[highlightedIndex]);
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowDropdown(false);
        return;
      }
    }

    if (e.key === 'Enter' || e.key === ',' || e.key === ';' || e.key === 'Tab') {
      e.preventDefault();
      if (inputValue.trim()) {
        addRecipients(inputValue);
      }
    } else if (e.key === 'Backspace' && !inputValue && recipients.length > 0) {
      e.preventDefault();
      onChange(recipients.slice(0, recipients.length - 1));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasteData = e.clipboardData.getData('text');
    if (pasteData && (pasteData.includes(',') || pasteData.includes(';') || pasteData.includes(' ') || pasteData.includes('\n'))) {
      e.preventDefault();
      addRecipients(pasteData);
    }
  };

  const handleRemove = (idxToRemove: number) => {
    onChange(recipients.filter((_, idx) => idx !== idxToRemove));
  };

  return (
    <div className="flex items-start gap-3 py-1 relative">
      <span className="w-14 text-slate-400 font-bold shrink-0 pt-2 font-mono text-xs">{label}:</span>
      <div className="flex-1 relative min-w-0">
        <div
          onClick={() => inputRef.current?.focus()}
          className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-white/[0.04] border border-white/10 min-h-[38px] cursor-text focus-within:border-cyan-400 transition-colors"
        >
          {recipients.map((email, idx) => {
            const valid = isValidEmail(email);
            return (
              <span
                key={`${email}_${idx}`}
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-mono transition-all ${
                  valid
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                }`}
                title={valid ? email : `Invalid email format: ${email}`}
              >
                <span>{email}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemove(idx);
                  }}
                  className="p-0.5 rounded hover:bg-white/20 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}

          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => handleInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onFocus={() => {
              if (inputValue.trim()) {
                const results = searchContacts(inputValue, recipients, 8);
                setSuggestions(results);
                setShowDropdown(results.length > 0);
              }
            }}
            onBlur={() => {
              setTimeout(() => {
                if (inputValue.trim() && !showDropdown) {
                  addRecipients(inputValue);
                }
              }, 150);
            }}
            placeholder={recipients.length === 0 ? placeholder : ''}
            className="flex-1 min-w-[140px] bg-transparent text-white placeholder-slate-500 text-xs font-mono outline-none px-1 py-0.5"
          />

          <div className="flex items-center gap-2 ml-auto pr-1 text-[11px] font-mono shrink-0">
            {showCcButton && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCcClick?.();
                }}
                className="text-slate-400 hover:text-cyan-300 underline cursor-pointer"
              >
                Cc
              </button>
            )}
            {showBccButton && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onBccClick?.();
                }}
                className="text-slate-400 hover:text-cyan-300 underline cursor-pointer"
              >
                Bcc
              </button>
            )}
          </div>
        </div>

        {/* Floating Autocomplete Dropdown */}
        {showDropdown && suggestions.length > 0 && (
          <EmailRecipientAutocompleteDropdown
            suggestions={suggestions}
            highlightedIndex={highlightedIndex}
            onSelect={handleSelectContact}
            onClose={() => setShowDropdown(false)}
            query={inputValue}
          />
        )}
      </div>
    </div>
  );
};

// ============================================================================
// MAIN EMAIL COMPOSE MODAL (REPLY / REPLY ALL / FORWARD / NEW)
// ============================================================================
interface EmailComposeModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: 'reply' | 'replyAll' | 'forward' | 'new';
  originalEmail?: EmailMessageRecord | null;
  onSendSuccess: (sentRecord: EmailMessageRecord) => void;
  addToast: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  userProfile?: any;
}

export const EmailComposeModal: React.FC<EmailComposeModalProps> = ({
  isOpen,
  onClose,
  mode,
  originalEmail,
  onSendSuccess,
  addToast,
  userProfile,
}) => {
  const [companySenders, setCompanySenders] = useState<CompanySenderRecord[]>(FALLBACK_COMPANY_SENDERS);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    getCachedCompanySenders(false).then((list) => {
      if (mounted && Array.isArray(list) && list.length > 0) {
        setCompanySenders(list);
      }
    });
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  const { isManager, isFullAdmin } = resolveUserEmailRoleFlags(userProfile);

  const availableSenders = useMemo(() => {
    const activeCatalog = companySenders.filter(
      (s) => String(s.status || 'verified').toLowerCase() !== 'disabled' && s.outgoing_enabled !== false
    );
    const catalogMap = new Map<string, CompanySenderRecord>();
    activeCatalog.forEach((s) => {
      const clean = String(s.email || '').trim().toLowerCase();
      if (clean) catalogMap.set(clean, s);
    });

    if (userProfile && !isFullAdmin) {
      const assigned = parseAllowedSenders(userProfile?.allowed_senders || userProfile?.allowedSenders);
      return assigned.map((em) => {
        const rec = catalogMap.get(em);
        return {
          email: em,
          label: rec?.display_name ? `${rec.display_name} (${em})` : em,
        };
      });
    }

    return activeCatalog.map((s) => {
      const clean = String(s.email).trim().toLowerCase();
      return {
        email: clean,
        label: s.display_name ? `${s.display_name} (${clean})` : clean,
      };
    });
  }, [companySenders, userProfile, isManager, isFullAdmin]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const saveSelection = useCallback(() => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  }, []);

  const restoreSelection = useCallback(() => {
    if (editorRef.current) {
      editorRef.current.focus();
    }
    if (savedRangeRef.current) {
      const sel = window.getSelection();
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }
    }
  }, []);

  const effectiveMode = mode || (originalEmail ? 'reply' : 'new');
  const emailId = originalEmail ? originalEmail.id || originalEmail.message_id : 'new';
  const draftKey = `${effectiveMode}_${emailId}`;

  const [fromSender, setFromSenderState] = useState<string>('contact@zenemoo.in');
  const [toRecipients, setToRecipientsState] = useState<string[]>([]);
  const [showCc, setShowCcState] = useState<boolean>(false);
  const [showBcc, setShowBccState] = useState<boolean>(false);
  const [ccRecipients, setCcRecipientsState] = useState<string[]>([]);
  const [bccRecipients, setBccRecipientsState] = useState<string[]>([]);
  const [subject, setSubjectState] = useState<string>('');
  const [messageHtml, setMessageHtmlState] = useState<string>('');
  const [selectedSignatureId, setSelectedSignatureIdState] = useState<string>('auto');
  const [appliedSignatureText, setAppliedSignatureTextState] = useState<string>('');
  const [attachments, setAttachmentsState] = useState<AttachmentFileItem[]>([]);
  const [forwardOriginalAttachments, setForwardOriginalAttachmentsState] = useState<boolean>(true);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [errorMsg, setErrorMsgState] = useState<string | null>(null);
  const [pendingUndoSend, setPendingUndoSend] = useState<{
    prepared: {
      cleanTo: string[];
      cleanCc: string[];
      cleanBcc: string[];
      userPlainText: string;
      fullHtml: string;
      readablePlainText: string;
      finalAttachments: AttachmentFileItem[];
    };
  } | null>(null);

  // Schedule Send / Reply State
  const [isScheduleOpen, setIsScheduleOpen] = useState<boolean>(false);
  const [scheduleDate, setScheduleDate] = useState<string>('');
  const [scheduleTime, setScheduleTime] = useState<string>('');
  const [scheduleTimezone, setScheduleTimezone] = useState<string>('Asia/Kolkata');
  const [isScheduling, setIsScheduling] = useState<boolean>(false);

  // Link Dialog Modal State
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState<boolean>(false);
  const [linkUrl, setLinkUrl] = useState<string>('https://');
  const [linkText, setLinkText] = useState<string>('');

  const updateDraft = (updates: Partial<ComposerDraft>) => {
    if (!draftKey) return;
    const existing = composerDraftsStore[draftKey] || {
      fromSender,
      toRecipients,
      showCc,
      ccRecipients,
      showBcc,
      bccRecipients,
      subject,
      messageHtml,
      messageText: '',
      selectedSignatureId,
      appliedSignatureText,
      attachments,
      forwardOriginalAttachments,
      errorMsg,
    };
    composerDraftsStore[draftKey] = { ...existing, ...updates };
  };

  const setFromSender = (val: string) => {
    setFromSenderState(val);
    updateDraft({ fromSender: val });
  };
  const setToRecipients = (val: string[]) => {
    setToRecipientsState(val);
    updateDraft({ toRecipients: val });
  };
  const setShowCc = (val: boolean) => {
    setShowCcState(val);
    updateDraft({ showCc: val });
  };
  const setShowBcc = (val: boolean) => {
    setShowBccState(val);
    updateDraft({ showBcc: val });
  };
  const setCcRecipients = (val: string[]) => {
    setCcRecipientsState(val);
    updateDraft({ ccRecipients: val });
  };
  const setBccRecipients = (val: string[]) => {
    setBccRecipientsState(val);
    updateDraft({ bccRecipients: val });
  };
  const setSubject = (val: string) => {
    setSubjectState(val);
    updateDraft({ subject: val });
  };
  const setMessageHtml = (val: string) => {
    setMessageHtmlState(val);
    updateDraft({ messageHtml: val });
  };
  const setSelectedSignatureId = (val: string) => {
    setSelectedSignatureIdState(val);
    updateDraft({ selectedSignatureId: val });
  };
  const setAppliedSignatureText = (val: string) => {
    setAppliedSignatureTextState(val);
    updateDraft({ appliedSignatureText: val });
  };
  const setAttachments = (val: AttachmentFileItem[]) => {
    setAttachmentsState(val);
    updateDraft({ attachments: val });
  };
  const setForwardOriginalAttachments = (val: boolean) => {
    setForwardOriginalAttachmentsState(val);
    updateDraft({ forwardOriginalAttachments: val });
  };
  const setErrorMsg = (val: string | null) => {
    setErrorMsgState(val);
    updateDraft({ errorMsg: val });
  };

  // Original email normalized body representation
  const normalizedOriginalBody = useMemo(() => {
    if (!originalEmail) return null;
    return normalizeEmailBody(originalEmail.body_text, originalEmail.body_html);
  }, [originalEmail?.body_text, originalEmail?.body_html]);

  // Initialize or restore draft when modal opens
  useEffect(() => {
    if (!isOpen || !draftKey) return;

    const existingDraft = composerDraftsStore[draftKey];

    if (existingDraft) {
      const allowedSet = new Set(availableSenders.map((s) => s.email.toLowerCase()));
      const restoredSender =
        existingDraft.fromSender && allowedSet.has(existingDraft.fromSender.toLowerCase())
          ? existingDraft.fromSender
          : availableSenders[0]?.email || '';
      setFromSenderState(restoredSender);
      setToRecipientsState(existingDraft.toRecipients || []);
      setShowCcState(existingDraft.showCc);
      setShowBccState(existingDraft.showBcc);
      setCcRecipientsState(existingDraft.ccRecipients || []);
      setBccRecipientsState(existingDraft.bccRecipients || []);
      setSubjectState(existingDraft.subject);
      setMessageHtmlState(existingDraft.messageHtml || '');
      setSelectedSignatureIdState(existingDraft.selectedSignatureId);
      setAppliedSignatureTextState(existingDraft.appliedSignatureText);
      setAttachmentsState(existingDraft.attachments || []);
      setForwardOriginalAttachmentsState(existingDraft.forwardOriginalAttachments ?? true);
      setErrorMsgState(existingDraft.errorMsg);

      if (editorRef.current) {
        editorRef.current.innerHTML = existingDraft.messageHtml || '';
      }
    } else {
      const matchingSender = originalEmail
        ? availableSenders.find((s) => s.email.toLowerCase() === (originalEmail.mailbox_email || '').toLowerCase())
        : null;
      const initFrom = matchingSender ? matchingSender.email : availableSenders[0]?.email || '';

      let initTo: string[] = [];
      let initCc: string[] = [];
      let showCcInit = false;

      const isSent = Boolean(
        originalEmail && (
          originalEmail.status === 'sent' ||
          (originalEmail.sent_at && !originalEmail.received_at) ||
          isZenemooMailbox(originalEmail.sender_email)
        )
      );

      if (effectiveMode === 'reply' && originalEmail) {
        if (isSent) {
          // Reply to original external recipient, not the Zenemoo sender mailbox
          const origTo = [
            ...parseEmailTokens(originalEmail.to_emails),
            ...parseEmailTokens(originalEmail.recipient_email),
          ];
          const externalRecipients = origTo.filter((e) => !isZenemooMailbox(e));
          const primary = externalRecipients.length > 0 ? externalRecipients[0] : origTo[0];
          if (primary) initTo = [primary];
        } else {
          // Incoming email: use valid Reply-To address, falling back to actual sender address
          const replyEmail = originalEmail.reply_to && isValidEmail(originalEmail.reply_to)
            ? originalEmail.reply_to.trim().toLowerCase()
            : (originalEmail.sender_email || '').trim().toLowerCase();
          if (replyEmail && isValidEmail(replyEmail)) initTo = [replyEmail];
        }
        // Start CC and BCC empty
        initCc = [];
        showCcInit = false;
      } else if (effectiveMode === 'replyAll' && originalEmail) {
        const myMailbox = (originalEmail.mailbox_email || initFrom).toLowerCase();
        const rawHdr =
          originalEmail.raw_headers && typeof originalEmail.raw_headers === 'object'
            ? (originalEmail.raw_headers as Record<string, any>)
            : null;
        const toSet = new Set<string>();
        const ccSet = new Set<string>();

        if (isSent) {
          // Reply All from Sent:
          // To: Original external recipients, excluding current user mailboxes
          const origTo = [
            ...parseEmailTokens(originalEmail.to_emails),
            ...parseEmailTokens(originalEmail.recipient_email),
          ];
          origTo.forEach((addr) => {
            if (!isZenemooMailbox(addr) && addr !== myMailbox) {
              toSet.add(addr);
            }
          });
          if (toSet.size === 0 && origTo.length > 0) {
            toSet.add(origTo[0]);
          }

          // CC: Original CC recipients, excluding current user mailboxes and To recipients (never exposes BCC)
          const origCc = [
            ...parseEmailTokens(originalEmail.cc_emails),
            ...parseEmailTokens(originalEmail.cc),
          ];
          origCc.forEach((addr) => {
            if (!isZenemooMailbox(addr) && addr !== myMailbox && !toSet.has(addr)) {
              ccSet.add(addr);
            }
          });
        } else {
          // Reply All from Incoming email:
          // 1. Primary sender (valid Reply-To or sender_email)
          const replyEmail = originalEmail.reply_to && isValidEmail(originalEmail.reply_to)
            ? originalEmail.reply_to.trim().toLowerCase()
            : (originalEmail.sender_email || '').trim().toLowerCase();
          if (replyEmail && !isZenemooMailbox(replyEmail) && replyEmail !== myMailbox) {
            toSet.add(replyEmail);
          }

          // 2. Other original To recipients, excluding current user mailboxes
          const origTo = [
            ...parseEmailTokens(originalEmail.to_emails),
            ...parseEmailTokens(rawHdr?.to),
            ...parseEmailTokens(originalEmail.recipient_email),
          ];
          origTo.forEach((addr) => {
            if (!isZenemooMailbox(addr) && addr !== myMailbox && !toSet.has(addr)) {
              toSet.add(addr);
            }
          });
          if (toSet.size === 0 && replyEmail && replyEmail !== myMailbox) {
            toSet.add(replyEmail);
          }

          // 3. Original CC recipients, excluding current user mailboxes and already included To
          const origCc = [
            ...parseEmailTokens(originalEmail.cc_emails),
            ...parseEmailTokens(originalEmail.cc),
            ...parseEmailTokens(rawHdr?.cc),
          ];
          origCc.forEach((addr) => {
            if (!isZenemooMailbox(addr) && addr !== myMailbox && !toSet.has(addr)) {
              ccSet.add(addr);
            }
          });
        }

        initTo = Array.from(toSet);
        initCc = Array.from(ccSet);
        showCcInit = initCc.length > 0;
      } else if (effectiveMode === 'forward') {
        initTo = []; // Forward mode starts with empty recipient field for user entry
      }

      let initSubject = '';
      if (originalEmail) {
        const rawSub = originalEmail.subject || '';
        initSubject = effectiveMode === 'forward' ? formatForwardSubject(rawSub) : formatReplySubject(rawSub);
      }

      const defaultSig = getSignatureForSender(initFrom, 'auto', userProfile);
      const initSigText = defaultSig ? (defaultSig.htmlSignatureText || defaultSig.signatureText) : '';

      // Prepare original attachments in forward mode
      let initAttachments: AttachmentFileItem[] = [];
      if (effectiveMode === 'forward' && originalEmail && Array.isArray(originalEmail.attachments) && originalEmail.attachments.length > 0) {
        initAttachments = originalEmail.attachments.map((att: any, idx: number) => ({
          id: att.id || `orig_att_${idx}`,
          name: att.filename,
          size: att.size,
          type: att.contentType,
          r2_key: att.r2_key,
          isOriginal: true,
          status: 'ready' as const,
          progress: 100,
        }));
      }

      const newDraft: ComposerDraft = {
        fromSender: initFrom,
        toRecipients: initTo,
        showCc: showCcInit,
        ccRecipients: initCc,
        showBcc: false,
        bccRecipients: [],
        subject: initSubject,
        messageHtml: '',
        messageText: '',
        selectedSignatureId: 'auto',
        appliedSignatureText: initSigText,
        attachments: initAttachments,
        forwardOriginalAttachments: true,
        errorMsg: null,
      };

      composerDraftsStore[draftKey] = newDraft;

      setFromSenderState(newDraft.fromSender);
      setToRecipientsState(newDraft.toRecipients);
      setShowCcState(newDraft.showCc);
      setShowBccState(newDraft.showBcc);
      setCcRecipientsState(newDraft.ccRecipients);
      setBccRecipientsState(newDraft.bccRecipients);
      setSubjectState(newDraft.subject);
      setMessageHtmlState('');
      setSelectedSignatureIdState(newDraft.selectedSignatureId);
      setAppliedSignatureTextState(newDraft.appliedSignatureText);
      setAttachmentsState(initAttachments);
      setForwardOriginalAttachmentsState(true);
      setErrorMsgState(null);

      if (editorRef.current) {
        editorRef.current.innerHTML = '';
      }
    }
  }, [isOpen, draftKey]);

  // Keep selected sender synced with dynamic company/Manager sender permissions
  useEffect(() => {
    if (!isOpen) return;
    if (availableSenders.length === 0) {
      if (fromSender !== '') setFromSenderState('');
      return;
    }
    const isAllowed = availableSenders.some((s) => s.email.toLowerCase() === fromSender.toLowerCase());
    if (!isAllowed) {
      setFromSenderState(availableSenders[0].email);
    }
  }, [isOpen, availableSenders, fromSender]);

  // Rich Text Command Handlers (Restores & Preserves Selection)
  const execFormat = useCallback((command: string, value: string | undefined = undefined) => {
    restoreSelection();
    document.execCommand(command, false, value);
    saveSelection();
    if (editorRef.current) {
      setMessageHtml(editorRef.current.innerHTML);
    }
  }, [restoreSelection, saveSelection]);

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        execFormat('bold');
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        execFormat('italic');
      } else if (e.key === 'u' || e.key === 'U') {
        e.preventDefault();
        execFormat('underline');
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handleOpenLinkDialog();
      }
    }
  };

  const handleOpenLinkDialog = () => {
    saveSelection();
    const selection = window.getSelection();
    const selected = selection ? selection.toString() : '';
    setLinkText(selected);
    setLinkUrl('https://');
    setIsLinkDialogOpen(true);
  };

  const handleInsertLink = () => {
    let cleanUrl = linkUrl.trim();
    if (!cleanUrl) return;

    if (!/^https?:\/\//i.test(cleanUrl)) {
      cleanUrl = `https://${cleanUrl}`;
    }

    if (/^(javascript|vbscript|data):/i.test(cleanUrl)) {
      setErrorMsg('Unsafe link URL scheme.');
      return;
    }

    restoreSelection();

    if (linkText.trim()) {
      const linkHtml = `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" style="color: #06b6d4; text-decoration: underline;">${escapeHtml(linkText)}</a>`;
      document.execCommand('insertHTML', false, linkHtml);
    } else {
      document.execCommand('createLink', false, cleanUrl);
    }

    saveSelection();

    if (editorRef.current) {
      setMessageHtml(editorRef.current.innerHTML);
    }

    setIsLinkDialogOpen(false);
  };

  const handleSignatureChange = (newSigId: string) => {
    const targetSig = getSignatureForSender(fromSender, newSigId, userProfile);
    const newSigVal = targetSig ? (targetSig.htmlSignatureText || targetSig.signatureText) : '';
    setSelectedSignatureId(newSigId);
    setAppliedSignatureText(newSigVal);
  };

  const handleFromSenderChange = (newSender: string) => {
    setFromSender(newSender);
    if (selectedSignatureId === 'auto') {
      const targetSig = getSignatureForSender(newSender, 'auto', userProfile);
      const newSigVal = targetSig ? (targetSig.htmlSignatureText || targetSig.signatureText) : '';
      setAppliedSignatureText(newSigVal);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const selectedFiles = Array.from(e.target.files);

    let currentTotalSize = attachments.reduce((sum, item) => sum + item.size, 0);
    const addedItems: AttachmentFileItem[] = [];

    for (const file of selectedFiles) {
      // Rule 1: Max 10 MB per individual file (matching Email History composer)
      if (file.size > 10 * 1024 * 1024) {
        addToast(
          'File Too Large',
          `File "${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the maximum 10 MB limit.`,
          'error'
        );
        continue;
      }

      // Rule 2: Max 25 MB total across all attachments
      if (currentTotalSize + file.size > 25 * 1024 * 1024) {
        addToast(
          'Attachment Limit Exceeded',
          `Adding "${file.name}" exceeds the maximum 25 MB total email attachment limit.`,
          'error'
        );
        break;
      }

      currentTotalSize += file.size;
      const fileId = `att_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      const newItem: AttachmentFileItem = {
        id: fileId,
        file,
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        isOriginal: false,
        content: '',
        progress: 0,
        status: 'uploading',
      };

      addedItems.push(newItem);

      // Read file immediately into base64 content
      const reader = new FileReader();
      reader.onprogress = (evt) => {
        if (evt.lengthComputable) {
          const pct = Math.round((evt.loaded / evt.total) * 100);
          setAttachmentsState((prev) =>
            prev.map((item) => (item.id === fileId ? { ...item, progress: pct } : item))
          );
        }
      };
      reader.onload = () => {
        const result = reader.result as string;
        setAttachmentsState((prev) => {
          const updated = prev.map((item) =>
            item.id === fileId
              ? { ...item, content: result, progress: 100, status: 'ready' as const }
              : item
          );
          updateDraft({ attachments: updated });
          return updated;
        });
      };
      reader.onerror = () => {
        setAttachmentsState((prev) => {
          const updated = prev.map((item) =>
            item.id === fileId
              ? { ...item, status: 'error' as const, errorMsg: 'Failed to read file.' }
              : item
          );
          updateDraft({ attachments: updated });
          return updated;
        });
        addToast('Attachment Error', `Failed to load file "${file.name}".`, 'error');
      };
      reader.readAsDataURL(file);
    }

    if (addedItems.length > 0) {
      setAttachments([...attachments, ...addedItems]);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveAttachment = (attId: string) => {
    setAttachments(attachments.filter((a) => a.id !== attId));
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const validateAndBuildMessage = () => {
    setErrorMsg(null);

    if (!fromSender || availableSenders.length === 0) {
      setErrorMsg('No sender email addresses are assigned to your account. Contact a Super Admin or Administrator.');
      return null;
    }

    // Validate and normalize recipients (deduplicate case-insensitively across To, CC, BCC)
    const cleanTo = parseEmailTokens(toRecipients);
    if (cleanTo.length === 0) {
      setErrorMsg('Please specify at least one recipient email address.');
      return null;
    }

    const invalidTo = cleanTo.filter((e) => !isValidEmail(e));
    if (invalidTo.length > 0) {
      setErrorMsg(`Invalid recipient address: ${invalidTo.join(', ')}`);
      return null;
    }

    const toLowerSet = new Set(cleanTo.map((e) => e.toLowerCase()));
    const cleanCc = parseEmailTokens(ccRecipients).filter((e) => !toLowerSet.has(e.toLowerCase()));
    const invalidCc = cleanCc.filter((e) => !isValidEmail(e));
    if (invalidCc.length > 0) {
      setErrorMsg(`Invalid CC address: ${invalidCc.join(', ')}`);
      return null;
    }

    const ccLowerSet = new Set(cleanCc.map((e) => e.toLowerCase()));
    const cleanBcc = parseEmailTokens(bccRecipients).filter((e) => !toLowerSet.has(e.toLowerCase()) && !ccLowerSet.has(e.toLowerCase()));
    const invalidBcc = cleanBcc.filter((e) => !isValidEmail(e));
    if (invalidBcc.length > 0) {
      setErrorMsg(`Invalid BCC address: ${invalidBcc.join(', ')}`);
      return null;
    }

    if (!subject.trim()) {
      setErrorMsg('Please enter an email subject.');
      return null;
    }

    const userHtml = editorRef.current ? editorRef.current.innerHTML.trim() : messageHtml.trim();
    const userPlainText = editorRef.current ? (editorRef.current.textContent || '').trim() : '';

    if (!userPlainText && (effectiveMode === 'reply' || effectiveMode === 'replyAll')) {
      setErrorMsg('Please write a message response.');
      return null;
    }

    const decodedOriginalSenderName = originalEmail ? decodeMimeHeader(originalEmail.sender_name) : '';
    const decodedOriginalSubject = originalEmail ? decodeMimeHeader(originalEmail.subject) : '';

    const formattedDate = originalEmail
      ? new Date(originalEmail.received_at).toLocaleString('en-US', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '';

    // Signature formatting (Design 1 HTML table signature; falls back cleanly to escaped text if plain string)
    const activeSignatureObj =
      selectedSignatureId === 'none'
        ? null
        : getSignatureForSender(fromSender, selectedSignatureId, userProfile);
    const signatureHtml =
      selectedSignatureId === 'none'
        ? ''
        : activeSignatureObj?.htmlSignatureText
        ? activeSignatureObj.htmlSignatureText
        : appliedSignatureText
        ? `<div style="margin-top: 24px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; color: #475569; white-space: pre-line;">${escapeHtml(appliedSignatureText)}</div>`
        : '';

    let fullHtml = '';
    if ((effectiveMode === 'reply' || effectiveMode === 'replyAll') && originalEmail) {
      let quotedContentHtml = '';
      if (normalizedOriginalBody?.isHtml && normalizedOriginalBody.sanitizedHtml) {
        // Strip nested HTML document tags (<html>, <head>, <body>, <!DOCTYPE)
        quotedContentHtml = normalizedOriginalBody.sanitizedHtml
          .replace(/<!DOCTYPE[^>]*>/gi, '')
          .replace(/<html[^>]*>|<\/html>/gi, '')
          .replace(/<body[^>]*>|<\/body>/gi, '')
          .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')
          .trim();
      } else if (normalizedOriginalBody?.plainText) {
        quotedContentHtml = `<div style="white-space: pre-wrap; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6;">${escapeHtml(normalizedOriginalBody.plainText)}</div>`;
      } else {
        quotedContentHtml = `<div style="white-space: pre-wrap;">${escapeHtml(originalEmail.snippet || '')}</div>`;
      }

      const quotedBlock = `<br/><br/><div class="zenemoo-quoted-section" style="border-top: 1px solid #cbd5e1; padding-top: 14px; margin-top: 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; color: #475569;">
        <div style="font-weight: 600; color: #1e293b; margin-bottom: 6px;">On ${formattedDate}, ${escapeHtml(decodedOriginalSenderName)} &lt;${escapeHtml(originalEmail.sender_email)}&gt; wrote:</div>
        <div style="margin-bottom: 8px; color: #64748b; font-size: 12px; line-height: 1.5;">
          <div><strong>From:</strong> ${escapeHtml(decodedOriginalSenderName)} &lt;${escapeHtml(originalEmail.sender_email)}&gt;</div>
          <div><strong>Date:</strong> ${formattedDate}</div>
          <div><strong>Subject:</strong> ${escapeHtml(decodedOriginalSubject)}</div>
          <div><strong>To:</strong> ${escapeHtml(originalEmail.recipient_email)}</div>
          ${originalEmail.reply_to ? `<div><strong>Reply-To:</strong> ${escapeHtml(originalEmail.reply_to)}</div>` : ''}
        </div>
        <div style="border-left: 3px solid #0891b2; padding-left: 14px; margin-top: 10px; color: #334155;">
          ${quotedContentHtml}
        </div>
      </div>`;
      fullHtml = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.65; color: #1e293b; background-color: #ffffff;">${userHtml}${signatureHtml}${quotedBlock}</div>`;
    } else if (effectiveMode === 'forward' && originalEmail) {
      // Forward mode: robust sanitized HTML preservation
      let fwdContentHtml = '';
      if (normalizedOriginalBody?.isHtml && normalizedOriginalBody.sanitizedHtml) {
        fwdContentHtml = normalizedOriginalBody.sanitizedHtml
          .replace(/<!DOCTYPE[^>]*>/gi, '')
          .replace(/<html[^>]*>|<\/html>/gi, '')
          .replace(/<body[^>]*>|<\/body>/gi, '')
          .replace(/<head[^>]*>[\s\S]*?<\/head>/gi, '')
          .trim();
      } else if (normalizedOriginalBody?.plainText) {
        fwdContentHtml = `<div style="white-space: pre-wrap; font-family: sans-serif; color: #1e293b;">${escapeHtml(normalizedOriginalBody.plainText)}</div>`;
      } else {
        fwdContentHtml = `<div style="white-space: pre-wrap; color: #1e293b;">${escapeHtml(originalEmail.snippet || '')}</div>`;
      }

      const fwdHeader = `<br/><br/><div style="border-top: 1px solid #cbd5e1; padding-top: 14px; margin-top: 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 13px; color: #334155;">
        <div style="font-weight: bold; color: #0f172a; margin-bottom: 8px;">---------- Forwarded message ---------</div>
        <div style="margin-bottom: 3px;"><strong>From:</strong> ${escapeHtml(decodedOriginalSenderName)} &lt;${escapeHtml(originalEmail.sender_email)}&gt;</div>
        <div style="margin-bottom: 3px;"><strong>Date:</strong> ${formattedDate}</div>
        <div style="margin-bottom: 3px;"><strong>Subject:</strong> ${escapeHtml(decodedOriginalSubject)}</div>
        <div style="margin-bottom: 3px;"><strong>To:</strong> ${escapeHtml(originalEmail.recipient_email)}</div>
        ${originalEmail.reply_to ? `<div style="margin-bottom: 3px;"><strong>Reply-To:</strong> ${escapeHtml(originalEmail.reply_to)}</div>` : ''}
        <br/>
        <div style="color: #1e293b; margin-top: 8px;">${fwdContentHtml}</div>
      </div>`;
      fullHtml = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.65; color: #1e293b; background-color: #ffffff;">${userHtml}${signatureHtml}${fwdHeader}</div>`;
    } else {
      // New compose email
      fullHtml = `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.65; color: #1e293b; background-color: #ffffff;">${userHtml}${signatureHtml}</div>`;
    }

    // Filter attachments if user chose not to forward original attachments
    const finalAttachments = attachments.filter((att) => {
      if (att.isOriginal && !forwardOriginalAttachments) return false;
      return true;
    });

    const readablePlainText = htmlToPlainText(fullHtml);

    return {
      cleanTo,
      cleanCc,
      cleanBcc,
      userPlainText,
      fullHtml,
      readablePlainText,
      finalAttachments,
    };
  };

  const handleOpenScheduleModal = () => {
    const prepared = validateAndBuildMessage();
    if (!prepared) return;

    if (!scheduleDate || !scheduleTime) {
      const initialFutureUtc = new Date(Date.now() + 10 * 60 * 1000);
      const { dateStr, timeStr } = getDateTimeInTimezone(initialFutureUtc, scheduleTimezone);
      setScheduleDate(dateStr);
      setScheduleTime(timeStr);
    }
    setIsScheduleOpen(true);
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
    const prepared = validateAndBuildMessage();
    if (!prepared) return;

    if (!scheduleDate || !scheduleTime) {
      setErrorMsg('Please select both a date and time to schedule.');
      return;
    }

    const scheduledUtcDate = parseLocalDateInTimezoneToUtc(scheduleDate, scheduleTime, scheduleTimezone);
    const scheduledTimestamp = scheduledUtcDate.getTime();
    const now = Date.now();

    if (isNaN(scheduledTimestamp) || scheduledTimestamp <= now - 5000) {
      setErrorMsg('Please choose a future date and time.');
      return;
    }

    setIsScheduling(true);
    try {
      const formattedAttachments: Array<{
        name: string;
        filename: string;
        contentType: string;
        size: number;
        content?: string;
      }> = [];

      for (const att of prepared.finalAttachments) {
        if (att.file) {
          try {
            const base64Content = await readFileAsDataUrl(att.file);
            formattedAttachments.push({
              name: att.name,
              filename: att.name,
              contentType: att.type,
              size: att.size,
              content: base64Content,
            });
          } catch (fileErr) {
            console.warn('Failed reading file attachment for schedule:', fileErr);
          }
        } else {
          formattedAttachments.push({
            name: att.name,
            filename: att.name,
            contentType: att.type,
            size: att.size,
          });
        }
      }

      const payload = {
        sender: fromSender,
        from: fromSender,
        recipients: prepared.cleanTo.join(', '),
        to: prepared.cleanTo,
        cc: prepared.cleanCc.length > 0 ? prepared.cleanCc.join(', ') : undefined,
        bcc: prepared.cleanBcc.length > 0 ? prepared.cleanBcc.join(', ') : undefined,
        subject,
        html: prepared.fullHtml,
        text: prepared.readablePlainText,
        scheduled_at: scheduledUtcDate.toISOString(),
        timezone: scheduleTimezone,
        attachments: formattedAttachments,
        inReplyTo: (effectiveMode === 'reply' || effectiveMode === 'replyAll') && originalEmail ? (originalEmail.message_id || originalEmail.id) : undefined,
        references: (effectiveMode === 'reply' || effectiveMode === 'replyAll') && originalEmail ? (originalEmail.message_id || originalEmail.id) : undefined,
      };

      const res = await scheduledEmailApi.createScheduled(payload);
      if (res.data && res.data.success) {
        delete composerDraftsStore[draftKey];
        setIsScheduleOpen(false);
        const modeLabel = effectiveMode === 'forward' ? 'forward' : effectiveMode === 'replyAll' ? 'reply all' : effectiveMode === 'reply' ? 'reply' : 'message';
        addToast(
          'Email Scheduled',
          `📅 Email ${modeLabel} scheduled to be sent on ${formatScheduledDateInTimezone(scheduledUtcDate, scheduleTimezone)} (${scheduleTimezone}).`,
          'success'
        );
        onClose();
      } else {
        setErrorMsg(res.data?.message || 'Failed to schedule email.');
      }
    } catch (err: any) {
      const serverMsg = err.response?.data?.message || err.message || '✕ Network error while scheduling email.';
      setErrorMsg(serverMsg);
    } finally {
      setIsScheduling(false);
    }
  };

  const handleSend = () => {
    const prepared = validateAndBuildMessage();
    if (!prepared) return;

    const isStillUploading = prepared.finalAttachments.some((att) => att.status === 'uploading');
    if (isStillUploading) {
      setErrorMsg('Please wait for all attachments to finish loading before sending.');
      return;
    }

    setPendingUndoSend({ prepared });
  };

  const executePendingInboxSend = async (): Promise<UndoSendExecuteResult> => {
    const prepared = pendingUndoSend?.prepared;
    if (!prepared) {
      return { success: false, errorMessage: 'Missing prepared email message.' };
    }

    setIsSending(true);

    try {
      // Build formatted attachments with base64 content
      const formattedAttachments: Array<{
        name: string;
        filename: string;
        contentType: string;
        size: number;
        content?: string;
        isOriginal?: boolean;
        id?: string;
        r2_key?: string;
      }> = [];

      for (const att of prepared.finalAttachments) {
        if (att.content && att.content.trim() !== '') {
          formattedAttachments.push({
            id: att.id,
            name: att.name,
            filename: att.name,
            contentType: att.type,
            size: att.size,
            content: att.content,
            isOriginal: att.isOriginal,
            r2_key: att.r2_key,
          });
        } else if (att.file) {
          try {
            const base64Content = await readFileAsDataUrl(att.file);
            formattedAttachments.push({
              id: att.id,
              name: att.name,
              filename: att.name,
              contentType: att.type,
              size: att.size,
              content: base64Content,
              isOriginal: false,
            });
          } catch (fileErr) {
            console.warn('Failed reading file attachment for send:', fileErr);
          }
        } else if (att.isOriginal) {
          // If original forwarded attachment has no content yet, try downloading or let backend resolve from R2
          let origContent: string | undefined = undefined;
          if (originalEmail?.id && att.id) {
            try {
              const dl = await emailInboxApi.downloadAttachmentBlob(originalEmail.id, att.id);
              if (dl.blob) {
                origContent = await readFileAsDataUrl(new File([dl.blob], att.name, { type: att.type }));
              }
            } catch (dlErr) {
              console.warn('[Forward Original Attachment Client Download Failed, relying on R2 backend]:', dlErr);
            }
          }
          formattedAttachments.push({
            id: att.id,
            name: att.name,
            filename: att.name,
            contentType: att.type,
            size: att.size,
            content: origContent,
            isOriginal: true,
            r2_key: att.r2_key,
          });
        }
      }

      const payload = {
        sender: fromSender,
        from: fromSender,
        recipients: prepared.cleanTo.join(', '),
        to: prepared.cleanTo,
        cc: prepared.cleanCc.length > 0 ? prepared.cleanCc.join(', ') : undefined,
        bcc: prepared.cleanBcc.length > 0 ? prepared.cleanBcc.join(', ') : undefined,
        subject,
        html: prepared.fullHtml,
        text: prepared.readablePlainText,
        mode: effectiveMode,
        originalEmailId: originalEmail ? originalEmail.id || originalEmail.message_id : undefined,
        inReplyTo: (effectiveMode === 'reply' || effectiveMode === 'replyAll') && originalEmail ? (originalEmail.message_id || originalEmail.id) : undefined,
        references: (effectiveMode === 'reply' || effectiveMode === 'replyAll') && originalEmail ? (originalEmail.message_id || originalEmail.id) : undefined,
        attachments: formattedAttachments,
        attachmentCount: formattedAttachments.length,
      };

      let response: any;
      try {
        response = await emailInboxApi.sendEmail(payload);
      } catch (e: any) {
        if (e.response && (e.response.status === 404 || e.response.status === 405)) {
          response = await emailApi.send(payload);
        } else {
          throw e;
        }
      }

      if (response.data?.success) {
        const createdRecord: EmailMessageRecord = {
          id: String(response.data.entry?.id || response.data.messageId || `sent_${Date.now()}`),
          message_id: response.data.messageId || `msg_sent_${Date.now()}`,
          mailbox_email: fromSender,
          sender_name: 'Zenemoo',
          sender_email: fromSender,
          recipient_email: prepared.cleanTo.join(', '),
          reply_to: fromSender,
          subject,
          body_text: prepared.userPlainText,
          body_html: prepared.fullHtml,
          snippet: prepared.userPlainText.substring(0, 160) || 'Sent email',
          category: 'general',
          is_read: true,
          is_starred: false,
          is_archived: false,
          is_trashed: false,
          status: 'sent',
          sent_at: new Date().toISOString(),
          received_at: new Date().toISOString(),
          attachments: prepared.finalAttachments.map((a) => ({
            id: a.id,
            filename: a.name,
            contentType: a.type,
            size: a.size,
          })),
        };

        delete composerDraftsStore[draftKey];

        // Save recipients into client-side recent contacts (Zero network egress)
        try {
          prepared.cleanTo.forEach((em) => recordRecentRecipient(em));
          prepared.cleanCc.forEach((em) => recordRecentRecipient(em));
          prepared.cleanBcc.forEach((em) => recordRecentRecipient(em));
        } catch (_) {}

        onSendSuccess(createdRecord);
        return { success: true };
      } else {
        const errMessage = response.data?.message || response.data?.error || '✕ Failed to send email via Brevo.';
        setErrorMsg(errMessage);
        return { success: false, errorMessage: errMessage };
      }
    } catch (err: any) {
      const serverMsg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        '✕ Network error while sending email.';
      setErrorMsg(serverMsg);
      return { success: false, errorMessage: serverMsg };
    } finally {
      setIsSending(false);
    }
  };

  if (!isOpen) return null;

  const decodedSenderName = originalEmail ? decodeMimeHeader(originalEmail.sender_name) : '';
  const decodedOriginalSubject = originalEmail ? decodeMimeHeader(originalEmail.subject) : '';
  const formattedDate = originalEmail
    ? new Date(originalEmail.received_at).toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '';

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4 overflow-y-auto animate-fade-in">
      <div className="bg-[#0b0f19] border border-white/10 w-full sm:w-[760px] lg:w-[860px] sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col h-full sm:h-auto sm:max-h-[92vh] font-sans text-xs">
        {/* MODAL HEADER */}
        <div className="p-4 bg-[#070a11] border-b border-white/10 flex items-center justify-between font-mono shrink-0">
          <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
            {effectiveMode === 'reply' && originalEmail ? (
              <>
                <CornerUpLeft className="w-4 h-4 text-cyan-400" />
                <span>Reply: {decodedSenderName || originalEmail.sender_email}</span>
              </>
            ) : effectiveMode === 'replyAll' && originalEmail ? (
              <>
                <Users className="w-4 h-4 text-cyan-400" />
                <span>Reply All: {decodedSenderName || originalEmail.sender_email}</span>
              </>
            ) : effectiveMode === 'forward' && originalEmail ? (
              <>
                <ForwardIcon className="w-4 h-4 text-purple-400" />
                <span>Forward: {decodedOriginalSubject || '(No Subject)'}</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4 text-cyan-400" />
                <span>New Message</span>
              </>
            )}
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* MODAL BODY FORM */}
        <div className="p-4 sm:p-6 space-y-3 overflow-y-auto flex-1 font-mono text-xs">
          {/* Error Alert Box */}
          {errorMsg && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-300 flex items-center gap-2.5 text-xs animate-shake">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="flex-1">{errorMsg}</span>
              <X className="w-3.5 h-3.5 cursor-pointer hover:text-white" onClick={() => setErrorMsg(null)} />
            </div>
          )}

          {/* FROM SENDER FIELD */}
          <div className="flex items-center gap-3">
            <span className="w-14 text-slate-400 font-bold shrink-0">From:</span>
            <div className="flex-1 relative min-w-0">
              <select
                value={fromSender}
                onChange={(e) => handleFromSenderChange(e.target.value)}
                disabled={availableSenders.length === 0}
                className="w-full px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-cyan-300 font-bold text-xs focus:outline-none focus:border-cyan-400 cursor-pointer appearance-none pr-8 disabled:opacity-60"
              >
                {availableSenders.length === 0 ? (
                  <option value="" className="bg-[#0b0f19] text-amber-300">
                    No sender emails assigned yet
                  </option>
                ) : (
                  availableSenders.map((s) => (
                    <option key={s.email} value={s.email} className="bg-[#0b0f19] text-white">
                      {s.label}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
            </div>
          </div>
          {availableSenders.length === 0 && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px]">
              No sender email addresses are assigned to your account yet. Ask a Super Admin or Administrator to assign your sender emails under Authorized Administrators.
            </div>
          )}

          {/* TO RECIPIENTS FIELD (Multi-Chip) */}
          <RecipientChipInput
            label="To"
            recipients={toRecipients}
            onChange={setToRecipients}
            placeholder={
              effectiveMode === 'forward'
                ? 'Type forwarding recipients and press Enter...'
                : 'Type recipient email and press Enter...'
            }
            showCcButton={!showCc}
            showBccButton={!showBcc}
            onCcClick={() => setShowCc(true)}
            onBccClick={() => setShowBcc(true)}
          />

          {/* CC FIELD (Multi-Chip) */}
          {showCc && (
            <RecipientChipInput
              label="Cc"
              recipients={ccRecipients}
              onChange={setCcRecipients}
              placeholder="Add Cc recipients..."
            />
          )}

          {/* BCC FIELD (Multi-Chip) */}
          {showBcc && (
            <RecipientChipInput
              label="Bcc"
              recipients={bccRecipients}
              onChange={setBccRecipients}
              placeholder="Add Bcc recipients..."
            />
          )}

          {/* SUBJECT FIELD */}
          <div className="flex items-center gap-3">
            <span className="w-14 text-slate-400 font-bold shrink-0">Subject:</span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email subject..."
              className="flex-1 px-3 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white font-medium text-xs focus:outline-none focus:border-cyan-400"
            />
          </div>

          {/* RICH TEXT FORMATTING TOOLBAR */}
          <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-xl bg-white/[0.03] border border-white/10 text-slate-300">
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('bold')}
              title="Bold (Ctrl+B)"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('italic')}
              title="Italic (Ctrl+I)"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('underline')}
              title="Underline (Ctrl+U)"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('strikeThrough')}
              title="Strikethrough"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-white/10 mx-1" />

            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('formatBlock', '<h1>')}
              title="Heading 1"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Heading1 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('formatBlock', '<h2>')}
              title="Heading 2"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Heading2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('formatBlock', '<h3>')}
              title="Heading 3"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Heading3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('insertUnorderedList')}
              title="Bulleted List"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('insertOrderedList')}
              title="Numbered List"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('formatBlock', '<blockquote>')}
              title="Quote"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Quote className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-white/10 mx-1" />

            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={handleOpenLinkDialog}
              title="Insert Link (Ctrl+K)"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-cyan-400 transition-colors cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('unlink')}
              title="Remove Link"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <Unlink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('removeFormat')}
              title="Clear Formatting"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <RemoveFormatting className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-white/10 mx-1" />

            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('undo')}
              title="Undo"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => { e.preventDefault(); saveSelection(); }}
              onClick={() => execFormat('redo')}
              title="Redo"
              className="p-1.5 rounded-lg hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* RICH TEXT CONTENTEDITABLE MESSAGE AREA */}
          <div className="space-y-1">
            <div
              ref={editorRef}
              contentEditable
              onKeyDown={handleEditorKeyDown}
              onKeyUp={saveSelection}
              onMouseUp={saveSelection}
              onBlur={saveSelection}
              onInput={() => {
                saveSelection();
                if (editorRef.current) setMessageHtml(editorRef.current.innerHTML);
              }}
              data-placeholder={
                effectiveMode === 'forward'
                  ? 'Type your message above forwarded content...'
                  : effectiveMode === 'reply' || effectiveMode === 'replyAll'
                  ? 'Type your response here...'
                  : 'Compose your email message here...'
              }
              className="email-editor-content w-full min-h-[160px] max-h-[260px] p-4 rounded-2xl bg-white/[0.03] border border-white/10 text-slate-100 font-sans text-sm leading-relaxed overflow-y-auto focus:outline-none focus:border-cyan-400 focus:bg-white/[0.05] empty:before:content-[attr(data-placeholder)] empty:before:text-slate-500 empty:before:pointer-events-none"
            />
          </div>

          {/* SENDER SIGNATURE SELECTOR & LIVE DESIGN 1 PREVIEW */}
          <div className="p-3 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-slate-400 text-xs flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-cyan-400" /> Signature (Design 1):
              </span>
              <select
                value={selectedSignatureId}
                onChange={(e) => handleSignatureChange(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-cyan-300 text-xs focus:outline-none cursor-pointer max-w-full"
              >
                <option value="auto" className="bg-[#0b0f19] text-white">● Auto ({fromSender || 'Sender Default'})</option>
                {SIGNATURE_PRESETS.map((s) => (
                  <option key={s.id} value={s.id} className="bg-[#0b0f19] text-white">
                    {s.name}
                  </option>
                ))}
                <option value="none" className="bg-[#0b0f19] text-slate-400">No Signature</option>
              </select>
            </div>
            {selectedSignatureId !== 'none' && (() => {
              const sigPreviewObj = getSignatureForSender(fromSender, selectedSignatureId, userProfile);
              const sigPreviewHtml = sigPreviewObj?.htmlSignatureText || '';
              if (!sigPreviewHtml) return null;
              return (
                <div
                  className="overflow-x-auto rounded-xl bg-white p-3.5 sm:p-4 border border-slate-200/80 shadow-sm [&_.zenemoo-email-signature]:!mt-0"
                  dangerouslySetInnerHTML={{ __html: sigPreviewHtml }}
                />
              );
            })()}
          </div>

          {/* GMAIL / OUTLOOK STYLE FORWARDED EMAIL PREVIEW CARD */}
          {effectiveMode === 'forward' && originalEmail && (
            <div className="p-3.5 rounded-2xl bg-white/[0.02] border border-white/10 space-y-2.5 font-mono text-xs">
              <div className="flex items-center justify-between text-slate-400 font-bold border-b border-white/5 pb-2">
                <div className="flex items-center gap-1.5 text-purple-300">
                  <ForwardIcon className="w-3.5 h-3.5" />
                  <span>Quoted Forwarded Message</span>
                </div>
                <span className="text-[10px] text-slate-500 font-normal">Appended below your message</span>
              </div>

              <div className="text-[11px] text-slate-300 space-y-0.5 bg-black/20 p-2.5 rounded-xl border border-white/5">
                <div><strong className="text-slate-400">From:</strong> {decodedSenderName} &lt;{originalEmail.sender_email}&gt;</div>
                <div><strong className="text-slate-400">Date:</strong> {formattedDate}</div>
                <div><strong className="text-slate-400">Subject:</strong> {decodedOriginalSubject}</div>
                <div><strong className="text-slate-400">To:</strong> {originalEmail.recipient_email}</div>
                {originalEmail.reply_to && <div><strong className="text-slate-400">Reply-To:</strong> {originalEmail.reply_to}</div>}
              </div>

              {/* Forward Original Attachments Toggle */}
              {originalEmail.attachments && originalEmail.attachments.length > 0 && (
                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-slate-300 text-[11px]">
                    <input
                      type="checkbox"
                      checked={forwardOriginalAttachments}
                      onChange={(e) => setForwardOriginalAttachments(e.target.checked)}
                      className="rounded border-white/20 bg-white/5 text-cyan-400 focus:ring-0 cursor-pointer"
                    />
                    <span>Include original attachments ({originalEmail.attachments.length})</span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* ATTACHMENT MANAGER */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-slate-400 font-bold flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5 text-cyan-400" /> Attachments ({attachments.length})
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10 text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Paperclip className="w-3 h-3" /> Attach Files
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileSelect}
                className="hidden"
              />
            </div>

            {attachments.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                      att.isOriginal ? 'bg-purple-500/[0.04] border-purple-500/20' : 'bg-white/[0.04] border-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {att.status === 'uploading' ? (
                        <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                      ) : att.status === 'error' ? (
                        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      ) : (
                        <FileText className={`w-4 h-4 shrink-0 ${att.isOriginal ? 'text-purple-400' : 'text-cyan-400'}`} />
                      )}
                      <div className="min-w-0">
                        <p className="text-white truncate font-medium">{att.name}</p>
                        <p className="text-[10px] text-slate-400">
                          {formatFileSize(att.size)} {att.isOriginal ? '• Original Attachment' : '• Added Attachment'}
                          {att.status === 'uploading' && ' (Reading...)'}
                          {att.status === 'error' && ' (Error reading file)'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveAttachment(att.id)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer transition-colors shrink-0"
                      title="Remove attachment"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* MODAL FOOTER */}
        <div className="p-4 bg-[#070a11] border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 font-mono shrink-0">
          <div className="text-[11px] text-slate-400 flex items-center gap-2">
            <span>Gateway: <strong className="text-cyan-300">Brevo SMTP Relay</strong></span>
            <span>&bull;</span>
            <span>SSL / TLS Encrypted</span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending || isScheduling}
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleOpenScheduleModal}
              disabled={isSending || isScheduling || availableSenders.length === 0}
              title="Schedule this email or reply to be sent at a future date and time"
              className="flex-1 sm:flex-none px-4 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-bold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
            >
              <Clock className="w-4 h-4 text-amber-400" />
              <span>
                {effectiveMode === 'forward'
                  ? 'Schedule Forward'
                  : effectiveMode === 'replyAll'
                  ? 'Schedule Reply All'
                  : effectiveMode === 'reply'
                  ? 'Schedule Reply'
                  : 'Schedule Send'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSend}
              disabled={isSending || isScheduling || availableSenders.length === 0}
              className="flex-1 sm:flex-none px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 transition-all cursor-pointer disabled:opacity-50"
            >
              {isSending ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Dispatching...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>
                    {effectiveMode === 'forward'
                      ? 'Send Forward'
                      : effectiveMode === 'replyAll'
                      ? 'Send Reply All'
                      : effectiveMode === 'reply'
                      ? 'Send Reply'
                      : 'Send Message'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* INSERT LINK MODAL PROMPT */}
      {isLinkDialogOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4">
          <div className="bg-[#0b0f19] border border-white/15 p-6 rounded-2xl w-full max-w-md space-y-4 font-mono text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-cyan-400" /> Insert Web Link
              </h4>
              <button
                type="button"
                onClick={() => setIsLinkDialogOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">Display Text (optional):</label>
                <input
                  type="text"
                  value={linkText}
                  onChange={(e) => setLinkText(e.target.value)}
                  placeholder="e.g. Zenemoo Portal"
                  className="w-full px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Link URL (http / https):</label>
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://zenemoo.in/portal"
                  className="w-full px-3 py-2 rounded-xl bg-white/[0.05] border border-white/10 text-cyan-300 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsLinkDialogOpen(false)}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleInsertLink}
                className="px-4 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold"
              >
                Insert Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SCHEDULE SEND / REPLY MODAL */}
      {isScheduleOpen && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in">
          <div className="w-full max-w-md bg-[#090d16] border border-amber-500/40 rounded-3xl p-6 space-y-5 shadow-2xl font-mono text-xs text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-amber-300 flex items-center gap-2">
                <Clock className="w-5 h-5 text-amber-400" />
                <span>
                  {effectiveMode === 'forward'
                    ? 'Schedule Forward'
                    : effectiveMode === 'replyAll'
                    ? 'Schedule Reply All'
                    : effectiveMode === 'reply'
                    ? 'Schedule Reply'
                    : 'Schedule Email'}
                </span>
              </h3>
              <button
                type="button"
                onClick={() => setIsScheduleOpen(false)}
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

              {scheduleDate && scheduleTime && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-[11px] leading-relaxed flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Will be sent automatically on{' '}
                    <strong className="text-white">
                      {formatScheduledDateInTimezone(
                        parseLocalDateInTimezoneToUtc(scheduleDate, scheduleTime, scheduleTimezone),
                        scheduleTimezone
                      )}
                    </strong>{' '}
                    ({scheduleTimezone})
                  </span>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsScheduleOpen(false)}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmSchedule}
                disabled={isScheduling}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-bold transition-all flex items-center gap-2 cursor-pointer shadow-lg shadow-amber-500/20 disabled:opacity-50"
              >
                {isScheduling ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-black" />
                    <span>Scheduling...</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-4 h-4 text-black" />
                    <span>Confirm &amp; Schedule</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3-SECOND UNDO SEND COUNTDOWN POPUP */}
      <UndoSendCountdownModal
        isOpen={Boolean(pendingUndoSend)}
        durationSeconds={3}
        recipientSummary={
          pendingUndoSend
            ? pendingUndoSend.prepared.cleanTo.length > 1
              ? `${pendingUndoSend.prepared.cleanTo[0]} (+${pendingUndoSend.prepared.cleanTo.length - 1})`
              : pendingUndoSend.prepared.cleanTo[0] || ''
            : ''
        }
        subject={subject}
        attachmentCount={pendingUndoSend?.prepared.finalAttachments.length || 0}
        actionLabel={
          effectiveMode === 'forward'
            ? 'Sending Forward...'
            : effectiveMode === 'replyAll'
            ? 'Sending Reply All...'
            : effectiveMode === 'reply'
            ? 'Sending Reply...'
            : 'Sending Message...'
        }
        onExecuteSend={executePendingInboxSend}
        onUndo={() => {
          setPendingUndoSend(null);
          addToast('Send Cancelled', '↩ Email send cancelled — back to editing.', 'info');
        }}
        onComplete={() => {
          const modeLabel =
            effectiveMode === 'forward'
              ? 'forward'
              : effectiveMode === 'replyAll'
              ? 'reply all'
              : effectiveMode === 'reply'
              ? 'reply'
              : 'message';
          setPendingUndoSend(null);
          addToast('Email Sent', `✓ Email ${modeLabel} sent successfully via Brevo.`, 'success');
          onClose();
        }}
      />
    </div>
  );
};

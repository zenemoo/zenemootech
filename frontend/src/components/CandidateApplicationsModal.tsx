import React, { useState, useMemo, useEffect, useDeferredValue, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  FileSpreadsheet,
  Search,
  Filter,
  RefreshCw,
  ExternalLink,
  X,
  User,
  Users,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  Eye,
  Edit,
  Globe,
  Smartphone,
  FileText,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Calendar,
  RotateCcw,
  Lock,
  Save
} from 'lucide-react';
import {
  CandidateApplication,
  getStoredCandidateApplications,
  getSingleCandidateApplicationById,
  updateCandidateApplicationStatus,
  updateCandidateApplicationAnswers,
  deleteCandidateApplication,
  resyncSingleCandidateApplication,
  resyncOpportunityApplicationsBulk,
  resendCandidateAcceptanceEmail
} from '../lib/opportunityApplicationStore';
import { OpportunityProgram, getAdminOpportunityById } from '../lib/opportunityStore';
import { ExportButton } from './ExportButton';
import { formatApplicationAnswer } from '../lib/formatApplicationAnswer';
import {
  findAnswerForQuestion,
  normalizeQuestionKey,
  isAnswerPresent,
} from '../utils/applicationQuestionsHelper';
import { QuestionInfoTooltip } from './QuestionInfoTooltip';
import { renderTextWithLinks } from '../utils/renderTextWithLinks';

export interface CandidateApplicationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedOpp: OpportunityProgram | null;
  allCandidateApps: CandidateApplication[];
  onUpdateApps: (updatedList: CandidateApplication[]) => void;
  showToast: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

// ----------------------------------------------------------------------
// ----------------------------------------------------------------------
// MEMOIZED CUSTOM ANSWER CHIP COMPONENT (Prevents re-renders during filter/typing)
// ----------------------------------------------------------------------
const CustomAnswerChip = React.memo<{ answerKey: string; val: any; customQuestions?: any[] }>(({ answerKey, val, customQuestions }) => {
  const resolvedKey = useMemo(() => {
    if (customQuestions && Array.isArray(customQuestions)) {
      const match = customQuestions.find((cq: any) => cq && (cq.id === answerKey || cq.key === answerKey));
      if (match && match.label) return match.label.trim();
    }
    return answerKey;
  }, [answerKey, customQuestions]);

  const displayVal = formatApplicationAnswer(val);
  const keyLower = resolvedKey.toLowerCase();

  let IconComp = FileText;
  if (keyLower.includes('time') || keyLower.includes('hour') || keyLower.includes('commitment')) {
    IconComp = Clock;
  } else if (keyLower.includes('language') || keyLower.includes('lang')) {
    IconComp = Globe;
  } else if (keyLower.includes('smart') || keyLower.includes('phone') || keyLower.includes('internet') || keyLower.includes('wifi')) {
    IconComp = Smartphone;
  }

  return (
    <div className="flex items-start gap-1.5 text-[11px] bg-white/[0.04] px-2.5 py-1 rounded-lg border border-white/10 text-slate-300">
      <IconComp className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
      <div className="leading-tight">
        <span className="text-slate-400 font-semibold">{resolvedKey}: </span>
        <span className="text-emerald-300 font-bold">{displayVal}</span>
      </div>
    </div>
  );
});

CustomAnswerChip.displayName = 'CustomAnswerChip';

// ----------------------------------------------------------------------
// MEMOIZED DESKTOP TABLE ROW COMPONENT
// ----------------------------------------------------------------------
interface TableRowProps {
  app: CandidateApplication;
  customQuestions?: any[];
  resyncingId: string | null;
  resendingEmailId: string | null;
  onView: (app: CandidateApplication) => void;
  onEditNotes: (app: CandidateApplication) => void;
  onDeleteConfirm: (app: CandidateApplication) => void;
  onStatusChange: (app: CandidateApplication, newStatus: string) => void;
  onSingleResync: (app: CandidateApplication) => void;
  onResendEmail: (app: CandidateApplication) => void;
}

const CandidateTableRow = React.memo<TableRowProps>(({
  app,
  customQuestions,
  resyncingId,
  resendingEmailId,
  onView,
  onEditNotes,
  onDeleteConfirm,
  onStatusChange,
  onSingleResync,
  onResendEmail,
}) => {
  const formattedId = app.applicant_id || `APP-2026-${app.id.substring(0, 4)}`;

  const formattedDate = useMemo(() => {
    if (!app.created_at) return 'N/A';
    try {
      return new Date(app.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
    } catch (e) {
      return app.created_at;
    }
  }, [app.created_at]);

  const answerEntries = useMemo(() => {
    return Object.entries(app.answers || {});
  }, [app.answers]);

  return (
    <tr className="hover:bg-white/[0.02]" style={{ contain: 'layout paint' }}>
      {/* Application ID */}
      <td className="p-4 font-bold font-mono text-cyan-400 text-xs whitespace-nowrap">
        <button
          type="button"
          onClick={() => onView(app)}
          className="hover:underline flex items-center gap-1 cursor-pointer"
          title="Click to view full application details"
        >
          <span>{formattedId}</span>
        </button>
      </td>

      {/* Applicant Name */}
      <td className="p-4 font-bold text-white font-sans text-sm whitespace-nowrap">
        {app.applicant_name}
      </td>

      {/* Contact Info & Referral Attribution */}
      <td className="p-4 space-y-1 text-[11px] whitespace-nowrap">
        <div className="text-cyan-300 font-mono font-medium">{app.applicant_email}</div>
        <div className="text-slate-400 font-mono">{app.applicant_phone}</div>
        {app.referral_code ? (
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-mono text-[10px]" title={`Referred by ${app.referrer_name || 'Zenemoo Contributor'}`}>
            <span className="font-bold">Ref:</span> {app.referral_code} {app.referrer_name ? `(${app.referrer_name})` : ''}
          </div>
        ) : (
          <div className="inline-flex items-center gap-1 text-slate-500 font-mono text-[10px]">
            <span>Direct</span>
          </div>
        )}
      </td>

      {/* Custom Form Answers */}
      <td className="p-4 max-w-sm">
        {app.answers === undefined || app.answers === null ? (
          <button
            type="button"
            onClick={() => onView(app)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-[11px] font-mono font-medium transition-colors cursor-pointer"
            title="Click to view custom question responses in details modal"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>View Responses</span>
          </button>
        ) : answerEntries.length === 0 ? (
          <span className="text-slate-500 italic text-[11px]">No custom responses</span>
        ) : (
          <div className="space-y-1.5">
            {answerEntries.slice(0, 3).map(([k, v]) => (
              <CustomAnswerChip key={k} answerKey={k} val={v} customQuestions={customQuestions} />
            ))}
            {answerEntries.length > 3 && (
              <button
                type="button"
                onClick={() => onView(app)}
                className="text-[10px] text-cyan-400 hover:text-cyan-300 underline font-mono font-semibold cursor-pointer"
              >
                +{answerEntries.length - 3} more response(s)
              </button>
            )}
          </div>
        )}
      </td>

      {/* Sheet Sync */}
      <td className="p-4 font-mono text-[11px] whitespace-nowrap">
        <div className="flex items-center gap-2">
          {app.sync_status === 'synced' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-bold text-[10px]" title="Synced to Google Sheets">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Synced
            </span>
          ) : app.sync_status === 'failed' ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-500/10 text-red-400 border border-red-500/30 font-bold text-[10px]" title={app.sync_error || 'Google Sheets sync failed'}>
              <XCircle className="w-3 h-3 text-red-400" /> Failed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30 font-bold text-[10px]" title="Sync Pending">
              <Clock className="w-3 h-3 text-amber-400" /> Pending
            </span>
          )}

          {/* Manual Resync Button */}
          <button
            type="button"
            disabled={resyncingId === app.id}
            onClick={() => onSingleResync(app)}
            className="p-1.5 rounded-lg bg-white/5 hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-300 border border-white/10 text-[10px] cursor-pointer"
            title="Manual Resync to Google Sheets"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${resyncingId === app.id ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        </div>
      </td>

      {/* Status Dropdown & Email Indicator */}
      <td className="p-4 whitespace-nowrap">
        <select
          value={app.status}
          onChange={(e) => onStatusChange(app, e.target.value)}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase focus:outline-none cursor-pointer ${
            app.status === 'accepted'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : app.status === 'shortlisted'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
              : app.status === 'rejected'
              ? 'bg-red-500/20 text-red-300 border border-red-500/40'
              : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
          }`}
        >
          <option value="pending" className="bg-slate-900 text-amber-400">PENDING</option>
          <option value="shortlisted" className="bg-slate-900 text-cyan-400">SHORTLISTED</option>
          <option value="accepted" className="bg-slate-900 text-emerald-400">ACCEPTED</option>
          <option value="rejected" className="bg-slate-900 text-red-400">REJECTED</option>
        </select>

        {/* Acceptance Email Status Sub-Badge */}
        {app.status === 'accepted' && (
          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[10px]">
            {app.acceptance_email_status === 'sent' ? (
              <span className="text-emerald-400 font-medium flex items-center gap-1" title={app.acceptance_email_sent_at ? `Sent on ${new Date(app.acceptance_email_sent_at).toLocaleString()}` : 'Email Sent'}>
                <CheckCircle2 className="w-3 h-3 text-emerald-400" /> ✓ Email Sent
              </span>
            ) : app.acceptance_email_status === 'sending' || resendingEmailId === app.id ? (
              <span className="text-blue-400 font-medium flex items-center gap-1">
                <RefreshCw className="w-3 h-3 text-blue-400 animate-spin" /> Sending Email...
              </span>
            ) : app.acceptance_email_status === 'failed' ? (
              <div className="flex items-center gap-1.5">
                <span className="text-red-400 font-medium flex items-center gap-1" title={app.acceptance_email_error || 'Delivery failed'}>
                  <AlertCircle className="w-3 h-3 text-red-400" /> Email Failed
                </span>
                <button
                  type="button"
                  onClick={() => onResendEmail(app)}
                  className="px-2 py-0.5 rounded bg-red-500/20 hover:bg-red-500/30 text-red-300 border border-red-500/30 cursor-pointer font-sans text-[10px]"
                >
                  Retry
                </button>
              </div>
            ) : (
              <span className="text-slate-400 font-medium flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" /> Email Pending
              </span>
            )}
          </div>
        )}
      </td>

      {/* Date */}
      <td className="p-4 text-[11px] text-slate-400 font-mono whitespace-nowrap">
        {formattedDate}
      </td>

      {/* Actions */}
      <td className="p-4 text-right whitespace-nowrap">
        <div className="flex items-center justify-end gap-1.5">
          {/* View Button */}
          <button
            type="button"
            onClick={() => onView(app)}
            className="p-2 rounded-xl bg-white/5 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-300 border border-white/10 cursor-pointer"
            title="View Full Application"
          >
            <Eye className="w-4 h-4" />
          </button>

          {/* Edit Notes Button */}
          <button
            type="button"
            onClick={() => onEditNotes(app)}
            className="p-2 rounded-xl bg-white/5 hover:bg-purple-500/20 text-slate-300 hover:text-purple-300 border border-white/10 cursor-pointer"
            title="Edit Admin Notes"
          >
            <Edit className="w-4 h-4" />
          </button>

          {/* Delete Button */}
          <button
            type="button"
            onClick={() => onDeleteConfirm(app)}
            className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 cursor-pointer"
            title="Delete Candidate Application"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </td>
    </tr>
  );
});

CandidateTableRow.displayName = 'CandidateTableRow';

// ----------------------------------------------------------------------
// MEMOIZED MOBILE CARD COMPONENT
// ----------------------------------------------------------------------
const CandidateMobileCard = React.memo<TableRowProps>(({
  app,
  customQuestions,
  resyncingId,
  resendingEmailId,
  onView,
  onEditNotes,
  onDeleteConfirm,
  onStatusChange,
  onSingleResync,
}) => {
  const formattedId = app.applicant_id || `APP-2026-${app.id.substring(0, 4)}`;

  const formattedDate = useMemo(() => {
    if (!app.created_at) return 'Today';
    try {
      return new Date(app.created_at).toLocaleDateString();
    } catch (e) {
      return app.created_at;
    }
  }, [app.created_at]);

  const answerEntries = useMemo(() => {
    return Object.entries(app.answers || {});
  }, [app.answers]);

  return (
    <div
      className="p-4 rounded-2xl border border-white/10 bg-[#0d121f] space-y-3.5"
      style={{ contain: 'layout paint' }}
    >
      {/* Top Row: ID, Status, Date */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div>
          <span className="font-mono text-xs font-bold text-cyan-400 block">{formattedId}</span>
          <span className="text-[10px] font-mono text-slate-400">{formattedDate}</span>
        </div>

        {/* Interactive Status Selector */}
        <select
          value={app.status}
          onChange={(e) => onStatusChange(app, e.target.value)}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase focus:outline-none cursor-pointer ${
            app.status === 'accepted'
              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
              : app.status === 'shortlisted'
              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
              : app.status === 'rejected'
              ? 'bg-red-500/20 text-red-300 border border-red-500/40'
              : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
          }`}
        >
          <option value="pending" className="bg-slate-900 text-amber-400">PENDING</option>
          <option value="shortlisted" className="bg-slate-900 text-cyan-400">SHORTLISTED</option>
          <option value="accepted" className="bg-slate-900 text-emerald-400">ACCEPTED</option>
          <option value="rejected" className="bg-slate-900 text-red-400">REJECTED</option>
        </select>
      </div>

      {/* Applicant Name & Email */}
      <div className="space-y-1">
        <h4 className="font-bold text-white text-sm font-sans">{app.applicant_name}</h4>
        <div className="text-cyan-300 font-mono text-xs">{app.applicant_email}</div>
        <div className="text-slate-400 font-mono text-xs">{app.applicant_phone}</div>
        {app.referral_code ? (
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-mono text-[10px]">
            <span className="font-bold">Referred by:</span> {app.referrer_name || 'Zenemoo Contributor'} ({app.referral_code})
          </div>
        ) : (
          <div className="text-slate-500 font-mono text-[10px]">Direct Application</div>
        )}
      </div>

      {/* Middle Row: Sheets Sync & Email Status */}
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/5 font-mono text-[10px]">
        <div className="flex items-center gap-1.5">
          {app.sync_status === 'synced' ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-bold">
              <CheckCircle2 className="w-3 h-3" /> Synced
            </span>
          ) : app.sync_status === 'failed' ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-red-500/10 text-red-400 border border-red-500/30 font-bold">
              <XCircle className="w-3 h-3" /> Failed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30 font-bold">
              <Clock className="w-3 h-3" /> Sync Pending
            </span>
          )}

          <button
            type="button"
            disabled={resyncingId === app.id}
            onClick={() => onSingleResync(app)}
            className="p-1 rounded-lg bg-white/5 hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-300 border border-white/10 cursor-pointer"
            title="Manual Resync"
          >
            <RefreshCw className={`w-3 h-3 ${resyncingId === app.id ? 'animate-spin text-cyan-400' : ''}`} />
          </button>
        </div>

        {app.status === 'accepted' && (
          <div className="flex items-center gap-1 ml-auto">
            {app.acceptance_email_status === 'sent' ? (
              <span className="text-emerald-400 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" /> Email Sent
              </span>
            ) : app.acceptance_email_status === 'sending' ? (
              <span className="text-cyan-400 font-bold flex items-center gap-1">
                <RefreshCw className="w-3 h-3 animate-spin" /> Email Sending
              </span>
            ) : (
              <span className="text-slate-400 font-medium flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate-400" /> Email Pending
              </span>
            )}
          </div>
        )}
      </div>

      {/* Custom Answers Chips */}
      {app.answers === undefined || app.answers === null ? (
        <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[11px] font-mono">
          <span className="text-slate-400">Custom Responses:</span>
          <button
            type="button"
            onClick={() => onView(app)}
            className="text-cyan-400 hover:text-cyan-300 underline font-medium cursor-pointer"
          >
            View in Details
          </button>
        </div>
      ) : answerEntries.length > 0 ? (
        <div className="space-y-1 pt-2 border-t border-white/5">
          {answerEntries.slice(0, 2).map(([k, v]) => (
            <CustomAnswerChip key={k} answerKey={k} val={v} customQuestions={customQuestions} />
          ))}
        </div>
      ) : null}

      {/* Action Buttons Row */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onView(app)}
          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-cyan-500/20 text-cyan-300 border border-white/10 text-xs font-mono flex items-center gap-1 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" /> View
        </button>
        <button
          type="button"
          onClick={() => onEditNotes(app)}
          className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-purple-500/20 text-purple-300 border border-white/10 text-xs font-mono flex items-center gap-1 cursor-pointer"
        >
          <Edit className="w-3.5 h-3.5" /> Notes
        </button>
        <button
          type="button"
          onClick={() => onDeleteConfirm(app)}
          className="px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 text-xs font-mono flex items-center gap-1 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" /> Delete
        </button>
      </div>
    </div>
  );
});

CandidateMobileCard.displayName = 'CandidateMobileCard';

// ----------------------------------------------------------------------
// MAIN CANDIDATE APPLICATIONS WORKSPACE COMPONENT (FULL VIEWPORT WORKSPACE LAYOUT)
// ALL HOOKS ARE DECLARED UNCONDITIONALLY AT THE TOP LEVEL BEFORE ANY RETURN
// ----------------------------------------------------------------------
export const CandidateApplicationsModal: React.FC<CandidateApplicationsModalProps> = ({
  isOpen,
  onClose,
  selectedOpp,
  allCandidateApps,
  onUpdateApps,
  showToast
}) => {
  // 1. ALL useState HOOKS
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);

  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'shortlisted' | 'accepted' | 'rejected'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | 'last7' | 'last30' | 'thisMonth' | 'custom'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [deleteConfirmApp, setDeleteConfirmApp] = useState<CandidateApplication | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [bulkSyncConfirmOpen, setBulkSyncConfirmOpen] = useState(false);
  const [isSyncingBulk, setIsSyncingBulk] = useState(false);

  const [resyncingId, setResyncingId] = useState<string | null>(null);
  const [resendingEmailId, setResendingEmailId] = useState<string | null>(null);

  const [isRefreshing, setIsRefreshing] = useState(false);
  const [scopedOppApps, setScopedOppApps] = useState<CandidateApplication[] | null>(null);
  const [loadedFullOpp, setLoadedFullOpp] = useState<OpportunityProgram | null>(null);
  const [isLoadingOppQuestions, setIsLoadingOppQuestions] = useState(false);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [viewDetailApp, setViewDetailApp] = useState<CandidateApplication | null>(null);
  const [isEditingAnswers, setIsEditingAnswers] = useState(false);
  const [editedAnswersDraft, setEditedAnswersDraft] = useState<Record<string, any>>({});
  const [isSavingAnswers, setIsSavingAnswers] = useState(false);
  const [editNotesApp, setEditNotesApp] = useState<CandidateApplication | null>(null);
  const [adminNoteText, setAdminNoteText] = useState('');

  // 2. ALL useEffect HOOKS
  useEffect(() => {
    setCurrentPage(1);
  }, [deferredSearchQuery, statusFilter, dateFilter, startDate, endDate, pageSize, selectedOpp]);

  const effectiveOpp = useMemo(() => {
    if (loadedFullOpp && loadedFullOpp.id === selectedOpp?.id) {
      return loadedFullOpp;
    }
    return selectedOpp;
  }, [loadedFullOpp, selectedOpp]);

  // 3. ALL useMemo HOOKS
  const programApps = useMemo(() => {
    if (!selectedOpp) return [];
    if (scopedOppApps !== null) {
      return scopedOppApps;
    }
    return (allCandidateApps || []).filter((a) => a.opportunity_id === selectedOpp.id);
  }, [scopedOppApps, allCandidateApps, selectedOpp]);

  const summaryCounts = useMemo(() => {
    let total = 0;
    let pending = 0;
    let accepted = 0;
    let rejected = 0;
    let shortlisted = 0;

    for (let i = 0; i < programApps.length; i++) {
      total++;
      const st = programApps[i].status;
      if (st === 'pending') pending++;
      else if (st === 'accepted') accepted++;
      else if (st === 'rejected') rejected++;
      else if (st === 'shortlisted') shortlisted++;
    }

    return { total, pending, accepted, rejected, shortlisted };
  }, [programApps]);

  const filteredApps = useMemo(() => {
    if (!selectedOpp) return [];

    const q = deferredSearchQuery.toLowerCase().trim();
    const hasSearch = q !== '';
    const now = new Date();
    const nowTime = now.getTime();

    let startMs = 0;
    let endMs = 0;
    if (dateFilter === 'custom') {
      if (startDate) startMs = new Date(startDate).getTime();
      if (endDate) {
        const e = new Date(endDate);
        e.setHours(23, 59, 59, 999);
        endMs = e.getTime();
      }
    }

    return programApps.filter((app) => {
      // Status filter
      if (statusFilter !== 'all' && app.status !== statusFilter) {
        return false;
      }

      // Search query filter
      if (hasSearch) {
        const appId = (app.applicant_id || `APP-2026-${app.id.substring(0, 4)}`).toLowerCase();
        const name = (app.applicant_name || '').toLowerCase();
        const email = (app.applicant_email || '').toLowerCase();
        const phone = (app.applicant_phone || '').toLowerCase();
        const refCode = (app.referral_code || '').toLowerCase();
        const refName = (app.referrer_name || '').toLowerCase();

        if (
          !name.includes(q) &&
          !email.includes(q) &&
          !phone.includes(q) &&
          !appId.includes(q) &&
          !refCode.includes(q) &&
          !refName.includes(q)
        ) {
          return false;
        }
      }

      // Date filter
      if (dateFilter !== 'all' && app.created_at) {
        const appDate = new Date(app.created_at);
        const appTime = appDate.getTime();

        if (dateFilter === 'today') {
          const isToday =
            appDate.getDate() === now.getDate() &&
            appDate.getMonth() === now.getMonth() &&
            appDate.getFullYear() === now.getFullYear();
          if (!isToday) return false;
        } else if (dateFilter === 'last7') {
          if (nowTime - appTime > 7 * 24 * 3600 * 1000) return false;
        } else if (dateFilter === 'last30') {
          if (nowTime - appTime > 30 * 24 * 3600 * 1000) return false;
        } else if (dateFilter === 'thisMonth') {
          const isSameMonth =
            appDate.getMonth() === now.getMonth() && appDate.getFullYear() === now.getFullYear();
          if (!isSameMonth) return false;
        } else if (dateFilter === 'custom') {
          if (startMs && appTime < startMs) return false;
          if (endMs && appTime > endMs) return false;
        }
      }

      return true;
    });
  }, [programApps, statusFilter, deferredSearchQuery, dateFilter, startDate, endDate, selectedOpp]);

  const exportDataset = useMemo(() => {
    return programApps.map((app) => {
      const flat: Record<string, any> = {
        applicant_id: app.applicant_id || `APP-2026-${app.id.substring(0, 4)}`,
        applicant_name: app.applicant_name,
        applicant_email: app.applicant_email,
        applicant_phone: app.applicant_phone,
        opportunity_title: app.opportunity_title,
        status: app.status.toUpperCase(),
        referral_name: app.referral_code ? (app.referrer_name ? `Ref: ${app.referral_code} (${app.referrer_name})` : `Ref: ${app.referral_code}`) : 'Direct',
        sync_status: app.sync_status || 'synced',
        created_at: app.created_at || new Date().toISOString(),
      };
      if (app.answers && typeof app.answers === 'object') {
        Object.entries(app.answers).forEach(([k, v]) => {
          flat[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
        });
      }
      return flat;
    });
  }, [programApps]);

  const exportFilteredDataset = useMemo(() => {
    return filteredApps.map((app) => {
      const flat: Record<string, any> = {
        applicant_id: app.applicant_id || `APP-2026-${app.id.substring(0, 4)}`,
        applicant_name: app.applicant_name,
        applicant_email: app.applicant_email,
        applicant_phone: app.applicant_phone,
        opportunity_title: app.opportunity_title,
        status: app.status.toUpperCase(),
        referral_name: app.referral_code ? (app.referrer_name ? `Ref: ${app.referral_code} (${app.referrer_name})` : `Ref: ${app.referral_code}`) : 'Direct',
        sync_status: app.sync_status || 'synced',
        created_at: app.created_at || new Date().toISOString(),
      };
      if (app.answers && typeof app.answers === 'object') {
        Object.entries(app.answers).forEach(([k, v]) => {
          flat[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
        });
      }
      return flat;
    });
  }, [filteredApps]);

  // 4. ALL useCallback HOOKS (DECLARED UNCONDITIONALLY HERE BEFORE ANY RETURN)
  const applyScopedUpdate = useCallback(
    (oppId: string, updatedList: CandidateApplication[]) => {
      const scopedForOpp = (updatedList || []).filter((a) => a.opportunity_id === oppId);
      setScopedOppApps(scopedForOpp);
      const otherOpps = (allCandidateApps || []).filter((a) => a.opportunity_id !== oppId);
      onUpdateApps([...scopedForOpp, ...otherOpps]);
    },
    [allCandidateApps, onUpdateApps]
  );

  const handleRefreshApplications = useCallback(async (isSilent = false) => {
    if (isRefreshing || !selectedOpp) return;
    try {
      setIsRefreshing(true);
      if (!isSilent) {
        showToast('Refreshing applications...', 'info');
      }
      const updatedList = await getStoredCandidateApplications(selectedOpp.id, true);
      applyScopedUpdate(selectedOpp.id, updatedList);
      if (!isSilent) {
        showToast('Applications refreshed', 'success');
      }
    } catch (err: any) {
      if (!isSilent) {
        showToast(`Refresh failed: ${err.message}`, 'error');
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, selectedOpp, applyScopedUpdate, showToast]);

  // Automatically fetch complete, untruncated applications AND full opportunity custom_questions when modal opens
  useEffect(() => {
    if (!isOpen || !selectedOpp?.id) {
      setScopedOppApps(null);
      setLoadedFullOpp(null);
      setIsLoadingOppQuestions(false);
      return;
    }
    let active = true;
    setScopedOppApps(null);
    setLoadedFullOpp(null);

    const hasCachedQuestions =
      Array.isArray(selectedOpp.custom_questions) && selectedOpp.custom_questions.length > 0;
    if (!hasCachedQuestions) {
      setIsLoadingOppQuestions(true);
    }

    getStoredCandidateApplications(selectedOpp.id, true)
      .then((list) => {
        if (!active) return;
        const scopedForOpp = (list || []).filter((a) => a.opportunity_id === selectedOpp.id);
        setScopedOppApps(scopedForOpp);
      })
      .catch(() => {});

    // Always hydrate full opportunity schema on-demand (paginated lists omit custom_questions to save egress)
    getAdminOpportunityById(selectedOpp.id)
      .then((fullOpp) => {
        if (!active) return;
        if (fullOpp) {
          setLoadedFullOpp(fullOpp);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingOppQuestions(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, selectedOpp?.id]);

  // 120s Conservative Background Polling Fallback & Visibility Handler (Active ONLY when modal is open)
  useEffect(() => {
    if (!isOpen || !selectedOpp) return;

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && !isRefreshing) {
        handleRefreshApplications(true);
      }
    }, 120000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isOpen && selectedOpp && !isRefreshing) {
        handleRefreshApplications(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isOpen, selectedOpp, isRefreshing, handleRefreshApplications]);

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setStatusFilter('all');
    setDateFilter('all');
    setStartDate('');
    setEndDate('');
    setCurrentPage(1);
    showToast('Filters cleared', 'info');
  }, [showToast]);

  const handleView = useCallback(async (app: CandidateApplication) => {
    setIsEditingAnswers(false);
    setEditedAnswersDraft({});
    setViewDetailApp(app);
    try {
      setLoadingDetailId(app.id);
      const fullDetail = await getSingleCandidateApplicationById(app.id);
      if (fullDetail) {
        setViewDetailApp((prev) => (prev && prev.id === app.id ? fullDetail : prev));
      }
    } catch (_) {
    } finally {
      setLoadingDetailId(null);
    }
  }, []);

  const handleStartEditAnswers = useCallback(async () => {
    if (!viewDetailApp) return;
    let targetOpp = effectiveOpp;

    if ((!Array.isArray(targetOpp?.custom_questions) || targetOpp.custom_questions.length === 0) && selectedOpp?.id) {
      try {
        setIsLoadingOppQuestions(true);
        const fullOpp = await getAdminOpportunityById(selectedOpp.id);
        if (fullOpp) {
          setLoadedFullOpp(fullOpp);
          targetOpp = fullOpp;
        }
      } catch (_) {
      } finally {
        setIsLoadingOppQuestions(false);
      }
    }

    const rawAnswers = viewDetailApp.answers || {};
    const draft: Record<string, any> = {};
    const consumedKeys = new Set<string>();
    const questions = Array.isArray(targetOpp?.custom_questions) ? targetOpp.custom_questions : [];

    questions.forEach((q: any, idx: number) => {
      if (!q) return;
      const qLabel = (q.label && String(q.label).trim()) || q.id || q.key || `Question #${idx + 1}`;
      const match = findAnswerForQuestion(rawAnswers, q, idx);
      if (match.matchedKey) {
        consumedKeys.add(match.matchedKey);
      }
      const normTarget = normalizeQuestionKey(qLabel);
      if (normTarget) {
        Object.keys(rawAnswers).forEach((k) => {
          if (normalizeQuestionKey(k) === normTarget) consumedKeys.add(k);
        });
      }

      const rawType = String(q.type || 'text').toLowerCase().trim();
      const isMultiselect = ['multiselect', 'multi_select', 'multiple_choice', 'multiple-choice', 'checkboxes'].includes(rawType);
      const isCheckbox = rawType === 'checkbox';

      if (isMultiselect) {
        if (Array.isArray(match.value)) {
          draft[qLabel] = match.value.map((v: any) => String(v));
        } else if (typeof match.value === 'string' && match.value.trim()) {
          try {
            const parsed = JSON.parse(match.value);
            draft[qLabel] = Array.isArray(parsed)
              ? parsed.map((v: any) => String(v))
              : match.value.split(',').map((s) => s.trim()).filter(Boolean);
          } catch {
            draft[qLabel] = match.value.split(',').map((s) => s.trim()).filter(Boolean);
          }
        } else {
          draft[qLabel] = [];
        }
      } else if (isCheckbox) {
        draft[qLabel] = Boolean(
          match.value === true ||
          String(match.value || '').toLowerCase() === 'true' ||
          String(match.value || '').toLowerCase() === 'yes'
        );
      } else {
        draft[qLabel] = match.value !== undefined && match.value !== null ? String(match.value) : '';
      }
    });

    // Preserve any legacy answer keys not present in current custom_questions
    Object.entries(rawAnswers).forEach(([k, v]) => {
      if (!consumedKeys.has(k)) {
        draft[k] = v !== undefined && v !== null ? (typeof v === 'object' ? JSON.stringify(v) : String(v)) : '';
      }
    });

    setEditedAnswersDraft(draft);
    setIsEditingAnswers(true);
  }, [viewDetailApp, effectiveOpp, selectedOpp?.id]);

  const handleSaveEditedAnswers = useCallback(async () => {
    if (!viewDetailApp || isSavingAnswers) return;
    try {
      setIsSavingAnswers(true);
      const res = await updateCandidateApplicationAnswers(viewDetailApp.id, editedAnswersDraft);

      if (res.unchanged) {
        showToast('No answer changes were made.', 'info');
        setIsEditingAnswers(false);
        return;
      }

      const updatedRecord: CandidateApplication = res.record || {
        ...viewDetailApp,
        answers: { ...(viewDetailApp.answers || {}), ...editedAnswersDraft },
        updated_at: new Date().toISOString(),
      };

      setViewDetailApp(updatedRecord);
      setIsEditingAnswers(false);

      if (selectedOpp) {
        const currentScoped = (scopedOppApps !== null ? scopedOppApps : allCandidateApps || []).filter(
          (a) => a.opportunity_id === selectedOpp.id
        );
        const nextScoped = currentScoped.map((a) => (a.id === updatedRecord.id ? { ...a, ...updatedRecord } : a));
        applyScopedUpdate(selectedOpp.id, nextScoped);
      } else {
        const nextAll = (allCandidateApps || []).map((a) => (a.id === updatedRecord.id ? { ...a, ...updatedRecord } : a));
        onUpdateApps(nextAll);
      }

      showToast(
        `Updated ${res.changedFields.length || 1} answer(s) for ${viewDetailApp.applicant_name} & synced to Google Sheets.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.response?.data?.error || err?.message || 'Failed to update answers.', 'error');
    } finally {
      setIsSavingAnswers(false);
    }
  }, [viewDetailApp, isSavingAnswers, editedAnswersDraft, selectedOpp, scopedOppApps, allCandidateApps, applyScopedUpdate, onUpdateApps, showToast]);

  const handleEditNotes = useCallback((app: CandidateApplication) => {
    setEditNotesApp(app);
    setAdminNoteText(app.admin_notes || '');
  }, []);

  const handleDeleteConfirm = useCallback((app: CandidateApplication) => {
    setDeleteConfirmApp(app);
  }, []);

  const handleStatusChange = useCallback(async (app: CandidateApplication, newStatus: string) => {
    try {
      showToast(`Updating status for ${app.applicant_name}...`, 'info');
      const updatedList = await updateCandidateApplicationStatus(app.id, { status: newStatus as any }, selectedOpp?.id);
      if (selectedOpp) {
        applyScopedUpdate(selectedOpp.id, updatedList);
      } else {
        onUpdateApps(updatedList);
      }
      showToast(`Updated candidate "${app.applicant_name}" status to ${newStatus.toUpperCase()}`, 'success');
    } catch (err: any) {
      showToast(`Failed to update status: ${err.message}`, 'error');
    }
  }, [selectedOpp, applyScopedUpdate, onUpdateApps, showToast]);

  const handleSingleResync = useCallback(async (app: CandidateApplication) => {
    if (!selectedOpp) return;
    try {
      setResyncingId(app.id);
      showToast(`Resyncing candidate ${app.applicant_name} to Google Sheets...`, 'info');
      const res = await resyncSingleCandidateApplication(app.id);
      const updatedList = await getStoredCandidateApplications(selectedOpp.id, true);
      applyScopedUpdate(selectedOpp.id, updatedList);
      if (res.success) {
        showToast(res.message, 'success');
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(`Resync failed: ${err.message}`, 'error');
    } finally {
      setResyncingId(null);
    }
  }, [selectedOpp, applyScopedUpdate, showToast]);

  const handleBulkResync = useCallback(async () => {
    if (!selectedOpp) return;
    try {
      setIsSyncingBulk(true);
      setBulkSyncConfirmOpen(false);
      showToast('Synchronizing applications to Google Sheets...', 'info');
      const result = await resyncOpportunityApplicationsBulk(selectedOpp.id);
      const updatedList = await getStoredCandidateApplications(selectedOpp.id, true);
      applyScopedUpdate(selectedOpp.id, updatedList);
      if (result.success) {
        showToast(result.message, 'success');
      } else {
        showToast(result.message, 'error');
      }
    } catch (err: any) {
      showToast(`Bulk resync failed: ${err.message}`, 'error');
    } finally {
      setIsSyncingBulk(false);
    }
  }, [selectedOpp, applyScopedUpdate, showToast]);

  const handleResendEmail = useCallback(async (app: CandidateApplication) => {
    if (!selectedOpp) return;
    try {
      setResendingEmailId(app.id);
      showToast(`Resending acceptance email to ${app.applicant_email}...`, 'info');
      const res = await resendCandidateAcceptanceEmail(app.id);
      if (res.success) {
        showToast(`Resent acceptance email to ${app.applicant_email}`, 'success');
        const updatedList = await getStoredCandidateApplications(selectedOpp.id, true);
        applyScopedUpdate(selectedOpp.id, updatedList);
      } else {
        showToast(`Acceptance email resend failed: ${res.message}`, 'error');
      }
    } catch (err: any) {
      showToast(`Resend failed: ${err.message}`, 'error');
    } finally {
      setResendingEmailId(null);
    }
  }, [selectedOpp, applyScopedUpdate, showToast]);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteConfirmApp) return;
    try {
      setIsDeleting(true);
      showToast(`Deleting application for ${deleteConfirmApp.applicant_name}...`, 'info');
      const updatedList = await deleteCandidateApplication(deleteConfirmApp.id, selectedOpp?.id);
      if (selectedOpp) {
        applyScopedUpdate(selectedOpp.id, updatedList);
      } else {
        onUpdateApps(updatedList);
      }
      showToast(`Candidate application for "${deleteConfirmApp.applicant_name}" deleted`, 'success');
      setDeleteConfirmApp(null);
    } catch (err: any) {
      showToast(`Failed to delete application: ${err.message}`, 'error');
    } finally {
      setIsDeleting(false);
    }
  }, [deleteConfirmApp, selectedOpp, applyScopedUpdate, onUpdateApps, showToast]);

  const handleSaveNotes = useCallback(async () => {
    if (!editNotesApp) return;
    try {
      showToast('Saving admin notes...', 'info');
      const updatedList = await updateCandidateApplicationStatus(
        editNotesApp.id,
        { admin_notes: adminNoteText },
        selectedOpp?.id
      );
      if (selectedOpp) {
        applyScopedUpdate(selectedOpp.id, updatedList);
      } else {
        onUpdateApps(updatedList);
      }
      showToast('Admin notes saved successfully', 'success');
      setEditNotesApp(null);
    } catch (err: any) {
      showToast(`Failed to save notes: ${err.message}`, 'error');
    }
  }, [editNotesApp, adminNoteText, selectedOpp, applyScopedUpdate, onUpdateApps, showToast]);

  // =========================================================================
  // ABSOLUTELY NO HOOKS BELOW THIS LINE! SAFE EARLY RETURN
  // =========================================================================
  if (!isOpen || !selectedOpp) return null;

  // Pagination calculations
  const totalFilteredCount = filteredApps.length;
  const totalPages = Math.max(1, Math.ceil(totalFilteredCount / pageSize));
  const validCurrentPage = Math.min(currentPage, totalPages);
  const startIndex = (validCurrentPage - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalFilteredCount);
  const paginatedApps = filteredApps.slice(startIndex, endIndex);

  return createPortal(
    /* ========================================================================= */
    /* FULL VIEWPORT CANDIDATE APPLICATIONS WORKSPACE (NO FLOATING MODAL CARD)  */
    /* ========================================================================= */
    <div className="fixed inset-0 z-[99999] w-full h-full min-h-screen bg-[#080c14] text-slate-100 flex flex-col overflow-hidden font-sans">
      {/* ========================================================= */}
      {/* FULL WIDTH WORKSPACE HEADER */}
      {/* ========================================================= */}
      <header className="px-4 sm:px-6 lg:px-8 py-4 bg-[#0c101c] border-b border-white/10 shrink-0 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-md">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-display text-white flex items-center gap-2.5">
            <FileSpreadsheet className="w-6 h-6 text-cyan-400" />
            Candidate Applications
          </h2>
          <div className="flex items-center gap-2 text-xs font-mono text-cyan-300 mt-1">
            <span className="text-slate-400 font-medium">Zenemoo</span>
            <span className="text-slate-600">•</span>
            <span className="text-white font-bold">{selectedOpp.title}</span>
            {selectedOpp.partner_name && (
              <>
                <span className="text-slate-600">•</span>
                <span className="text-cyan-400 font-mono">({selectedOpp.partner_name})</span>
              </>
            )}
            <span className="text-slate-600">•</span>
            <span className="text-emerald-400 font-semibold">Workspace</span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Refresh Applications */}
          <button
            type="button"
            disabled={isRefreshing}
            onClick={() => handleRefreshApplications(false)}
            className="px-3.5 py-2 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-mono font-bold flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50 transition-all shadow-sm"
            title="Fetch latest candidate applications and status counts from database"
          >
            <RefreshCw className={`w-4 h-4 text-cyan-400 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh Applications'}</span>
          </button>

          {/* Open Google Sheet */}
          <a
            href="https://docs.google.com/spreadsheets/d/1TRWH_zKjTtEiUAmQSS0XsA6_OtKc57FtMaDMeoIfjMs/edit?usp=sharing"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-mono font-bold flex items-center gap-2 cursor-pointer active:scale-95 transition-all"
            title="Open Zenemoo Google Sheet in new tab"
          >
            <ExternalLink className="w-4 h-4 text-emerald-400" />
            <span>Open Google Sheet</span>
          </a>

          {/* Sync All */}
          <button
            type="button"
            disabled={isSyncingBulk}
            onClick={() => setBulkSyncConfirmOpen(true)}
            className="px-3.5 py-2 rounded-xl bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 text-xs font-mono font-bold flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50 transition-all"
            title="Bulk sync candidate applications to Google Sheets"
          >
            <RefreshCw className={`w-4 h-4 text-purple-400 ${isSyncingBulk ? 'animate-spin' : ''}`} />
            <span>Sync All</span>
          </button>

          {/* Export Applications */}
          <ExportButton
            sectionId="candidate-applications"
            sectionName={selectedOpp ? `Candidate Applications — ${selectedOpp.title}` : 'Candidate Applications'}
            dataset={exportDataset}
            filteredDataset={exportFilteredDataset}
            label="Export"
            className="px-3.5 py-2 text-xs"
            showToast={(msg) => showToast(msg, 'info')}
          />

          {/* Close / Back Button */}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 cursor-pointer border border-white/10 ml-1 transition-colors"
            aria-label="Close workspace"
            title="Back to Admin Dashboard"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* ========================================================= */}
      {/* MAIN WORKSPACE BODY — SINGLE NATIVE FULL VIEWPORT SCROLL  */}
      {/* ========================================================= */}
      <main
        className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 bg-[#080c14] overscroll-contain"
        style={{ contain: 'content' }}
      >
        {/* ========================================================= */}
        {/* SEARCH AND FILTER BAR */}
        {/* ========================================================= */}
        <div className="p-4 sm:p-5 rounded-2xl border border-white/10 bg-[#0d121f] space-y-3 w-full shadow-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
            {/* Search Bar */}
            <div className="lg:col-span-4 relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, email or ID..."
                className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-slate-900/90 border border-white/15 text-white placeholder:text-slate-500 text-xs font-mono focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Status Filter */}
            <div className="lg:col-span-3">
              <div className="relative">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-cyan-500 cursor-pointer appearance-none pr-8 font-bold"
                >
                  <option value="all" className="bg-slate-900">All Statuses</option>
                  <option value="pending" className="bg-slate-900 text-amber-400">Pending</option>
                  <option value="shortlisted" className="bg-slate-900 text-cyan-400">Shortlisted</option>
                  <option value="accepted" className="bg-slate-900 text-emerald-400">Accepted</option>
                  <option value="rejected" className="bg-slate-900 text-red-400">Rejected</option>
                </select>
                <Filter className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Date Filter */}
            <div className="lg:col-span-3">
              <div className="relative">
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-white/15 text-white font-mono text-xs focus:outline-none focus:border-cyan-500 cursor-pointer appearance-none pr-8 font-bold"
                >
                  <option value="all" className="bg-slate-900">Select Date Range (All Time)</option>
                  <option value="today" className="bg-slate-900">Today</option>
                  <option value="last7" className="bg-slate-900">Last 7 Days</option>
                  <option value="last30" className="bg-slate-900">Last 30 Days</option>
                  <option value="thisMonth" className="bg-slate-900">This Month</option>
                  <option value="custom" className="bg-slate-900">Custom Range...</option>
                </select>
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
            </div>

            {/* Clear Filters Button */}
            <div className="lg:col-span-2 flex items-center justify-end">
              <button
                type="button"
                onClick={handleClearFilters}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-xs font-mono font-bold flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Clear Filters</span>
              </button>
            </div>
          </div>

          {/* Custom Date Range Picker */}
          {dateFilter === 'custom' && (
            <div className="pt-2 border-t border-white/5 flex flex-wrap items-center gap-3 text-xs font-mono">
              <span className="text-slate-400">From:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white focus:outline-none focus:border-cyan-500"
              />
              <span className="text-slate-400">To:</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          )}
        </div>

        {/* ========================================================= */}
        {/* SUMMARY STAT CARDS GRID */}
        {/* ========================================================= */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 w-full">
          {/* Total Applications Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-cyan-500/20 bg-[#0d121f] flex items-center justify-between shadow-sm">
            <div className="space-y-1">
              <div className="text-xs font-mono uppercase tracking-wider text-cyan-400 font-semibold flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 text-cyan-400" />
                Total Applications
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-display text-white">
                {summaryCounts.total}
              </div>
              <p className="text-[11px] font-mono text-slate-400">All applications received</p>
            </div>
            <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
              <Users className="w-6 h-6" />
            </div>
          </div>

          {/* Pending Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-amber-500/20 bg-[#0d121f] flex items-center justify-between shadow-sm">
            <div className="space-y-1">
              <div className="text-xs font-mono uppercase tracking-wider text-amber-400 font-semibold flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                Pending
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-display text-amber-300">
                {summaryCounts.pending}
              </div>
              <p className="text-[11px] font-mono text-slate-400">Awaiting review</p>
            </div>
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Clock className="w-6 h-6" />
            </div>
          </div>

          {/* Accepted Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-emerald-500/20 bg-[#0d121f] flex items-center justify-between shadow-sm">
            <div className="space-y-1">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-400 font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Accepted
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-display text-emerald-300">
                {summaryCounts.accepted}
              </div>
              <p className="text-[11px] font-mono text-slate-400">Candidates accepted</p>
            </div>
            <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <CheckCircle2 className="w-6 h-6" />
            </div>
          </div>

          {/* Rejected Card */}
          <div className="p-4 sm:p-5 rounded-2xl border border-red-500/20 bg-[#0d121f] flex items-center justify-between shadow-sm">
            <div className="space-y-1">
              <div className="text-xs font-mono uppercase tracking-wider text-red-400 font-semibold flex items-center gap-1.5">
                <XCircle className="w-3.5 h-3.5 text-red-400" />
                Rejected
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold font-display text-red-300">
                {summaryCounts.rejected}
              </div>
              <p className="text-[11px] font-mono text-slate-400">Not selected</p>
            </div>
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400">
              <XCircle className="w-6 h-6" />
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* DESKTOP TABLE VIEW (MD & UP) */}
        {/* ========================================================= */}
        <div className="hidden md:block w-full">
          {filteredApps.length === 0 ? (
            <div className="p-12 text-center rounded-3xl border border-white/10 bg-[#0d121f] space-y-4 w-full">
              <User className="w-12 h-12 text-slate-500 mx-auto" />
              <h4 className="text-lg font-bold text-white">No Applications Found</h4>
              <p className="text-xs font-mono text-slate-400 max-w-md mx-auto">
                Try changing your search terms or status/date filters to view matching candidate entries.
              </p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-5 py-2.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-mono font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Clear Filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#0d121f] w-full">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-white/[0.03] text-slate-300 border-b border-white/10 uppercase text-[10px] tracking-wider font-bold">
                  <tr>
                    <th className="p-4">Application ID</th>
                    <th className="p-4">Applicant Name</th>
                    <th className="p-4">Contact Info</th>
                    <th className="p-4">Custom Form Answers</th>
                    <th className="p-4">Sheet Sync</th>
                    <th className="p-4">Status</th>
                    <th className="p-4">Date</th>
                    <th className="p-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-slate-200">
                  {paginatedApps.map((app) => (
                    <CandidateTableRow
                      key={app.id}
                      app={app}
                      customQuestions={effectiveOpp?.custom_questions}
                      resyncingId={resyncingId}
                      resendingEmailId={resendingEmailId}
                      onView={handleView}
                      onEditNotes={handleEditNotes}
                      onDeleteConfirm={handleDeleteConfirm}
                      onStatusChange={handleStatusChange}
                      onSingleResync={handleSingleResync}
                      onResendEmail={handleResendEmail}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ========================================================= */}
        {/* MOBILE APPLICATION CARDS (STACKED VIEW FOR MOBILE) */}
        {/* ========================================================= */}
        <div className="block md:hidden space-y-4 w-full">
          {filteredApps.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-white/10 bg-[#0d121f] space-y-3 w-full">
              <User className="w-10 h-10 text-slate-500 mx-auto" />
              <h4 className="text-base font-bold text-white">No Applications Found</h4>
              <p className="text-xs font-mono text-slate-400">Try clearing filters or search.</p>
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-4 py-2 rounded-xl bg-cyan-500/10 text-cyan-300 border border-cyan-500/30 text-xs font-mono font-bold"
              >
                Clear Filters
              </button>
            </div>
          ) : (
            paginatedApps.map((app) => (
              <CandidateMobileCard
                key={app.id}
                app={app}
                customQuestions={effectiveOpp?.custom_questions}
                resyncingId={resyncingId}
                resendingEmailId={resendingEmailId}
                onView={handleView}
                onEditNotes={handleEditNotes}
                onDeleteConfirm={handleDeleteConfirm}
                onStatusChange={handleStatusChange}
                onSingleResync={handleSingleResync}
                onResendEmail={handleResendEmail}
              />
            ))
          )}
        </div>

        {/* ========================================================= */}
        {/* PAGINATION FOOTER */}
        {/* ========================================================= */}
        {totalFilteredCount > 0 && (
          <div className="p-4 rounded-2xl border border-white/10 bg-[#0d121f] flex flex-col sm:flex-row items-center justify-between gap-4 font-mono text-xs text-slate-400 w-full">
            <div>
              Showing <span className="text-white font-bold">{startIndex + 1}</span> to{' '}
              <span className="text-white font-bold">{endIndex}</span> of{' '}
              <span className="text-cyan-400 font-bold">{totalFilteredCount}</span> applications
            </div>

            <div className="flex items-center gap-3">
              {/* Page Size Selector */}
              <div className="flex items-center gap-1.5">
                <span>Show:</span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 border border-white/15 text-white focus:outline-none text-xs font-bold cursor-pointer"
                >
                  <option value={10}>10 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>

              {/* Navigation Buttons */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={validCurrentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalPages || Math.abs(p - validCurrentPage) <= 1)
                  .map((p, idx, arr) => {
                    const prev = arr[idx - 1];
                    const showEllipsis = prev && p - prev > 1;

                    return (
                      <React.Fragment key={p}>
                        {showEllipsis && <span className="px-1 text-slate-600">...</span>}
                        <button
                          type="button"
                          onClick={() => setCurrentPage(p)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold font-mono cursor-pointer ${
                            p === validCurrentPage
                              ? 'bg-cyan-500 text-slate-950 font-extrabold shadow-md shadow-cyan-500/20'
                              : 'bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10'
                          }`}
                        >
                          {p}
                        </button>
                      </React.Fragment>
                    );
                  })}

                <button
                  type="button"
                  disabled={validCurrentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white disabled:opacity-30 disabled:cursor-not-allowed border border-white/10 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* ========================================================= */}
      {/* DELETE CONFIRMATION MODAL OVERLAY (CENTERED IN VIEWPORT) */}
      {/* ========================================================= */}
      {deleteConfirmApp && (
        <div className="fixed inset-0 z-[100050] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0d121f] border border-red-500/30 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl shadow-red-500/10 space-y-5 text-slate-100 relative">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold font-display text-white">Delete Application?</h3>
                <p className="text-xs font-mono text-slate-400">Action cannot be undone</p>
              </div>
            </div>

            <div className="bg-white/[0.02] p-4 rounded-xl border border-white/10 space-y-2 text-xs font-mono">
              <p className="text-slate-300">
                Are you sure you want to delete the job application for candidate{' '}
                <span className="text-white font-bold">{deleteConfirmApp.applicant_name}</span>?
              </p>
              <div className="text-slate-400 text-[11px]">
                ID: <span className="text-cyan-400 font-bold">{deleteConfirmApp.applicant_id || `APP-2026-${deleteConfirmApp.id.substring(0, 4)}`}</span>
              </div>
              <div className="text-slate-400 text-[11px]">
                Email: <span className="text-cyan-300">{deleteConfirmApp.applicant_email}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteConfirmApp(null)}
                className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-500 hover:to-rose-500 text-white font-bold text-xs font-mono shadow-lg shadow-red-500/20 flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {isDeleting ? 'Deleting...' : 'Yes, Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* BULK SYNC CONFIRMATION MODAL OVERLAY */}
      {/* ========================================================= */}
      {bulkSyncConfirmOpen && (
        <div className="fixed inset-0 z-[100050] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0d121f] border border-purple-500/30 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl shadow-purple-500/10 space-y-5 text-slate-100">
            <div className="flex items-center gap-3">
              <div className="p-3 rounded-2xl bg-purple-500/10 border border-purple-500/20 text-purple-300 shrink-0">
                <RefreshCw className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold font-display text-white">Sync All Applications</h3>
                <p className="text-xs font-mono text-purple-300">Google Sheets Synchronization</p>
              </div>
            </div>

            <p className="text-xs font-mono text-slate-300">
              Do you want to sync all <span className="text-white font-bold">{programApps.length}</span> candidate applications for{' '}
              <span className="text-cyan-300 font-bold">"{selectedOpp.title}"</span> to Google Sheets?
            </p>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={isSyncingBulk}
                onClick={() => setBulkSyncConfirmOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSyncingBulk}
                onClick={handleBulkResync}
                className="px-6 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs font-mono shadow-lg shadow-purple-500/20 flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${isSyncingBulk ? 'animate-spin' : ''}`} />
                {isSyncingBulk ? 'Syncing...' : `Sync ${programApps.length} Applications`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* VIEW FULL CANDIDATE DETAILS MODAL OVERLAY */}
      {/* ========================================================= */}
      {viewDetailApp && (
        <div className="fixed inset-0 z-[100050] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0d121f] border border-cyan-500/30 rounded-3xl p-6 sm:p-8 max-w-2xl w-full shadow-2xl shadow-cyan-500/10 space-y-6 text-slate-100 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h3 className="text-xl font-bold font-sans text-white flex items-center gap-2">
                  <span>{viewDetailApp.applicant_name}</span>
                  {loadingDetailId === viewDetailApp.id && (
                    <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
                  )}
                </h3>
                <div className="text-xs font-mono text-cyan-400">
                  {viewDetailApp.applicant_id || `APP-2026-${viewDetailApp.id.substring(0, 4)}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsEditingAnswers(false);
                  setViewDetailApp(null);
                }}
                className="p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Applicant Core Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono bg-white/[0.02] p-4 rounded-2xl border border-white/10">
              <div>
                <span className="text-slate-400 block">Email Address:</span>
                <span className="text-white font-bold">{viewDetailApp.applicant_email}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Phone Number:</span>
                <span className="text-white font-bold">{viewDetailApp.applicant_phone}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Program Opportunity:</span>
                <span className="text-cyan-300 font-bold">{viewDetailApp.opportunity_title}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Submitted On:</span>
                <span className="text-slate-200">{viewDetailApp.created_at ? new Date(viewDetailApp.created_at).toLocaleString() : 'N/A'}</span>
              </div>
              <div className="sm:col-span-2 pt-2 border-t border-white/5">
                <span className="text-slate-400 block">Referral Information:</span>
                {viewDetailApp.referral_code || viewDetailApp.referrer_name ? (
                  <span className="text-emerald-300 font-bold">
                    Referred by {viewDetailApp.referrer_name || 'Zenemoo Contributor'} (Code: {viewDetailApp.referral_code || '—'}) • Source: {viewDetailApp.referral_source || 'talent_hub'}
                  </span>
                ) : (
                  <span className="text-slate-400">Direct Application (No Referral)</span>
                )}
              </div>
            </div>

            {/* Status & Sync summary */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Current Status:</span>
                <span className="px-3 py-1 rounded-lg uppercase font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                  {viewDetailApp.status}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Sheets Sync:</span>
                <span className="px-3 py-1 rounded-lg uppercase font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  {viewDetailApp.sync_status || 'synced'}
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-slate-400">Updated by:</span>
                {Array.isArray(viewDetailApp.status_history) && viewDetailApp.status_history.length > 0 ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {viewDetailApp.status_history.slice(-2).map((entry, idx, arr) => {
                      const actionText =
                        entry.action === 'answers_edited'
                          ? 'Answers edited'
                          : entry.action === 'notes'
                          ? 'Notes edited'
                          : entry.action === 'status_and_notes'
                          ? `${(entry.status || '').toUpperCase()} + Notes`
                          : (entry.status || 'updated').toUpperCase();
                      const timeText = entry.at
                        ? new Date(entry.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
                        : '';
                      const fieldsHint =
                        Array.isArray(entry.edited_fields) && entry.edited_fields.length > 0
                          ? ` • Edited: ${entry.edited_fields.join(', ')}`
                          : '';
                      return (
                        <React.Fragment key={`${entry.email || entry.name}_${idx}`}>
                          <span
                            className="px-2.5 py-1 rounded-lg bg-purple-500/15 text-purple-200 border border-purple-500/30 font-semibold text-[11px] flex items-center gap-1.5"
                            title={`${entry.name}${entry.email ? ` (${entry.email})` : ''} • ${actionText}${fieldsHint}${timeText ? ` • ${timeText}` : ''}`}
                          >
                            <span>{entry.name}</span>
                            <span className="text-[10px] text-purple-300/80 font-normal">
                              ({actionText})
                            </span>
                          </span>
                          {idx < arr.length - 1 && (
                            <span className="text-slate-500 font-bold">,</span>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg bg-white/5 text-slate-500 border border-white/10 text-[11px]">
                    —
                  </span>
                )}
              </div>
            </div>

            {/* Custom Form Answers */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold font-mono text-cyan-300 flex items-center gap-2">
                  <FileText className="w-4 h-4" /> Custom Form Answers
                </h4>
                {!isEditingAnswers ? (
                  <button
                    type="button"
                    onClick={handleStartEditAnswers}
                    disabled={loadingDetailId === viewDetailApp.id || isLoadingOppQuestions}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-xs font-mono font-bold transition-colors disabled:opacity-50 cursor-pointer"
                    title="Authority edit: fix wrong applicant answers (personal details remain locked)"
                  >
                    <Edit className="w-3.5 h-3.5" />
                    <span>{isLoadingOppQuestions ? 'Loading fields...' : 'Edit Answers'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingAnswers(false)}
                      disabled={isSavingAnswers}
                      className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-mono border border-white/10 cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEditedAnswers}
                      disabled={isSavingAnswers}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-mono font-bold shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingAnswers ? 'Saving...' : 'Save Answers'}</span>
                    </button>
                  </div>
                )}
              </div>

              {isEditingAnswers ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] font-mono text-amber-200">
                    <Lock className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    <span>Authority Edit Mode: Personal identity details above are locked. Saved edits are audited and synced to Google Sheets.</span>
                  </div>

                  <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                    {(() => {
                      const questions = Array.isArray(effectiveOpp?.custom_questions) ? effectiveOpp.custom_questions : [];
                      const consumedKeys = new Set<string>();
                      const renderedItems: React.ReactNode[] = [];

                      questions.forEach((q: any, idx: number) => {
                        if (!q) return;
                        const qLabel = (q.label && String(q.label).trim()) || q.id || q.key || `Question #${idx + 1}`;
                        consumedKeys.add(qLabel);
                        if (q.id) consumedKeys.add(String(q.id));
                        if (q.key) consumedKeys.add(String(q.key));
                        const normTarget = normalizeQuestionKey(qLabel);
                        Object.keys(editedAnswersDraft).forEach((dk) => {
                          if (normalizeQuestionKey(dk) === normTarget) consumedKeys.add(dk);
                        });

                        const currentVal = editedAnswersDraft[qLabel] ?? '';
                        const rawType = String(q.type || 'text').toLowerCase().trim();
                        const parsedOptions: string[] = Array.isArray(q.options)
                          ? q.options.map((o: any) => String(o).trim()).filter(Boolean)
                          : typeof q.options === 'string' && q.options.trim()
                          ? q.options.split(',').map((o: string) => o.trim()).filter(Boolean)
                          : [];

                        const isTextarea = rawType === 'textarea' || rawType === 'longtext' || rawType === 'paragraph';
                        const isMultiselect = ['multiselect', 'multi_select', 'multiple_choice', 'multiple-choice', 'checkboxes'].includes(rawType);
                        const isYesNo = ['yesno', 'yes_no', 'boolean'].includes(rawType);
                        const isCheckbox = rawType === 'checkbox';
                        const isSelect =
                          ['select', 'single_choice', 'single-choice', 'choice', 'dropdown', 'radio'].includes(rawType) ||
                          (!isTextarea && !isMultiselect && !isYesNo && !isCheckbox && parsedOptions.length > 0);

                        const customPlaceholder = (q.placeholder || '').trim();
                        const customHelperText = (q.helper_text || '').trim();

                        const updateDraftField = (val: any) =>
                          setEditedAnswersDraft((prev) => ({ ...prev, [qLabel]: val }));

                        renderedItems.push(
                          <div key={`edit_q_${idx}_${qLabel}`} className="bg-white/[0.04] p-3 rounded-xl border border-amber-500/20 space-y-2">
                            <div className="flex items-start justify-between gap-2 min-w-0">
                              <label className="text-xs font-mono text-slate-300 font-bold break-words min-w-0">
                                {renderTextWithLinks(qLabel)}
                              </label>
                              <QuestionInfoTooltip helperText={customHelperText} />
                            </div>

                            {isCheckbox ? (
                              <label className="flex items-center gap-2 text-xs font-sans text-slate-200 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(currentVal)}
                                  onChange={(e) => updateDraftField(e.target.checked)}
                                  className="w-4 h-4 rounded border-white/30 bg-black/40 text-cyan-500 focus:ring-0 cursor-pointer"
                                />
                                <span>{currentVal ? 'Checked (Yes)' : 'Unchecked (No)'}</span>
                              </label>
                            ) : isYesNo ? (
                              <select
                                value={String(currentVal)}
                                onChange={(e) => updateDraftField(e.target.value)}
                                className="w-full p-2.5 rounded-xl bg-[#080d19] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-500 font-sans"
                              >
                                <option value="">Select...</option>
                                <option value="Yes">Yes</option>
                                <option value="No">No</option>
                                {currentVal && currentVal !== 'Yes' && currentVal !== 'No' && (
                                  <option value={String(currentVal)}>{String(currentVal)}</option>
                                )}
                              </select>
                            ) : isSelect ? (
                              <select
                                value={String(currentVal)}
                                onChange={(e) => updateDraftField(e.target.value)}
                                className="w-full p-2.5 rounded-xl bg-[#080d19] border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-500 font-sans"
                              >
                                <option value="">{customPlaceholder || 'Select an option...'}</option>
                                {parsedOptions.map((opt, optIdx) => (
                                  <option key={optIdx} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                                {currentVal && !parsedOptions.includes(String(currentVal)) && (
                                  <option value={String(currentVal)}>{String(currentVal)}</option>
                                )}
                              </select>
                            ) : isMultiselect ? (
                              <div className="space-y-1.5 p-2.5 rounded-xl bg-black/40 border border-white/10">
                                {(() => {
                                  const arr: string[] = Array.isArray(currentVal) ? currentVal : [];
                                  const allOpts = [...parsedOptions];
                                  arr.forEach((v) => {
                                    if (v && !allOpts.includes(v)) allOpts.push(v);
                                  });
                                  return allOpts.map((opt, optIdx) => {
                                    const checked = arr.includes(opt);
                                    return (
                                      <label key={optIdx} className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={(e) =>
                                            updateDraftField(e.target.checked ? [...arr, opt] : arr.filter((x) => x !== opt))
                                          }
                                          className="w-4 h-4 rounded border-white/30 bg-black/40 text-cyan-500 focus:ring-0 cursor-pointer"
                                        />
                                        <span>{opt}</span>
                                      </label>
                                    );
                                  });
                                })()}
                              </div>
                            ) : isTextarea ? (
                              <textarea
                                rows={3}
                                value={String(currentVal)}
                                onChange={(e) => updateDraftField(e.target.value)}
                                placeholder={customPlaceholder || 'Enter answer...'}
                                className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 font-sans"
                              />
                            ) : (
                              <input
                                type="text"
                                value={String(currentVal)}
                                onChange={(e) => updateDraftField(e.target.value)}
                                placeholder={customPlaceholder || 'Enter answer...'}
                                className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 font-sans"
                              />
                            )}
                          </div>
                        );
                      });

                      // Legacy extra keys not currently in selectedOpp.custom_questions
                      Object.entries(editedAnswersDraft).forEach(([k, val]) => {
                        if (consumedKeys.has(k)) return;
                        renderedItems.push(
                          <div key={`edit_legacy_${k}`} className="bg-white/[0.04] p-3 rounded-xl border border-amber-500/20 space-y-2">
                            <label className="text-xs font-mono text-slate-300 font-bold block break-words">
                              {renderTextWithLinks(k)}
                            </label>
                            <input
                              type="text"
                              value={typeof val === 'object' ? JSON.stringify(val) : String(val ?? '')}
                              onChange={(e) =>
                                setEditedAnswersDraft((prev) => ({ ...prev, [k]: e.target.value }))
                              }
                              className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white focus:outline-none focus:border-cyan-500 font-sans"
                            />
                          </div>
                        );
                      });

                      if (renderedItems.length === 0) {
                        return (
                          <p className="text-xs font-mono text-slate-500 italic">
                            No questions configured for this opportunity.
                          </p>
                        );
                      }

                      return renderedItems;
                    })()}
                  </div>
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {(() => {
                    const rawAnswers = viewDetailApp.answers || {};
                    const questions = Array.isArray(effectiveOpp?.custom_questions) ? effectiveOpp.custom_questions : [];
                    const consumedKeys = new Set<string>();
                    const rows: Array<{ key: string; label: string; value: any; missing: boolean }> = [];

                    questions.forEach((q: any, idx: number) => {
                      if (!q) return;
                      const label = (q.label && String(q.label).trim()) || q.id || q.key || `Question #${idx + 1}`;
                      const match = findAnswerForQuestion(rawAnswers, q, idx);
                      if (match.matchedKey) consumedKeys.add(match.matchedKey);
                      const normTarget = normalizeQuestionKey(label);
                      if (normTarget) {
                        Object.keys(rawAnswers).forEach((k) => {
                          if (normalizeQuestionKey(k) === normTarget) consumedKeys.add(k);
                        });
                      }
                      const hasVal = isAnswerPresent(match.value);
                      rows.push({
                        key: `q_${idx}_${label}`,
                        label,
                        value: match.value,
                        missing: !hasVal,
                      });
                    });

                    Object.entries(rawAnswers).forEach(([k, val]) => {
                      if (!consumedKeys.has(k)) {
                        rows.push({
                          key: `extra_${k}`,
                          label: k,
                          value: val,
                          missing: !isAnswerPresent(val),
                        });
                      }
                    });

                    if (rows.length === 0) {
                      return <p className="text-xs font-mono text-slate-500 italic">No custom form responses recorded.</p>;
                    }

                    return rows.map((row) => (
                      <div key={row.key} className="bg-white/[0.03] p-3 rounded-xl border border-white/10 space-y-1">
                        <div className="text-xs font-mono text-slate-400 font-bold break-words">{renderTextWithLinks(row.label)}</div>
                        <div className={`text-xs font-sans font-medium whitespace-pre-wrap break-words ${row.missing ? 'text-amber-300/80 italic' : 'text-emerald-300'}`}>
                          {row.missing ? 'Not Answered (Added Later)' : formatApplicationAnswer(row.value)}
                        </div>
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>

            {/* Admin Notes */}
            {viewDetailApp.admin_notes && (
              <div className="space-y-2 bg-purple-500/10 p-4 rounded-2xl border border-purple-500/20 text-xs font-mono">
                <span className="text-purple-300 font-bold block">Admin Notes:</span>
                <p className="text-slate-200 whitespace-pre-wrap">{viewDetailApp.admin_notes}</p>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setIsEditingAnswers(false);
                  setViewDetailApp(null);
                }}
                className="px-6 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white font-bold text-xs font-mono cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* EDIT ADMIN NOTES MODAL OVERLAY */}
      {/* ========================================================= */}
      {editNotesApp && (
        <div className="fixed inset-0 z-[100050] bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#0d121f] border border-purple-500/30 rounded-3xl p-6 sm:p-7 max-w-md w-full shadow-2xl shadow-purple-500/10 space-y-4 text-slate-100">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Edit className="w-5 h-5 text-purple-400" /> Admin Notes
              </h3>
              <button type="button" onClick={() => setEditNotesApp(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs font-mono text-slate-400">
              Add internal review notes for candidate <span className="text-white font-bold">{editNotesApp.applicant_name}</span>.
            </p>

            <textarea
              rows={4}
              value={adminNoteText}
              onChange={(e) => setAdminNoteText(e.target.value)}
              placeholder="Enter notes..."
              className="w-full p-3 rounded-xl bg-slate-900 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-purple-500"
            />

            <div className="flex justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setEditNotesApp(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveNotes}
                className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs font-mono cursor-pointer"
              >
                Save Notes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};

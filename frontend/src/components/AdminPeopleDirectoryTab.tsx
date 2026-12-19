import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users,
  Search,
  RefreshCw,
  Eye,
  Mail,
  Phone,
  Copy,
  Check,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserX,
  Archive,
  ChevronLeft,
  ChevronRight,
  X,
  ArrowUpDown,
  Lock,
  CheckCircle2,
  AlertTriangle,
  History,
  Filter,
  Sparkles,
  Calendar,
  FileText,
} from 'lucide-react';
import {
  peopleDirectoryApi,
  PeopleDirectoryItem,
  PersonFootprintResponse,
  PersonTimelineActivity,
} from '../services/api';

interface AdminPeopleDirectoryTabProps {
  showToast?: (title: string, message?: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
  showConfirm?: (
    title: string,
    message: string,
    onConfirm: () => void,
    opts?: { confirmText?: string; cancelText?: string; intent?: 'danger' | 'warning' | 'info' }
  ) => void;
}

const SOURCE_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  subscriber: { label: 'Subscriber', cls: 'bg-blue-500/15 text-blue-300 border-blue-500/30' },
  google_group: { label: 'Google Group', cls: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30' },
  talent_network: { label: 'Talent Network', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  talent_team: { label: 'Talent Team', cls: 'bg-teal-500/15 text-teal-300 border-teal-500/30' },
  applicant: { label: 'Applicant', cls: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
  referrer: { label: 'Referrer', cls: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30' },
  inquiry: { label: 'Inquiry', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  call_booking: { label: 'Call Booking', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  support_ticket: { label: 'Support', cls: 'bg-rose-500/15 text-rose-300 border-rose-500/30' },
  admin_event: { label: 'Meeting/Event', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30' },
  email_inbox: { label: 'Email Inbox', cls: 'bg-slate-500/20 text-slate-300 border-slate-500/30' },
  payment: { label: 'Payment', cls: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30' },
  invoice_client: { label: 'Invoice Client', cls: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  private_doc: { label: 'Private Vault', cls: 'bg-red-500/15 text-red-300 border-red-500/30' },
  team: { label: 'Staff Team', cls: 'bg-cyan-400/15 text-cyan-200 border-cyan-400/30' },
  user_account: { label: 'Portal Login', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  admin_access: { label: 'Admin Access', cls: 'bg-rose-500/20 text-rose-200 border-rose-500/40' },
};

const FILTER_OPTIONS = [
  { id: 'all', label: 'All People' },
  { id: 'multi', label: 'Multi-Activity (2+)' },
  { id: 'talent_network', label: 'AI Data Network' },
  { id: 'applicant', label: 'Applicants' },
  { id: 'subscriber', label: 'Subscribers' },
  { id: 'inquiry', label: 'Inquiries' },
  { id: 'call_booking', label: 'Call Bookings' },
  { id: 'support_ticket', label: 'Support Tickets' },
  { id: 'payment', label: 'Payments' },
  { id: 'suppressed', label: 'Suppressed / Removed' },
];

const formatDateTime = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatShortDate = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

const getInitials = (name: string) => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ZN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const AdminPeopleDirectoryTab: React.FC<AdminPeopleDirectoryTabProps> = ({
  showToast,
  showConfirm,
}) => {
  // List state
  const [people, setPeople] = useState<PeopleDirectoryItem[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'recent' | 'first_seen' | 'most_active' | 'name'>('recent');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [stats, setStats] = useState<any>(null);
  const [queryMode, setQueryMode] = useState<string>('');

  // Loading & cancellation
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const listAbortRef = useRef<AbortController | null>(null);
  const listReqIdRef = useRef(0);

  // Full View Chronological Modal State
  const [isFullViewOpen, setIsFullViewOpen] = useState(false);
  const [isLoadingFootprint, setIsLoadingFootprint] = useState(false);
  const [footprintError, setFootprintError] = useState<string | null>(null);
  const [footprint, setFootprint] = useState<PersonFootprintResponse | null>(null);
  const [activePersonSummary, setActivePersonSummary] = useState<PeopleDirectoryItem | null>(null);
  const [timelineOrder, setTimelineOrder] = useState<'chronological' | 'newest'>('chronological');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(new Set());
  const [actionBusyUid, setActionBusyUid] = useState<string | null>(null);
  const [isBulkRemoving, setIsBulkRemoving] = useState(false);
  const [excludeGoogleOnBulk, setExcludeGoogleOnBulk] = useState(true);
  const [suppressOnBulk, setSuppressOnBulk] = useState(true);
  const [bulkActionMode, setBulkActionMode] = useState<'delete' | 'anonymize'>('delete');
  const footprintAbortRef = useRef<AbortController | null>(null);

  // Debounce search (350ms)
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchDirectory = useCallback(
    async (opts?: { forceRefresh?: boolean; keepPage?: boolean }) => {
      if (listAbortRef.current) listAbortRef.current.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      const reqId = ++listReqIdRef.current;

      setIsFetching(true);
      try {
        const res = await peopleDirectoryApi.getDirectory(
          {
            page: opts?.keepPage === false ? 1 : page,
            pageSize,
            search: debouncedSearch,
            source: sourceFilter,
            sort: sortBy,
            forceRefresh: Boolean(opts?.forceRefresh),
            includeStats: true,
          },
          controller.signal
        );

        if (reqId !== listReqIdRef.current) return;
        const payload = res.data;
        if (payload?.success) {
          setPeople(Array.isArray(payload.data) ? payload.data : []);
          if (payload.pagination) {
            setTotal(Number(payload.pagination.total || 0));
            setTotalPages(Number(payload.pagination.totalPages || 1));
            setPage(Number(payload.pagination.page || 1));
          }
          if (payload.stats) setStats(payload.stats);
          if (payload.mode) setQueryMode(payload.mode);
        }
      } catch (err: any) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        showToast?.(
          'Directory Load Failed',
          err?.response?.data?.message || err?.message || 'Unable to load people directory.',
          'error'
        );
      } finally {
        if (reqId === listReqIdRef.current) {
          setIsFetching(false);
          setIsInitialLoading(false);
        }
      }
    },
    [page, pageSize, debouncedSearch, sourceFilter, sortBy, showToast]
  );

  useEffect(() => {
    fetchDirectory();
    return () => {
      if (listAbortRef.current) listAbortRef.current.abort();
    };
  }, [fetchDirectory]);

  const copyText = (val: string, label = 'Copied') => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(val);
    setTimeout(() => setCopiedKey((prev) => (prev === val ? null : prev)), 1500);
    showToast?.(label, val, 'info');
  };

  // Open Full View Chronological Timeline
  const openFullView = useCallback(
    async (personItem: PeopleDirectoryItem) => {
      if (footprintAbortRef.current) footprintAbortRef.current.abort();
      const controller = new AbortController();
      footprintAbortRef.current = controller;

      setActivePersonSummary(personItem);
      setIsFullViewOpen(true);
      setIsLoadingFootprint(true);
      setFootprintError(null);
      setFootprint(null);
      setSelectedUids(new Set());

      try {
        const res = await peopleDirectoryApi.getFootprint(
          {
            personKey: personItem.personKey,
            email: personItem.primaryEmail || undefined,
            phone: personItem.primaryPhone || undefined,
          },
          controller.signal
        );
        if (res.data?.success) {
          setFootprint(res.data);
          // Pre-select all removable items
          const removableUids = (res.data.timeline || [])
            .filter((t) => !t.protected)
            .map((t) => t.uid);
          setSelectedUids(new Set(removableUids));
        } else {
          setFootprintError('Unable to load activity timeline.');
        }
      } catch (err: any) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
        setFootprintError(err?.response?.data?.message || err?.message || 'Failed to inspect person activities.');
      } finally {
        setIsLoadingFootprint(false);
      }
    },
    []
  );

  const refreshActiveFootprint = async () => {
    if (!activePersonSummary) return;
    await Promise.all([openFullView(activePersonSummary), fetchDirectory({ forceRefresh: true })]);
  };

  // Single Activity Removal
  const handleSingleAction = (activity: PersonTimelineActivity, action: string) => {
    const emailForReq = activity.usedEmail || footprint?.person?.primaryEmail || activePersonSummary?.primaryEmail || '';
    const actionLabel =
      action === 'unsubscribe'
        ? 'Unsubscribe'
        : action === 'archive'
        ? 'Archive'
        : action === 'anonymize'
        ? 'Anonymize PII'
        : action === 'exclude'
        ? 'Remove & Exclude'
        : action === 'clear_referrer'
        ? 'Clear Referrer'
        : action === 'clear_contact'
        ? 'Clear Event Contact'
        : action === 'trash'
        ? 'Move Email to Trash'
        : 'Permanently Delete';

    const execute = async () => {
      setActionBusyUid(activity.uid);
      try {
        const res = await peopleDirectoryApi.removeData({
          mode: 'single',
          source: activity.source,
          recordId: activity.recordId,
          email: emailForReq,
          action,
        });
        showToast?.('Updated', res.data?.message || `${actionLabel} completed.`, 'success');
        await refreshActiveFootprint();
      } catch (err: any) {
        showToast?.('Action Failed', err?.response?.data?.message || err?.message || 'Could not remove record.', 'error');
      } finally {
        setActionBusyUid(null);
      }
    };

    if (showConfirm) {
      showConfirm(
        `${actionLabel} (${activity.sourceLabel})`,
        `Are you sure you want to ${actionLabel.toLowerCase()} this record${emailForReq ? ` for ${emailForReq}` : ''}?`,
        execute,
        { confirmText: actionLabel, intent: action === 'delete' ? 'danger' : 'warning' }
      );
    } else {
      execute();
    }
  };

  // Bulk Remove Selected Activities
  const handleBulkRemove = () => {
    if (!footprint) return;
    const selectedItems = footprint.timeline.filter((t) => !t.protected && selectedUids.has(t.uid));
    const targetEmail = footprint.person.primaryEmail || activePersonSummary?.primaryEmail || '';

    if (selectedItems.length === 0 && !targetEmail) {
      showToast?.('Nothing Selected', 'Select at least one removable activity.', 'warning');
      return;
    }

    const execute = async () => {
      setIsBulkRemoving(true);
      try {
        const res = await peopleDirectoryApi.removeData({
          mode: 'bulk',
          email: targetEmail,
          phone: footprint.person.primaryPhone || '',
          fullName: footprint.person.primaryName || '',
          action: bulkActionMode,
          items: selectedItems.map((it) => ({
            source: it.source,
            recordId: it.recordId,
            email: it.usedEmail || targetEmail,
          })),
          excludeGoogleGroup: excludeGoogleOnBulk,
          addSuppression: suppressOnBulk,
          reason: 'Removed on person request via Admin People Directory',
        });

        showToast?.('Removal Complete', res.data?.message || 'Selected data removed cleanly.', 'success');
        await refreshActiveFootprint();
      } catch (err: any) {
        showToast?.('Removal Failed', err?.response?.data?.message || err?.message || 'Bulk removal encountered an error.', 'error');
      } finally {
        setIsBulkRemoving(false);
      }
    };

    const summaryText = `This will ${bulkActionMode === 'anonymize' ? 'anonymize/remove' : 'permanently remove'} ${selectedItems.length} selected activity record(s)${
      excludeGoogleOnBulk && targetEmail ? ', remove & exclude from Google Group' : ''
    }${suppressOnBulk && targetEmail ? ', and mark as Do-Not-Contact' : ''}. Protected billing/staff records remain untouched.`;

    if (showConfirm) {
      showConfirm(`Remove Data for ${footprint.person.primaryName}`, summaryText, execute, {
        confirmText: `Confirm Removal (${selectedItems.length})`,
        intent: 'danger',
      });
    } else {
      execute();
    }
  };

  const handleToggleSuppression = async () => {
    if (!footprint?.person?.primaryEmail) return;
    const email = footprint.person.primaryEmail;
    try {
      if (footprint.person.isSuppressed) {
        const res = await peopleDirectoryApi.unsuppressPerson(email);
        showToast?.('Do-Not-Contact Removed', res.data?.message || `${email} restored.`, 'success');
      } else {
        const res = await peopleDirectoryApi.suppressPerson({
          email,
          phone: footprint.person.primaryPhone,
          fullName: footprint.person.primaryName,
        });
        showToast?.('Marked Do-Not-Contact', res.data?.message || `${email} suppressed.`, 'success');
      }
      await refreshActiveFootprint();
    } catch (err: any) {
      showToast?.('Update Failed', err?.response?.data?.message || err?.message, 'error');
    }
  };

  const displayedTimeline = useMemo(() => {
    if (!footprint?.timeline) return [];
    const list = [...footprint.timeline];
    if (timelineOrder === 'newest') list.reverse();
    return list;
  }, [footprint, timelineOrder]);

  const fromRecord = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const toRecord = Math.min(page * pageSize, total);

  return (
    <div className="space-y-4 sm:space-y-6 w-full max-w-full overflow-x-hidden">
      {/* Header Banner */}
      <div className="modern-dashboard-card p-4 sm:p-5 md:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border border-white/10 overflow-hidden">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <Users className="w-3 h-3 shrink-0" /> Unified People Directory
            </span>
            {queryMode === 'postgres_rpc' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Low-Egress SQL Mode
              </span>
            )}
          </div>
          <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-white tracking-tight break-words">
            People, Activity Timeline &amp; Removal Console
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 max-w-3xl leading-relaxed break-words">
            Search any person by <strong className="text-slate-200">name, email, or phone number</strong>. Click{' '}
            <strong className="text-cyan-300">Full View</strong> to inspect every registration and activity chronologically (1st -&gt; 2nd -&gt; 3rd) and remove their data safely on request.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => fetchDirectory({ forceRefresh: true })}
            disabled={isFetching}
            className="w-full sm:w-auto justify-center inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 shrink-0 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh Directory
          </button>
        </div>
      </div>

      {/* KPI Cards (Overflow-Safe on Narrow Phones) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="modern-dashboard-card p-3.5 sm:p-4 border border-white/10 min-w-0 overflow-hidden">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block leading-snug break-words">
            Matching Unique People
          </span>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <span className="text-xl sm:text-2xl md:text-3xl font-extrabold text-white leading-none">{total}</span>
            <span className="text-[11px] font-mono text-cyan-400 truncate max-w-full">Unique</span>
          </div>
        </div>
        <div className="modern-dashboard-card p-3.5 sm:p-4 border border-white/10 min-w-0 overflow-hidden">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block leading-snug break-words">
            Talent Network + Applicants
          </span>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <span className="text-xl sm:text-2xl md:text-3xl font-extrabold text-emerald-300 leading-none">
              {(stats?.recordsBySource?.talent_network || 0) + (stats?.recordsBySource?.applicant || 0)}
            </span>
            <span className="text-[11px] font-mono text-slate-400 truncate max-w-full">Records</span>
          </div>
        </div>
        <div className="modern-dashboard-card p-3.5 sm:p-4 border border-white/10 min-w-0 overflow-hidden">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block leading-snug break-words">
            Subscribers &amp; Inquiries
          </span>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <span className="text-xl sm:text-2xl md:text-3xl font-extrabold text-blue-300 leading-none">
              {(stats?.recordsBySource?.subscriber || 0) + (stats?.recordsBySource?.inquiry || 0)}
            </span>
            <span className="text-[11px] font-mono text-slate-400 truncate max-w-full">Records</span>
          </div>
        </div>
        <div className="modern-dashboard-card p-3.5 sm:p-4 border border-white/10 min-w-0 overflow-hidden">
          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block leading-snug break-words">
            Do-Not-Contact / Suppressed
          </span>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <span className="text-xl sm:text-2xl md:text-3xl font-extrabold text-rose-300 leading-none">
              {stats?.suppressedCount ?? 0}
            </span>
            <span className="text-[11px] font-mono text-slate-400 truncate max-w-full">Blocked</span>
          </div>
        </div>
      </div>

      {/* Search, Filter & Sort Controls */}
      <div className="modern-dashboard-card p-3.5 sm:p-4 border border-white/10 space-y-3 overflow-hidden">
        <div className="flex flex-col lg:flex-row gap-2.5 sm:gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, email, or phone..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500/60 focus:outline-none text-xs sm:text-sm text-white placeholder:text-slate-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                title="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-300 min-w-0">
              <Filter className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <select
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full bg-transparent text-xs text-white focus:outline-none cursor-pointer truncate"
              >
                {FILTER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-[#0b0e17] text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/40 border border-white/10 text-xs text-slate-300 min-w-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as any);
                  setPage(1);
                }}
                className="w-full bg-transparent text-xs text-white focus:outline-none cursor-pointer truncate"
              >
                <option value="recent" className="bg-[#0b0e17] text-white">Sort: Latest Activity</option>
                <option value="most_active" className="bg-[#0b0e17] text-white">Sort: Most Activities</option>
                <option value="first_seen" className="bg-[#0b0e17] text-white">Sort: Oldest Registered</option>
                <option value="name" className="bg-[#0b0e17] text-white">Sort: Name (A–Z)</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Main People Directory (Cards on Mobile/Tablet, Table on Desktop) */}
      <div className="modern-dashboard-card border border-white/10 overflow-hidden w-full">
        {isInitialLoading ? (
          <div className="p-10 sm:p-12 flex flex-col items-center justify-center gap-3 text-slate-400">
            <RefreshCw className="w-6 h-6 text-cyan-400 animate-spin" />
            <span className="text-xs sm:text-sm font-mono text-center">Loading deduplicated people directory...</span>
          </div>
        ) : people.length === 0 ? (
          <div className="p-10 sm:p-12 text-center space-y-2">
            <Users className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-white">No matching person records found</p>
            <p className="text-xs text-slate-400">Try a different name, email, phone digit sequence, or reset filters.</p>
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Card View (Zero Horizontal Scroll) */}
            <div className="lg:hidden divide-y divide-white/10">
              {people.map((person) => {
                const visibleTags = person.sourceTags.slice(0, 3);
                const hiddenCount = Math.max(0, person.sourceTags.length - visibleTags.length);

                return (
                  <div
                    key={person.personKey}
                    onClick={() => openFullView(person)}
                    className="p-3.5 sm:p-4 space-y-3 hover:bg-white/[0.03] active:bg-white/[0.05] transition cursor-pointer"
                  >
                    {/* Card Top: Avatar + Name + Full View Button */}
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/30 flex items-center justify-center text-xs font-bold text-cyan-300 shrink-0 mt-0.5">
                          {getInitials(person.primaryName)}
                        </div>
                        <div className="min-w-0 flex-1 overflow-hidden">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0 w-full">
                            <span className="font-semibold text-sm text-white leading-snug min-w-0 max-w-full [overflow-wrap:anywhere] break-words">
                              {person.primaryName}
                            </span>
                            {person.isSuppressed && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono text-rose-300 shrink-0">
                                <ShieldAlert className="w-2.5 h-2.5" /> Suppressed
                              </span>
                            )}
                          </div>
                          {person.altNames.length > 0 && (
                            <span className="text-[11px] text-slate-400 block break-words mt-0.5">
                              Also: {person.altNames.slice(0, 2).join(', ')}
                              {person.altNames.length > 2 ? ` +${person.altNames.length - 2}` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openFullView(person);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-[11px] font-semibold text-cyan-300 transition cursor-pointer shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Full View
                      </button>
                    </div>

                    {/* Contact Info Box */}
                    <div
                      className="rounded-xl bg-black/30 border border-white/5 px-3 py-2 space-y-1.5 min-w-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {person.primaryEmail ? (
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-200 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span className="font-mono break-all leading-tight">{person.primaryEmail}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(person.primaryEmail, 'Email copied')}
                            className="p-1 text-slate-400 hover:text-cyan-300 transition cursor-pointer shrink-0"
                            title="Copy email"
                          >
                            {copiedKey === person.primaryEmail ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500 font-mono block">No email recorded</span>
                      )}

                      {person.primaryPhone && (
                        <div className="flex items-center justify-between gap-2 text-xs text-slate-300 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span className="font-mono break-all">{person.primaryPhone}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => copyText(person.primaryPhone, 'Phone copied')}
                            className="p-1 text-slate-400 hover:text-emerald-300 transition cursor-pointer shrink-0"
                            title="Copy phone"
                          >
                            {copiedKey === person.primaryPhone ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Sources & Activity Span */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {visibleTags.map((tag) => {
                          const meta = SOURCE_BADGE_MAP[tag] || {
                            label: tag,
                            cls: 'bg-white/10 text-slate-300 border-white/15',
                          };
                          return (
                            <span
                              key={tag}
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border ${meta.cls}`}
                            >
                              {meta.label}
                            </span>
                          );
                        })}
                        {hiddenCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-white/5 text-slate-300 border border-white/10">
                            +{hiddenCount} more
                          </span>
                        )}
                      </div>

                      <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-400 shrink-0">
                        <span className="inline-flex items-center gap-1 text-white font-semibold">
                          <History className="w-3 h-3 text-purple-400" />
                          {person.activityCount} {person.activityCount === 1 ? 'Activity' : 'Activities'}
                        </span>
                        <span>•</span>
                        <span>1st: {formatShortDate(person.firstSeenAt)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.02] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    <th className="py-3.5 px-4">Person</th>
                    <th className="py-3.5 px-4">Email &amp; Phone</th>
                    <th className="py-3.5 px-4">Where Present</th>
                    <th className="py-3.5 px-4">Timeline Span</th>
                    <th className="py-3.5 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm">
                  {people.map((person) => {
                    const visibleTags = person.sourceTags.slice(0, 3);
                    const hiddenCount = Math.max(0, person.sourceTags.length - visibleTags.length);

                    return (
                      <tr
                        key={person.personKey}
                        onClick={() => openFullView(person)}
                        className="hover:bg-white/[0.03] transition cursor-pointer group"
                      >
                        {/* Column 1: Name & Alias */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/30 flex items-center justify-center text-xs font-bold text-cyan-300 shrink-0">
                              {getInitials(person.primaryName)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-semibold text-white truncate max-w-[200px]">
                                  {person.primaryName}
                                </span>
                                {person.isSuppressed && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-[10px] font-mono text-rose-300">
                                    <ShieldAlert className="w-2.5 h-2.5" /> Suppressed
                                  </span>
                                )}
                              </div>
                              {person.altNames.length > 0 && (
                                <span className="text-[11px] text-slate-400 block truncate max-w-[220px]">
                                  Also seen as: {person.altNames.slice(0, 2).join(', ')}
                                  {person.altNames.length > 2 ? ` +${person.altNames.length - 2}` : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Column 2: Email & Phone */}
                        <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                          <div className="space-y-1">
                            {person.primaryEmail ? (
                              <div className="flex items-center gap-1.5 text-xs text-slate-200">
                                <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                <span className="font-mono truncate max-w-[210px]">{person.primaryEmail}</span>
                                <button
                                  type="button"
                                  onClick={() => copyText(person.primaryEmail, 'Email copied')}
                                  className="text-slate-500 hover:text-cyan-300 transition cursor-pointer"
                                  title="Copy email"
                                >
                                  {copiedKey === person.primaryEmail ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500 font-mono">No email recorded</span>
                            )}

                            {person.primaryPhone && (
                              <div className="flex items-center gap-1.5 text-xs text-slate-300">
                                <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <span className="font-mono">{person.primaryPhone}</span>
                                <button
                                  type="button"
                                  onClick={() => copyText(person.primaryPhone, 'Phone copied')}
                                  className="text-slate-500 hover:text-emerald-300 transition cursor-pointer"
                                  title="Copy phone"
                                >
                                  {copiedKey === person.primaryPhone ? (
                                    <Check className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Column 3: Sources */}
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {visibleTags.map((tag) => {
                              const meta = SOURCE_BADGE_MAP[tag] || {
                                label: tag,
                                cls: 'bg-white/10 text-slate-300 border-white/15',
                              };
                              return (
                                <span
                                  key={tag}
                                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border ${meta.cls}`}
                                >
                                  {meta.label}
                                </span>
                              );
                            })}
                            {hiddenCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-white/5 text-slate-300 border border-white/10">
                                +{hiddenCount} more
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Column 4: Timeline Span */}
                        <td className="py-3.5 px-4">
                          <div className="space-y-0.5 text-xs">
                            <div className="font-semibold text-white flex items-center gap-1.5">
                              <History className="w-3.5 h-3.5 text-purple-400" />
                              <span>
                                {person.activityCount} {person.activityCount === 1 ? 'Activity' : 'Activities'}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              1st: {formatShortDate(person.firstSeenAt)} · Last: {formatShortDate(person.lastActivityAt)}
                            </div>
                          </div>
                        </td>

                        {/* Column 5: Full View Button */}
                        <td className="py-3.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openFullView(person);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs font-semibold text-cyan-300 transition cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Full View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Pagination Footer */}
        <div className="px-3.5 sm:px-4 py-3.5 border-t border-white/10 bg-black/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5 text-xs text-slate-400">
            <span>
              Showing <strong className="text-white">{fromRecord}-{toRecord}</strong> of{' '}
              <strong className="text-cyan-300">{total}</strong> people
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none cursor-pointer"
            >
              <option value={12}>12 / page</option>
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
            </select>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2">
            <button
              type="button"
              disabled={page <= 1 || isFetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Prev
            </button>
            <span className="px-3 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-xs font-mono text-cyan-300 text-center">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || isFetching}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-200 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              Next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* FULL VIEW CHRONOLOGICAL TIMELINE & REMOVAL MODAL */}
      <AnimatePresence>
        {isFullViewOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 md:p-6"
            onClick={() => setIsFullViewOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.18 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-4xl max-h-[94vh] sm:max-h-[90vh] flex flex-col rounded-2xl bg-[#0b0e17] border border-white/15 shadow-2xl overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-white/10 bg-white/[0.02] flex items-start justify-between gap-3 shrink-0">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-cyan-500/25 to-purple-600/25 border border-cyan-400/30 flex items-center justify-center text-xs sm:text-sm font-bold text-cyan-200 shrink-0">
                    {getInitials(footprint?.person?.primaryName || activePersonSummary?.primaryName || 'ZN')}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1 overflow-hidden">
                    <div className="flex items-center gap-2 flex-wrap min-w-0 w-full">
                      <h3 className="text-base sm:text-lg font-bold text-white min-w-0 max-w-full [overflow-wrap:anywhere] break-words">
                        {footprint?.person?.primaryName || activePersonSummary?.primaryName}
                      </h3>
                      {(footprint?.person?.isSuppressed || activePersonSummary?.isSuppressed) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-rose-500/20 border border-rose-500/40 text-rose-300">
                          Do-Not-Contact / Suppressed
                        </span>
                      )}
                      {footprint?.person?.googleGroupStatus?.isMember && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                          In Google Group
                        </span>
                      )}
                      {footprint?.person?.googleGroupStatus?.isExcluded && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-amber-500/15 border border-amber-500/30 text-amber-300">
                          Google Group Excluded
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 min-w-0">
                      {(footprint?.person?.primaryEmail || activePersonSummary?.primaryEmail) && (
                        <button
                          type="button"
                          onClick={() => copyText(footprint?.person?.primaryEmail || activePersonSummary?.primaryEmail || '', 'Email copied')}
                          className="inline-flex items-center gap-1 font-mono hover:text-cyan-300 cursor-pointer break-all text-left max-w-full"
                        >
                          <Mail className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                          <span className="break-all">{footprint?.person?.primaryEmail || activePersonSummary?.primaryEmail}</span>
                        </button>
                      )}
                      {(footprint?.person?.primaryPhone || activePersonSummary?.primaryPhone) && (
                        <button
                          type="button"
                          onClick={() => copyText(footprint?.person?.primaryPhone || activePersonSummary?.primaryPhone || '', 'Phone copied')}
                          className="inline-flex items-center gap-1 font-mono hover:text-emerald-300 cursor-pointer break-all text-left max-w-full"
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span className="break-all">{footprint?.person?.primaryPhone || activePersonSummary?.primaryPhone}</span>
                        </button>
                      )}
                    </div>

                    {footprint?.person?.allNames && footprint.person.allNames.length > 1 && (
                      <p className="text-[11px] text-slate-400 break-words">
                        Names used across forms: {footprint.person.allNames.join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsFullViewOpen(false)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5 space-y-4 sm:space-y-5">
                {isLoadingFootprint ? (
                  <div className="py-14 flex flex-col items-center justify-center gap-3 text-slate-400">
                    <RefreshCw className="w-6 h-6 text-cyan-400 animate-spin" />
                    <p className="text-xs sm:text-sm font-mono text-center">Inspecting chronological activities across all Zenemoo systems...</p>
                  </div>
                ) : footprintError ? (
                  <div className="p-4 sm:p-5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs sm:text-sm">
                    {footprintError}
                  </div>
                ) : footprint ? (
                  <>
                    {/* Timeline Summary Strip + Order Controls */}
                    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                        <div>
                          <span className="text-slate-400">First Registered: </span>
                          <strong className="text-white">{formatDateTime(footprint.person.firstSeenAt)}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400">Latest Activity: </span>
                          <strong className="text-cyan-300">{formatDateTime(footprint.person.lastActivityAt)}</strong>
                        </div>
                        <div>
                          <span className="text-slate-400">Total Events: </span>
                          <strong className="text-purple-300">{footprint.person.totalActivities}</strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setTimelineOrder((prev) => (prev === 'chronological' ? 'newest' : 'chronological'))
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/40 hover:bg-black/60 border border-white/10 text-xs text-slate-200 cursor-pointer"
                        >
                          <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400" />
                          {timelineOrder === 'chronological' ? 'Order: 1st -> Latest' : 'Order: Latest -> 1st'}
                        </button>
                        {footprint.person.primaryEmail && (
                          <button
                            type="button"
                            onClick={handleToggleSuppression}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                              footprint.person.isSuppressed
                                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25'
                                : 'bg-rose-500/15 border-rose-500/30 text-rose-300 hover:bg-rose-500/25'
                            }`}
                          >
                            {footprint.person.isSuppressed ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" /> Restore Contact
                              </>
                            ) : (
                              <>
                                <ShieldAlert className="w-3.5 h-3.5" /> Mark Do-Not-Contact
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Chronological Activity Stepper */}
                    {displayedTimeline.length === 0 ? (
                      <div className="p-8 text-center rounded-xl border border-white/10 bg-white/[0.02] text-slate-400 text-sm">
                        No remaining database activities found for this contact.
                      </div>
                    ) : (
                      <div className="relative pl-5 sm:pl-8 space-y-3.5 sm:space-y-4">
                        {/* Vertical connector line */}
                        <div className="absolute left-2.5 sm:left-4 top-3 bottom-3 w-px bg-gradient-to-b from-cyan-500/60 via-purple-500/40 to-white/10" />

                        {displayedTimeline.map((item) => {
                          const badge = SOURCE_BADGE_MAP[item.source] || {
                            label: item.sourceLabel,
                            cls: 'bg-white/10 text-slate-300 border-white/15',
                          };
                          const isChecked = selectedUids.has(item.uid);
                          const isBusy = actionBusyUid === item.uid;

                          return (
                            <div
                              key={item.uid}
                              className="relative rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.035] p-3.5 sm:p-4 transition min-w-0"
                            >
                              {/* Step Circle */}
                              <div className="absolute -left-[20px] sm:-left-[26px] top-4 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-[#0b0e17] border-2 border-cyan-400 flex items-center justify-center text-[10px] font-bold text-cyan-300 shadow">
                                {item.stepNumber}
                              </div>

                              <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 min-w-0">
                                <div className="space-y-1.5 min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                                    {!item.protected && (
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => {
                                          setSelectedUids((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(item.uid)) next.delete(item.uid);
                                            else next.add(item.uid);
                                            return next;
                                          });
                                        }}
                                        className="rounded border-white/20 bg-black/50 text-cyan-400 cursor-pointer"
                                        title="Include in bulk removal"
                                      />
                                    )}
                                    <span className="text-[11px] font-mono text-cyan-300">
                                      Step #{item.stepNumber} · {formatDateTime(item.timestamp)}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${badge.cls}`}>
                                      {item.sourceLabel}
                                    </span>
                                    {item.referenceCode && (
                                      <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-mono text-slate-300 break-all">
                                        {item.referenceCode}
                                      </span>
                                    )}
                                    <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] font-mono uppercase text-slate-300">
                                      {item.status}
                                    </span>
                                    {item.protected && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-mono text-amber-300">
                                        <Lock className="w-2.5 h-2.5" /> Protected Record
                                      </span>
                                    )}
                                  </div>

                                  <h4 className="text-sm font-bold text-white break-words">{item.title}</h4>
                                  {item.subtitle && <p className="text-xs text-slate-300 break-words">{item.subtitle}</p>}

                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] font-mono text-slate-400 min-w-0">
                                    {item.usedName && <span className="break-words">Name: {item.usedName}</span>}
                                    {item.usedEmail && <span className="break-all">Email: {item.usedEmail}</span>}
                                    {item.usedPhone && <span className="break-all">Phone: {item.usedPhone}</span>}
                                  </div>
                                </div>

                                {/* Per-Activity Actions */}
                                {!item.protected && item.removableActions.length > 0 && (
                                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap pt-1 md:pt-0">
                                    {item.removableActions.map((act) => {
                                      const isDestructive = act === 'delete' || act === 'exclude';
                                      const labelMap: Record<string, string> = {
                                        unsubscribe: 'Unsubscribe',
                                        delete: 'Delete',
                                        archive: 'Archive',
                                        anonymize: 'Anonymize PII',
                                        exclude: 'Remove & Exclude',
                                        clear_referrer: 'Clear Referrer',
                                        clear_contact: 'Clear Contact',
                                        trash: 'Trash Email',
                                      };
                                      return (
                                        <button
                                          key={act}
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleSingleAction(item, act)}
                                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer disabled:opacity-50 ${
                                            isDestructive
                                              ? 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/30 text-rose-300'
                                              : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/30 text-amber-300'
                                          }`}
                                        >
                                          {act === 'delete' ? (
                                            <Trash2 className="w-3 h-3" />
                                          ) : act === 'archive' ? (
                                            <Archive className="w-3 h-3" />
                                          ) : (
                                            <UserX className="w-3 h-3" />
                                          )}
                                          {isBusy ? 'Working...' : labelMap[act] || act}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              {/* Modal Footer: Bulk Removal Controls */}
              {footprint && !isLoadingFootprint && (
                <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-t border-white/10 bg-white/[0.02] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 shrink-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excludeGoogleOnBulk}
                        onChange={(e) => setExcludeGoogleOnBulk(e.target.checked)}
                        className="rounded border-white/20 bg-black/50 text-cyan-400"
                      />
                      <span>Exclude from Google Group</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={suppressOnBulk}
                        onChange={(e) => setSuppressOnBulk(e.target.checked)}
                        className="rounded border-white/20 bg-black/50 text-cyan-400"
                      />
                      <span>Mark Do-Not-Contact</span>
                    </label>
                    <select
                      value={bulkActionMode}
                      onChange={(e) => setBulkActionMode(e.target.value as 'delete' | 'anonymize')}
                      className="w-full sm:w-auto px-2.5 py-1.5 rounded-lg bg-black/50 border border-white/10 text-xs text-white focus:outline-none cursor-pointer"
                    >
                      <option value="delete">Mode: Hard Delete Selected</option>
                      <option value="anonymize">Mode: Anonymize Operational PII</option>
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const removable = footprint.timeline.filter((t) => !t.protected).map((t) => t.uid);
                        setSelectedUids((prev) =>
                          prev.size === removable.length ? new Set() : new Set(removable)
                        );
                      }}
                      className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer text-center"
                    >
                      {selectedUids.size > 0 ? 'Clear Selection' : 'Select All Removable'}
                    </button>

                    <button
                      type="button"
                      disabled={isBulkRemoving || (selectedUids.size === 0 && !footprint.person.primaryEmail)}
                      onClick={handleBulkRemove}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-xs font-bold text-white shadow-lg shadow-rose-900/30 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isBulkRemoving
                        ? 'Removing...'
                        : `Remove Selected (${selectedUids.size}) from Site`}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AdminPeopleDirectoryTab;

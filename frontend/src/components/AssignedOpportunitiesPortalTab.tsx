import React, { useState, useEffect, useCallback } from 'react';
import {
  Briefcase,
  Search,
  RefreshCw,
  CheckCircle2,
  FileSpreadsheet,
  Share2,
  Check,
  Edit,
  Trash2,
  ShieldCheck,
  AlertCircle,
  BookOpen,
} from 'lucide-react';
import {
  OpportunityProgram,
  getPaginatedAssignedOpportunities,
  getAdminOpportunityById,
  saveOpportunityToApi,
  deleteOpportunityFromApi,
  isTempId,
} from '../lib/opportunityStore';
import {
  CandidateApplication,
  getStoredCandidateApplications,
} from '../lib/opportunityApplicationStore';
import { uploadImageToCloudinary } from '../lib/adminStore';
import { toBrandedCdnUrl, toCloudinaryDirectUrl } from '../lib/cdnHelper';
import { EnterpriseOpportunityEditorModal } from './EnterpriseOpportunityEditorModal';
import { CandidateApplicationsModal } from './CandidateApplicationsModal';
import { getWorkGuideShareUrl } from './WorkGuideRenderer';

interface AssignedOpportunitiesPortalTabProps {
  userRole?: string;
  showToast?: (msg: string, type: 'success' | 'error') => void;
}

export const AssignedOpportunitiesPortalTab: React.FC<AssignedOpportunitiesPortalTabProps> = ({
  showToast,
}) => {
  const [opportunities, setOpportunities] = useState<OpportunityProgram[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [activeCount, setActiveCount] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const [editingOpportunity, setEditingOpportunity] = useState<OpportunityProgram | null>(null);
  const [loadingEditOppId, setLoadingEditOppId] = useState<string | null>(null);
  const [selectedOppForApps, setSelectedOppForApps] = useState<OpportunityProgram | null>(null);
  const [allCandidateApps, setAllCandidateApps] = useState<CandidateApplication[]>([]);
  const [sharedOppId, setSharedOppId] = useState<string | null>(null);
  const [copiedGuideOppId, setCopiedGuideOppId] = useState<string | null>(null);
  const [confirmDeleteOpp, setConfirmDeleteOpp] = useState<OpportunityProgram | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const notify = useCallback(
    (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => {
      if (!showToast) return;
      showToast(msg, type === 'error' ? 'error' : 'success');
    },
    [showToast]
  );

  const loadAssignedOpportunities = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await getPaginatedAssignedOpportunities({
        page: 1,
        pageSize: 50,
        search: searchQuery,
        status: statusFilter,
      });
      setOpportunities(res.items || []);
      setTotalCount(res.totalCount ?? res.items.length);
      setActiveCount(res.activeCount ?? res.items.filter((o) => o.status === 'active').length);
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Failed to load assigned projects.';
      setLoadError(msg);
      setOpportunities([]);
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, statusFilter]);

  useEffect(() => {
    loadAssignedOpportunities();
  }, [loadAssignedOpportunities]);

  const handleOpenApplications = async (op: OpportunityProgram) => {
    setSelectedOppForApps(op);
    try {
      const apps = await getStoredCandidateApplications(op.id, true);
      setAllCandidateApps(apps || []);
    } catch (err: any) {
      notify(err?.message || 'Failed to load applications', 'error');
    }
  };

  const handleEditOpportunityClick = async (op: OpportunityProgram) => {
    setLoadingEditOppId(op.id);
    try {
      const fullOp = await getAdminOpportunityById(op.id);
      setEditingOpportunity(fullOp || op);
    } catch (err: any) {
      notify(err?.response?.data?.error || err?.message || 'Failed to load project details', 'error');
    } finally {
      setLoadingEditOppId(null);
    }
  };

  const handleShareOpportunityCard = async (op: OpportunityProgram) => {
    const pageUrl = `https://www.zenemoo.in/opportunity/${op.id}`;
    const projectCode = op.project_code || op.public_id || '';
    const codeTag = projectCode ? ` [${projectCode}]` : '';
    const shareTitle = `ZENEMOO Opportunity: ${op.title}${codeTag}`;
    const shareText = `🚀 ZENEMOO Program Opportunity:${codeTag}
📌 ${op.title} (Partner: ${op.partner_name || 'Zenemoo'})
💼 Work Mode: ${op.work_mode || 'Remote WFH'}
${op.payment_info ? `💰 Compensation: ${op.payment_info}\n` : ''}Apply now on Zenemoo: ${pageUrl}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, text: shareText });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareText);
      } else {
        const el = document.createElement('textarea');
        el.value = shareText;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setSharedOppId(op.id);
      notify(`Public share details for "${op.title}" copied to clipboard.`, 'success');
      setTimeout(() => setSharedOppId((prev) => (prev === op.id ? null : prev)), 2000);
    } catch (_) {}
  };

  const handleCopyOpportunityGuide = async (op: OpportunityProgram) => {
    const guideUrl = op.has_work_guide
      ? getWorkGuideShareUrl(op.public_id || op.id)
      : String(op.pdf_link || '').trim();
    if (!guideUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(guideUrl);
      } else {
        const el = document.createElement('textarea');
        el.value = guideUrl;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedGuideOppId(op.id);
      notify(`Work guide link for "${op.title}" copied to clipboard.`, 'success');
      setTimeout(() => setCopiedGuideOppId((prev) => (prev === op.id ? null : prev)), 2000);
    } catch (_) {}
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteOpp) return;
    setIsDeleting(true);
    try {
      await deleteOpportunityFromApi(confirmDeleteOpp.id, { scopedPortal: true });
      notify(`Deleted assigned project "${confirmDeleteOpp.title}".`, 'success');
      setConfirmDeleteOpp(null);
      await loadAssignedOpportunities();
    } catch (err: any) {
      notify(err?.message || 'Failed to delete project.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const formatPreviewText = (rawText?: string) => {
    if (!rawText) return 'No description provided.';
    return rawText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  };

  return (
    <div className="space-y-6 text-slate-100 font-sans pb-10">
      {/* Header Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-purple-950/40 via-[#080d19] to-cyan-950/40 border border-purple-500/30 p-6 sm:p-8 relative overflow-hidden shadow-2xl">
        <div className="absolute top-0 right-0 p-6 opacity-10 pointer-events-none">
          <Briefcase className="w-32 h-32 text-purple-400" />
        </div>

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2.5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-purple-500/10 border border-purple-500/30 text-purple-300 text-xs font-mono font-bold">
              <ShieldCheck className="w-3.5 h-3.5 text-purple-400" />
              <span>ASSIGNED PROJECT MANAGEMENT</span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              Program Opportunities
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
              Manage your assigned Zenemoo programs — review and update candidate applications, sync sheets, edit project configuration, and export reports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-mono shrink-0">
            <div className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10">
              <span className="text-slate-400 mr-1.5">Assigned:</span>
              <span className="text-cyan-300 font-bold">{totalCount}</span>
            </div>
            <div className="px-3.5 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Active: {activeCount}</span>
            </div>
            <button
              type="button"
              onClick={loadAssignedOpportunities}
              disabled={isLoading}
              className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Search & Status Filter (shown once at least 1 project is assigned) */}
      {totalCount > 0 && (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search assigned projects by title, partner, or project ID..."
              className="w-full bg-[#080d19]/90 border border-white/10 focus:border-cyan-400 rounded-2xl pl-10 pr-4 py-2.5 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 rounded-2xl bg-[#080d19] border border-white/10 shrink-0">
            {(['all', 'active', 'coming_soon', 'stopped'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-mono font-bold transition-all cursor-pointer ${
                  statusFilter === st
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {st === 'all' ? 'All' : st === 'coming_soon' ? 'Soon' : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Content */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="glass-panel p-6 rounded-2xl border border-white/10 space-y-4 animate-pulse">
              <div className="h-5 bg-white/5 rounded w-1/2" />
              <div className="h-14 bg-white/5 rounded-xl" />
              <div className="h-24 bg-white/5 rounded-xl" />
            </div>
          ))}
        </div>
      ) : opportunities.length === 0 ? (
        <div className="glass-panel p-12 text-center rounded-3xl border border-white/10 space-y-3">
          <Briefcase className="w-10 h-10 text-slate-500 mx-auto" />
          <h4 className="text-base font-bold text-white">
            {totalCount === 0 ? 'No projects assigned yet' : 'No matching assigned projects'}
          </h4>
          <p className="text-xs font-mono text-slate-400 max-w-md mx-auto">
            {totalCount === 0
              ? 'When an administrator assigns a program opportunity to your account, it will appear here for full project & application management.'
              : 'Try clearing your search filter to see all assigned projects.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {opportunities.map((op) => {
            const highlights =
              (op.project_highlights && op.project_highlights.length > 0 ? op.project_highlights : op.features) || [];
            const visibleHighlights = highlights.slice(0, 3);
            const remainingHighlights = highlights.length - visibleHighlights.length;
            const applicantCount = typeof op.applicant_count === 'number' ? op.applicant_count : 0;

            return (
              <div
                key={op.id}
                className={`glass-panel p-6 rounded-2xl border transition-all space-y-4 flex flex-col justify-between ${
                  op.status === 'stopped'
                    ? 'border-red-500/30 opacity-75'
                    : op.status === 'coming_soon'
                    ? 'border-amber-500/30'
                    : 'border-white/10 hover:border-purple-500/40'
                }`}
              >
                <div className="space-y-3">
                  {/* Top Header */}
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                    <div className="flex items-center gap-2 flex-wrap">
                      {(op.project_code || op.public_id) && (
                        <button
                          type="button"
                          onClick={() => {
                            const code = op.project_code || op.public_id || '';
                            navigator.clipboard?.writeText(code);
                            notify(`Project ID ${code} copied`, 'success');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 font-mono font-extrabold text-[11px] tracking-wider cursor-pointer"
                        >
                          {op.project_code || op.public_id}
                        </button>
                      )}
                      <span className="px-2 py-0.5 rounded bg-purple-500/15 border border-purple-500/30 text-purple-300 font-mono text-[10px] font-bold">
                        Assigned
                      </span>
                    </div>

                    <span
                      className={`px-2.5 py-1 rounded-md text-[10px] font-mono font-bold uppercase ${
                        op.status === 'active'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                          : op.status === 'stopped'
                          ? 'bg-red-500/10 text-red-400 border border-red-500/30'
                          : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                      }`}
                    >
                      {op.status}
                    </span>
                  </div>

                  {/* Poster + Title */}
                  <div className="flex items-start gap-3">
                    {op.poster_url ? (
                      <img
                        src={toBrandedCdnUrl(op.poster_url)}
                        alt={op.title}
                        onError={(e) => {
                          e.currentTarget.src = toCloudinaryDirectUrl(op.poster_url || '');
                        }}
                        className="w-12 h-14 object-cover rounded-lg border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-14 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-purple-400 shrink-0">
                        <Briefcase className="w-6 h-6" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-base text-white leading-snug line-clamp-2">{op.title}</h4>
                      <span className="text-xs font-mono text-cyan-400 block mt-0.5">{op.partner_name}</span>
                      {op.badge && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold">
                          {op.badge}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Description */}
                  <div className="bg-white/[0.02] p-3.5 rounded-xl border border-white/5">
                    <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-line line-clamp-4">
                      {formatPreviewText(op.description || op.about_project)}
                    </p>
                  </div>

                  {/* Work Mode & Payment */}
                  {(op.work_mode || op.payment_info) && (
                    <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                      <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.02] border border-white/5">
                        <span className="text-slate-400 block text-[9px] uppercase">Mode</span>
                        <span className="text-cyan-300 font-bold uppercase truncate block">{op.work_mode || 'Remote'}</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-white/[0.02] border border-white/5">
                        <span className="text-slate-400 block text-[9px] uppercase">Payment</span>
                        <span className="text-emerald-300 font-bold truncate block">{op.payment_info || 'Standard'}</span>
                      </div>
                    </div>
                  )}

                  {/* Highlights */}
                  {visibleHighlights.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {visibleHighlights.map((f, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-[10px] text-emerald-300 font-mono truncate max-w-[200px]"
                          title={f}
                        >
                          • {f}
                        </span>
                      ))}
                      {remainingHighlights > 0 && (
                        <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-400 font-mono">
                          +{remainingHighlights} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleOpenApplications(op)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-mono flex items-center gap-1.5 cursor-pointer font-bold"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Applications ({applicantCount})
                  </button>

                  <div className="flex items-center gap-1.5">
                    {(op.has_work_guide || (op.pdf_link && String(op.pdf_link).trim())) && (
                      <button
                        type="button"
                        onClick={() => handleCopyOpportunityGuide(op)}
                        className={`px-2 sm:px-2.5 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1 cursor-pointer transition-all ${
                          copiedGuideOppId === op.id
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                            : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border-sky-500/30'
                        }`}
                        title="Copy Work Guide Link"
                        aria-label="Copy Work Guide Link"
                      >
                        {copiedGuideOppId === op.id ? (
                          <Check className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="hidden sm:inline">
                          {copiedGuideOppId === op.id ? 'Copied' : 'Guide'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleShareOpportunityCard(op)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1 cursor-pointer transition-all ${
                        sharedOppId === op.id
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-white/5 hover:bg-cyan-500/20 text-slate-300 hover:text-cyan-300 border-white/10'
                      }`}
                    >
                      {sharedOppId === op.id ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                      <span>{sharedOppId === op.id ? 'Copied' : 'Share'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleEditOpportunityClick(op)}
                      disabled={loadingEditOppId === op.id}
                      className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-purple-500/20 text-slate-300 hover:text-purple-300 border border-white/10 text-xs font-mono flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {loadingEditOppId === op.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Edit className="w-3.5 h-3.5" />
                      )}
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpp(op)}
                      className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 cursor-pointer"
                      title="Delete Assigned Project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Enterprise Project Editor Modal */}
      <EnterpriseOpportunityEditorModal
        isOpen={!!editingOpportunity}
        onClose={() => setEditingOpportunity(null)}
        opportunity={editingOpportunity}
        onSave={async (payload) => {
          const finalPayload = {
            ...(editingOpportunity?.id && !isTempId(editingOpportunity.id) ? { id: editingOpportunity.id } : {}),
            ...payload,
          };
          await saveOpportunityToApi(finalPayload, { scopedPortal: true });
          await loadAssignedOpportunities();
          setEditingOpportunity(null);
          notify(`Saved changes to "${finalPayload.title}"!`, 'success');
        }}
        onUploadImage={async (file, folder) => {
          return await uploadImageToCloudinary(file, folder);
        }}
        showToast={(msg, type) => notify(msg, type)}
      />

      {/* Full Candidate Applications Modal */}
      <CandidateApplicationsModal
        isOpen={!!selectedOppForApps}
        onClose={() => setSelectedOppForApps(null)}
        selectedOpp={selectedOppForApps}
        allCandidateApps={allCandidateApps}
        onUpdateApps={(updatedList) => {
          setAllCandidateApps(updatedList);
          loadAssignedOpportunities();
        }}
        showToast={(msg, type) => notify(msg, type)}
      />

      {/* Delete Assigned Project Confirmation Modal */}
      {confirmDeleteOpp && (
        <div
          className="fixed inset-0 z-[1050] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => !isDeleting && setConfirmDeleteOpp(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#0b101d] border border-red-500/30 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 text-red-400">
              <Trash2 className="w-5 h-5" />
              <h3 className="text-base font-bold text-white">Delete Program Opportunity</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Are you sure you want to delete <strong className="text-white">"{confirmDeleteOpp.title}"</strong>? Candidates will no longer be able to view or apply for this program.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setConfirmDeleteOpp(null)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-mono cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-mono font-bold cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Yes, Delete Project'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

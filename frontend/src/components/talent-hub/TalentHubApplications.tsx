import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  FileCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Eye,
  Loader2,
  Calendar,
  Sparkles,
  X,
  ArrowRight,
  Download,
  BookOpen,
  ExternalLink,
  Copy,
  Check,
} from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa6';
import { useTalentHubAuth, ApplicationItem } from './TalentHubAuthContext';
import { downloadApplicationPdf } from '../../services/applicationPdfService';
import { getWorkGuideShareUrl } from '../WorkGuideRenderer';
import { emitAdminToast } from '../../lib/adminToastBus';

interface TalentHubApplicationsProps {
  onNavigateOpportunities?: () => void;
}

export const TalentHubApplications: React.FC<TalentHubApplicationsProps> = ({
  onNavigateOpportunities,
}) => {
  const { applications, opportunities, isDataLoading } = useTalentHubAuth();
  const [selectedApplication, setSelectedApplication] = useState<ApplicationItem | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<string | null>(null);
  const [copiedGuideId, setCopiedGuideId] = useState<string | null>(null);

  const handleDownloadPdf = async (app: ApplicationItem) => {
    try {
      setIsDownloadingPdf(app.id);
      const opp = opportunities.find((o) => o.id === app.opportunity_id);
      await downloadApplicationPdf({
        applicant_id: app.applicant_id || app.id,
        applicant_name: app.applicant_name,
        applicant_email: app.applicant_email,
        applicant_phone: app.applicant_phone,
        opportunity_title: app.opportunity_title,
        partner_name: opp?.partner_name,
        status: app.status || 'pending',
        created_at: app.created_at,
        work_mode: opp?.work_mode,
        payment_info: opp?.payment_info,
        working_hours: opp?.working_hours,
        answers: app.answers,
        custom_questions: opp?.custom_questions,
        terms_accepted: app.terms_accepted,
        terms_accepted_at: app.terms_accepted_at,
      });
      emitAdminToast('PDF Downloaded', `Application PDF for ${app.opportunity_title || 'program'} downloaded.`, 'success');
    } catch (err) {
      console.error('Failed to generate application PDF:', err);
      emitAdminToast('Download Failed', 'Failed to generate application PDF. Please try again.', 'error');
    } finally {
      setIsDownloadingPdf(null);
    }
  };

  const resolveQuestionLabel = (qKey: string, oppId?: string) => {
    if (!oppId || !opportunities || !Array.isArray(opportunities)) return qKey;
    const opp = opportunities.find((o) => o.id === oppId);
    if (opp && Array.isArray(opp.custom_questions)) {
      const matched = opp.custom_questions.find((cq: any) => cq && (cq.id === qKey || cq.key === qKey));
      if (matched && matched.label) {
        return matched.label.trim();
      }
    }
    return qKey;
  };

  // Keyboard accessibility: Close modal on Escape
  useEffect(() => {
    if (!selectedApplication) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedApplication(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [selectedApplication]);

  const getStatusBadge = (status: string) => {
    const s = (status || 'pending').toLowerCase();
    switch (s) {
      case 'accepted':
        return {
          label: 'Accepted',
          badgeClass: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
          icon: CheckCircle2,
          description: 'Your application has been accepted for this program.',
        };
      case 'shortlisted':
        return {
          label: 'Shortlisted',
          badgeClass: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
          icon: Sparkles,
          description: 'Your application has been shortlisted for onboarding.',
        };
      case 'rejected':
        return {
          label: 'Rejected',
          badgeClass: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
          icon: XCircle,
          description: 'Your application was not selected for this opportunity.',
        };
      case 'pending':
      default:
        return {
          label: 'Pending Review',
          badgeClass: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
          icon: Clock,
          description: 'Your application is currently under evaluation.',
        };
    }
  };

  /**
   * Helper to format submitted answer values cleanly.
   * Converts arrays into chip tags rather than raw JSON strings.
   */
  const renderFormattedAnswer = (ans: any) => {
    if (ans === null || ans === undefined || ans === '') {
      return <span className="text-slate-500 italic">Not provided</span>;
    }

    if (Array.isArray(ans)) {
      if (ans.length === 0) return <span className="text-slate-500 italic">None</span>;
      return (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {ans.map((item, idx) => (
            <span
              key={idx}
              className="px-2.5 py-0.5 rounded-lg bg-white/[0.04] border border-white/10 text-xs font-mono text-cyan-200"
            >
              {typeof item === 'object' ? JSON.stringify(item) : String(item)}
            </span>
          ))}
        </div>
      );
    }

    if (typeof ans === 'object') {
      return (
        <div className="space-y-1 mt-1 font-mono text-xs">
          {Object.entries(ans).map(([k, v]) => (
            <div key={k} className="text-slate-300">
              <span className="text-slate-400 capitalize">{k.replace(/([A-Z])/g, ' $1')}: </span>
              <span className="text-white">{String(v)}</span>
            </div>
          ))}
        </div>
      );
    }

    if (typeof ans === 'boolean') {
      return <span className="font-semibold text-white">{ans ? 'Yes' : 'No'}</span>;
    }

    return <span className="text-slate-200 whitespace-pre-wrap leading-relaxed">{String(ans)}</span>;
  };

  return (
    <div className="space-y-4 sm:space-y-6 lg:space-y-8 animate-in fade-in duration-300 w-full max-w-full min-w-0">
      {/* ── Page Header ── */}
      <div data-tour-id="th-apps-header" className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 border-b border-white/10 pb-4 sm:pb-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono font-semibold uppercase tracking-wider mb-2">
            <FileCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Contributor Applications</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight font-display">
            My Applications
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Track your submissions, real-time review statuses, and verified records.
          </p>
        </div>

        {applications.length > 0 && (
          <div className="text-xs font-mono text-slate-400">
            Total Submissions: <span className="text-white font-bold">{applications.length}</span>
          </div>
        )}
      </div>

      {/* ── Applications Content ── */}
      {isDataLoading && applications.length === 0 ? (
        <div className="py-20 flex flex-col items-center justify-center text-slate-400">
          <Loader2 className="w-8 h-8 text-cyan-400 animate-spin mb-3" />
          <p className="text-sm font-mono">Loading your applications...</p>
        </div>
      ) : applications.length === 0 ? (
        <div className="py-16 text-center bg-[#080d19]/90 border border-white/10 rounded-3xl p-8 max-w-lg mx-auto shadow-xl">
          <FileCheck className="w-12 h-12 text-slate-500 mx-auto mb-3" />
          <h3 className="text-base font-bold text-white font-display">No applications yet</h3>
          <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
            You have not applied to any opportunities yet. Browse our active programs and apply to start contributing.
          </p>
          {onNavigateOpportunities && (
            <button
              onClick={onNavigateOpportunities}
              className="mt-5 inline-flex items-center gap-2 py-2.5 px-5 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-mono font-bold shadow-lg shadow-cyan-500/20 cursor-pointer"
            >
              <span>Explore Opportunities</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div data-tour-id="th-apps-list" className="space-y-4">
          {applications.map((app, appIdx) => {
            const statusConfig = getStatusBadge(app.status);
            const StatusIcon = statusConfig.icon;

            return (
              <motion.div
                key={app.id}
                whileHover={{ y: -2 }}
                className="p-5 sm:p-6 rounded-3xl bg-[#080d19]/90 border border-white/10 hover:border-cyan-500/30 shadow-xl transition-all flex flex-col md:flex-row md:items-center justify-between gap-5"
              >
                {/* Left Details */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    {(() => {
                      const opp = opportunities.find((o) => o.id === app.opportunity_id);
                      const projectCode = (opp as any)?.project_code || opp?.public_id || (app as any).project_code;
                      return projectCode ? (
                        <span className="font-mono text-xs font-bold text-cyan-300 px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/20">
                          {projectCode}
                        </span>
                      ) : null;
                    })()}
                    <span className="font-mono text-xs font-bold text-slate-300">
                      ID: {app.applicant_id || app.id?.substring(0, 8)}
                    </span>
                    <span className="text-slate-600">&bull;</span>
                    <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-500" />
                      Applied: {app.created_at ? new Date(app.created_at).toLocaleDateString() : '—'}
                    </span>
                  </div>

                  <h3 className="text-base sm:text-lg font-bold text-white tracking-tight font-display">
                    {app.opportunity_title || 'Opportunity Program'}
                  </h3>

                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span
                      data-tour-id={appIdx === 0 ? 'th-apps-first-status' : undefined}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-bold uppercase tracking-wider ${statusConfig.badgeClass}`}
                    >
                      <StatusIcon className="w-3 h-3" />
                      {statusConfig.label}
                    </span>
                    <span className="hidden sm:inline text-slate-600">&bull;</span>
                    <span className="hidden sm:inline text-slate-400">{statusConfig.description}</span>
                  </div>
                </div>

                {/* Right Action */}
                <div
                  data-tour-id={appIdx === 0 ? 'th-apps-first-actions' : undefined}
                  className="shrink-0 flex flex-wrap items-center gap-2 justify-end"
                >
                  {(() => {
                    const matchedOpp = opportunities.find((o) => o.id === app.opportunity_id);
                    const hasGuide = Boolean(matchedOpp?.has_work_guide);
                    const guidelineHref = hasGuide
                      ? getWorkGuideShareUrl(matchedOpp!.public_id || matchedOpp!.id)
                      : matchedOpp?.pdf_link || '';
                    if (!guidelineHref) return null;
                    return (
                      <a
                        href={guidelineHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 py-2.5 px-3.5 rounded-2xl bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-mono font-semibold text-cyan-300 border border-cyan-500/30 transition-colors cursor-pointer"
                        title={hasGuide ? 'Open Project Guidelines' : 'Open PDF Guidelines'}
                        aria-label="Open Project Guidelines"
                      >
                        <BookOpen className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="hidden sm:inline">Guidelines</span>
                      </a>
                    );
                  })()}
                  <button
                    onClick={() => handleDownloadPdf(app)}
                    disabled={isDownloadingPdf === app.id}
                    className="flex items-center gap-2 py-2.5 px-3.5 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-mono font-semibold text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer disabled:opacity-50"
                    title="Download Application Form as PDF"
                  >
                    {isDownloadingPdf === app.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span className="hidden sm:inline">PDF</span>
                  </button>
                  <button
                    onClick={() => setSelectedApplication(app)}
                    className="flex items-center gap-2 py-2.5 px-4 rounded-2xl bg-white/5 hover:bg-white/10 text-xs font-mono font-semibold text-slate-200 hover:text-white border border-white/10 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-cyan-400" />
                    <span>View Application</span>
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* ── Modal: Redesigned Application Detail Modal ── */}
      <AnimatePresence>
        {selectedApplication && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
            <div
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
              onClick={() => setSelectedApplication(null)}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="relative w-full max-w-xl bg-[#080d19]/98 backdrop-blur-2xl border border-cyan-500/30 rounded-3xl shadow-2xl overflow-hidden z-10 my-6 max-h-[90vh] flex flex-col"
            >
              {/* Header */}
              <div className="sticky top-0 bg-[#080d19]/95 backdrop-blur-md px-6 py-4 border-b border-white/10 flex items-center justify-between z-20">
                <div>
                  <span className="text-[10px] font-mono font-bold text-cyan-400 uppercase tracking-wider">
                    Application Record
                  </span>
                  <p className="text-xs font-mono text-slate-400 mt-0.5">
                    ID: <span className="text-white font-bold">{selectedApplication.applicant_id || selectedApplication.id}</span>
                  </p>
                </div>
                <button
                  onClick={() => setSelectedApplication(null)}
                  className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
                {/* Status Callout Banner */}
                {(() => {
                  const statusConfig = getStatusBadge(selectedApplication.status);
                  const StatusIcon = statusConfig.icon;
                  return (
                    <div className={`p-4 rounded-2xl border flex items-start gap-3 shadow-lg ${statusConfig.badgeClass}`}>
                      <StatusIcon className="w-5 h-5 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-mono font-bold uppercase tracking-wider text-xs block">
                          Current Status: {statusConfig.label}
                        </span>
                        <p className="text-xs mt-0.5 opacity-90 leading-relaxed">{statusConfig.description}</p>
                      </div>
                    </div>
                  );
                })()}

                {/* Opportunity Info */}
                <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">Opportunity</span>
                    {(() => {
                      const opp = opportunities.find((o) => o.id === selectedApplication.opportunity_id);
                      const projectCode = (opp as any)?.project_code || opp?.public_id || (selectedApplication as any).project_code;
                      return projectCode ? (
                        <span className="text-xs font-mono font-bold text-cyan-300 px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30">
                          {projectCode}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <h3 className="text-base font-bold text-white font-display">{selectedApplication.opportunity_title}</h3>
                  <div className="flex flex-wrap items-center gap-4 text-slate-400 text-[11px] font-mono pt-1">
                    <span>Applied: {new Date(selectedApplication.created_at).toLocaleString()}</span>
                  </div>
                </div>

                {/* Applicant Identity (Read-Only) */}
                <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">
                    Applicant Information
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="text-[10px] font-mono text-slate-500 block">Name</span>
                      <span className="font-semibold text-slate-200">{selectedApplication.applicant_name}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-mono text-slate-500 block">Email</span>
                      <span className="font-mono text-cyan-400">{selectedApplication.applicant_email}</span>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="text-[10px] font-mono text-slate-500 block">Contact Phone</span>
                      <span className="font-mono text-slate-200">{selectedApplication.applicant_phone || '—'}</span>
                    </div>
                  </div>
                </div>

                {/* Referral Attribution (Read-Only) */}
                <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-2">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">
                    Referral Information
                  </span>
                  {selectedApplication.referral_code || selectedApplication.referrer_name ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <span className="text-[10px] font-mono text-slate-500 block">Referred by</span>
                        <span className="font-semibold text-emerald-300 font-display">
                          {selectedApplication.referrer_name || 'Zenemoo Contributor'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-mono text-slate-500 block">Referral Code</span>
                        <span className="font-mono font-bold text-cyan-300">
                          {selectedApplication.referral_code || '—'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-slate-400 font-mono text-xs">
                      <span className="w-2 h-2 rounded-full bg-slate-500" />
                      <span>Direct Application</span>
                    </div>
                  )}
                </div>

                {/* Conditional Project Work Guide Card (Only shown when configured for this project) */}
                {(() => {
                  const matchedOpp = opportunities.find((o) => o.id === selectedApplication.opportunity_id);
                  if (!matchedOpp?.has_work_guide) return null;
                  const guideUrl = getWorkGuideShareUrl(matchedOpp.public_id || matchedOpp.id);
                  const waText = `📘 *Project Work Guide*${matchedOpp.public_id ? ` [${matchedOpp.public_id}]` : ''}\n📌 *${selectedApplication.opportunity_title || matchedOpp.title}*\n\nRead project instructions, links & guidelines here:\n${guideUrl}`;
                  return (
                    <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-500/35 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div>
                          <span className="text-[10px] font-mono font-bold text-cyan-300 uppercase tracking-wider block">
                            Project Work Guide
                          </span>
                          <p className="text-xs text-slate-300">
                            Open execution instructions or share the direct guide link on WhatsApp.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <a
                            href={guideUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-mono font-bold text-xs cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" /> Open Guide <ExternalLink className="w-3 h-3" />
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(guideUrl);
                              setCopiedGuideId(selectedApplication.id);
                              emitAdminToast('Guide Link Copied', 'Work guide link copied to clipboard.', 'info');
                              setTimeout(() => setCopiedGuideId(null), 1800);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-mono font-bold text-white cursor-pointer"
                          >
                            {copiedGuideId === selectedApplication.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-cyan-300" />
                            )}
                            <span>{copiedGuideId === selectedApplication.id ? 'Copied' : 'Copy Link'}</span>
                          </button>
                          <a
                            href={`https://wa.me/?text=${encodeURIComponent(waText)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-mono font-bold text-xs cursor-pointer"
                          >
                            <FaWhatsapp className="w-3.5 h-3.5" /> WhatsApp
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Submitted Answers - Formatted cleanly with Chips/Tags */}
                <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-3">
                  <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider block">
                    Submitted Responses
                  </span>
                  {selectedApplication.answers && Object.keys(selectedApplication.answers).length > 0 ? (
                    <div className="space-y-3">
                      {Object.entries(selectedApplication.answers).map(([q, ans], i) => (
                        <div key={i} className="p-3 rounded-xl bg-black/40 border border-white/5 space-y-1">
                          <p className="text-[11px] font-mono font-bold text-slate-400">
                            {resolveQuestionLabel(q, selectedApplication.opportunity_id)}
                          </p>
                          <div className="text-xs">{renderFormattedAnswer(ans)}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No additional questions submitted with this application.</p>
                  )}
                </div>
              </div>

              {/* Modal Footer */}
              <div className="sticky bottom-0 bg-[#080d19]/95 backdrop-blur-md p-4 border-t border-white/10 flex items-center justify-between gap-3">
                <button
                  onClick={() => handleDownloadPdf(selectedApplication)}
                  disabled={isDownloadingPdf === selectedApplication.id}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-bold text-xs font-mono shadow-md shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-50"
                >
                  {isDownloadingPdf === selectedApplication.id ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-950" />
                  ) : (
                    <Download className="w-4 h-4 text-slate-950" />
                  )}
                  <span>Download Application (PDF)</span>
                </button>
                <button
                  onClick={() => setSelectedApplication(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-mono font-bold text-white cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

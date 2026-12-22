import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  Check,
  Copy,
  Globe,
  Hash,
  ListChecks,
  Loader2,
  Printer,
  Share2,
  Sparkles,
} from 'lucide-react';
import { FaWhatsapp } from 'react-icons/fa';
import { opportunityApi } from '../services/api';
import { WorkGuideRenderer, extractGuideHeadings, getWorkGuideShareUrl } from './WorkGuideRenderer';

interface WorkGuidePayload {
  id: string;
  public_id?: string;
  project_code?: string;
  title: string;
  partner_name?: string;
  badge?: string;
  status?: string;
  company_logo?: string;
  work_mode?: string;
  payment_info?: string;
  has_work_guide?: boolean;
  work_guide?: string;
  updated_at?: string | null;
}

interface OpportunityWorkGuidePageProps {
  opportunityId: string;
  onBackToTalentHub: () => void;
  onBackToOpportunity?: () => void;
}

export const OpportunityWorkGuidePage: React.FC<OpportunityWorkGuidePageProps> = ({
  opportunityId,
  onBackToTalentHub,
}) => {
  const [guideData, setGuideData] = useState<WorkGuidePayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Enforce noindex/nofollow so unlisted WhatsApp share guides stay out of search engines
  useEffect(() => {
    let robotsMeta = document.querySelector('meta[name="robots"]');
    const createdMeta = !robotsMeta;
    const prevContent = robotsMeta?.getAttribute('content') || '';
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.setAttribute('name', 'robots');
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute('content', 'noindex, nofollow');

    return () => {
      if (!robotsMeta) return;
      if (createdMeta) {
        robotsMeta.remove();
      } else {
        robotsMeta.setAttribute('content', prevContent || 'index, follow');
      }
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadGuide = async () => {
      if (!opportunityId) {
        setErrorMsg('Invalid project work guide link.');
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await opportunityApi.getWorkGuide(opportunityId);
        if (!mounted) return;
        const payload = res.data?.data;
        if (!payload) {
          setErrorMsg('This project work guide could not be found.');
        } else {
          setGuideData(payload);
          document.title = `${payload.title || 'Project'} — Work Guide | Zenemoo`;
        }
      } catch (err: any) {
        if (!mounted) return;
        setErrorMsg(err?.response?.data?.error || 'Unable to load this project work guide right now.');
      } finally {
        if (mounted) setIsLoading(false);
      }
    };
    loadGuide();
    return () => {
      mounted = false;
    };
  }, [opportunityId]);

  const headings = useMemo(
    () => extractGuideHeadings(guideData?.work_guide || ''),
    [guideData?.work_guide]
  );

  const shareUrl = useMemo(() => {
    const targetSlug = guideData?.public_id || guideData?.id || opportunityId;
    return getWorkGuideShareUrl(targetSlug);
  }, [guideData?.id, guideData?.public_id, opportunityId]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      /* noop */
    }
  };

  const handleShareWhatsApp = () => {
    const codeTag = guideData?.public_id ? ` [${guideData.public_id}]` : '';
    const msg = `📘 *Project Work Guide*${codeTag}\n📌 *${guideData?.title || 'Zenemoo Project'}*\n\nRead step-by-step instructions, tool links & guidelines here:\n${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const handleScrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#040711] text-white relative overflow-x-hidden">
      {/* Background ambient glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-32 w-96 h-96 rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="absolute top-1/3 -right-32 w-96 h-96 rounded-full bg-purple-600/10 blur-[120px]" />
      </div>

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050814]/90 backdrop-blur-xl print:hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToTalentHub}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-mono font-bold text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Talent Hub</span>
            </button>
            <div className="min-w-0 flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-mono font-bold uppercase tracking-widest text-cyan-400 truncate">
                  Project Work Guide {guideData?.public_id ? `• ${guideData.public_id}` : ''}
                </p>
                <h1 className="text-xs sm:text-sm font-bold text-white truncate">
                  {guideData?.title || 'Instructions & Onboarding'}
                </h1>
              </div>
            </div>
          </div>

          {!isLoading && guideData?.has_work_guide && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-mono font-bold text-cyan-200 transition-all cursor-pointer"
                title="Copy direct guide link"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-mono font-bold text-emerald-300 transition-all cursor-pointer"
                title="Share project work guide via WhatsApp"
              >
                <FaWhatsapp className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">WhatsApp</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-mono font-bold text-slate-300 transition-colors cursor-pointer"
                title="Print or Save PDF"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-8">
        {isLoading ? (
          <div className="min-h-[55vh] flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
            <p className="text-xs font-mono text-slate-400 uppercase tracking-widest">
              Loading Project Work Guide...
            </p>
          </div>
        ) : errorMsg || !guideData ? (
          <div className="max-w-lg mx-auto mt-12 p-8 rounded-3xl border border-white/10 bg-[#090d1a] text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 flex items-center justify-center mx-auto">
              <BookOpen className="w-6 h-6 text-red-400" />
            </div>
            <h2 className="text-lg font-bold text-white">Work Guide Unavailable</h2>
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
              {errorMsg || 'This work guide link is no longer active.'}
            </p>
            <button
              type="button"
              onClick={onBackToTalentHub}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-mono font-bold text-xs transition-all cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Go to Talent Hub
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Hero / Project Identity Card */}
            <section className="p-6 sm:p-8 rounded-3xl border border-cyan-500/25 bg-gradient-to-br from-[#0a1020] via-[#080d19] to-[#060913] shadow-2xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div className="flex items-start gap-4 min-w-0">
                  {guideData.company_logo ? (
                    <img
                      src={guideData.company_logo}
                      alt={guideData.partner_name || 'Partner'}
                      className="w-14 h-14 rounded-2xl object-contain bg-white p-1.5 border border-white/15 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
                      <Briefcase className="w-6 h-6 text-cyan-400" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {guideData.public_id && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold uppercase">
                          <Hash className="w-3 h-3" /> {guideData.public_id}
                        </span>
                      )}
                      {guideData.partner_name && (
                        <span className="px-2.5 py-0.5 rounded-lg bg-white/5 border border-white/10 text-slate-300 text-[10px] font-mono font-bold">
                          {guideData.partner_name}
                        </span>
                      )}
                      {guideData.work_mode && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-purple-500/15 border border-purple-500/25 text-purple-300 text-[10px] font-mono font-bold uppercase">
                          <Globe className="w-3 h-3" /> {guideData.work_mode}
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl sm:text-2xl font-extrabold text-white leading-tight">
                      {guideData.title}
                    </h2>
                    <p className="text-xs font-mono text-slate-400">
                      Official Execution &amp; Workflow Instructions {guideData.payment_info ? `• Pay: ${guideData.payment_info}` : ''}
                    </p>
                  </div>
                </div>

                {/* Quick Share Panel */}
                {guideData.has_work_guide && (
                  <div className="flex flex-wrap sm:flex-col items-stretch gap-2 shrink-0 print:hidden">
                    <button
                      type="button"
                      onClick={handleShareWhatsApp}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-green-500 hover:from-emerald-400 hover:to-green-400 text-slate-950 font-mono font-extrabold text-xs shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
                    >
                      <FaWhatsapp className="w-4 h-4" />
                      <span>Share Guide on WhatsApp</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-mono font-bold text-slate-200 transition-colors cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5 text-cyan-400" />}
                      <span>{copiedLink ? 'Guide Link Copied!' : 'Copy Direct Guide URL'}</span>
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Body + Optional Section TOC */}
            {!guideData.has_work_guide || !guideData.work_guide?.trim() ? (
              <div className="p-10 rounded-3xl border border-dashed border-white/15 bg-[#080d19] text-center space-y-3">
                <Sparkles className="w-8 h-8 text-slate-500 mx-auto" />
                <h3 className="text-base font-bold text-white">No Work Guide Added Yet</h3>
                <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
                  Project instructions have not been published for this opportunity yet. Please check your WhatsApp group or Talent Hub updates.
                </p>
              </div>
            ) : (
              <div className={`grid grid-cols-1 ${headings.length >= 2 ? 'lg:grid-cols-[260px_minmax(0,1fr)]' : ''} gap-6 items-start`}>
                {headings.length >= 2 && (
                  <aside className="lg:sticky lg:top-22 p-4 rounded-2xl border border-white/10 bg-[#080d19]/90 space-y-3 print:hidden">
                    <div className="flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider text-cyan-300 border-b border-white/10 pb-2.5">
                      <ListChecks className="w-4 h-4 text-cyan-400" />
                      <span>Guide Sections</span>
                    </div>
                    <nav className="space-y-1 max-h-[60vh] overflow-y-auto pr-1">
                      {headings.map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => handleScrollToSection(h.id)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-cyan-500/10 hover:text-cyan-200 transition-colors cursor-pointer truncate ${
                            h.level === 1
                              ? 'font-bold text-white'
                              : h.level === 2
                              ? 'font-medium text-slate-300 pl-4'
                              : 'text-slate-400 pl-6 text-[11px]'
                          }`}
                          title={h.text}
                        >
                          {h.text}
                        </button>
                      ))}
                    </nav>
                  </aside>
                )}

                <article className="p-5 sm:p-8 rounded-3xl border border-white/10 bg-[#080d19]/95 shadow-2xl min-w-0">
                  <WorkGuideRenderer content={guideData.work_guide} />
                </article>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};

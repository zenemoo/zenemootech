import React, { useEffect, useState, useCallback, useLayoutEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowLeft, ArrowRight, Compass } from 'lucide-react';
import type { TalentHubTab } from './TalentHubLayout';

export interface TourStep {
  id: string;
  title: string;
  description: string;
  desktopDescription?: string;
  mobileDescription?: string;
  /** CSS selectors checked in priority order; the first visible element is highlighted. */
  targets: string[];
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'auto';
}

interface TalentHubOnboardingTourProps {
  isOpen: boolean;
  currentTab: TalentHubTab;
  startAtSpotlight?: boolean;
  contributorName: string;
  hasTeamAccess: boolean;
  onClose: () => void;
  onComplete: () => void;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

const PADDING = 6;
const CARD_WIDTH_MAX = 345;
const VIEWPORT_MARGIN = 14;

export const TalentHubOnboardingTour: React.FC<TalentHubOnboardingTourProps> = ({
  isOpen,
  currentTab,
  startAtSpotlight = false,
  contributorName,
  hasTeamAccess,
  onClose,
  onComplete,
}) => {
  // -1 = brief welcome prompt (first Dashboard visit only), 0..N-1 = active spotlight step
  const [stepIndex, setStepIndex] = useState<number>(startAtSpotlight ? 0 : -1);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  const rawStepsForTab: TourStep[] = useMemo(() => {
    switch (currentTab) {
      case 'profile':
        return [
          {
            id: 'profile-strength',
            title: 'Profile Completeness',
            description:
              'Keep all 8 profile sections filled—especially your date of birth, location, and capabilities—so coordinators can match you quickly.',
            targets: ['[data-tour-id="th-profile-strength"]'],
          },
          {
            id: 'profile-languages',
            title: 'Verified Languages',
            description:
              'Your registered language pairs and speaker capacities determine which speech, audio, and annotation tasks appear for you.',
            targets: ['[data-tour-id="th-profile-languages"]'],
          },
          {
            id: 'profile-equipment',
            title: 'Equipment & Setup',
            description:
              'Review your listed microphone, recording setup, and device specs to verify technical eligibility for studio-grade tasks.',
            targets: ['[data-tour-id="th-profile-equipment"]'],
          },
          {
            id: 'profile-edit',
            title: 'Update Anytime',
            description:
              'Use Edit Profile to update languages, experience records, contact info, or equipment directly without contacting support.',
            targets: ['[data-tour-id="th-profile-edit-btn"]'],
          },
        ];

      case 'opportunities':
        return [
          {
            id: 'opps-search',
            title: 'Search Programs',
            description:
              'Type a language name, task type, or project keyword to filter listed programs instantly.',
            targets: ['[data-tour-id="th-opps-search"]'],
          },
          {
            id: 'opps-filters',
            title: 'Filter by Status',
            description:
              'Tap the Filter button next to the search bar to switch between All Opportunities, Open for Applications, Coming Soon, and Past / Closed.',
            targets: ['[data-tour-id="th-opps-filters"]'],
          },
          {
            id: 'opps-card',
            title: 'Apply or Share Referral Link',
            description:
              'Use the 3 card actions: View Details for full requirements, pay rates & work guide; Refer to copy your referral link; or Apply Now to submit in one click.',
            targets: [
              '[data-tour-id="th-opps-first-actions"]',
              '[data-tour-id="th-opps-first-card"]',
              '[data-tour-id="th-opps-grid"]',
            ],
          },
        ];

      case 'applications':
        return [
          {
            id: 'apps-status',
            title: 'Live Review Status',
            description:
              'Track each submission as coordinators review your profile through Pending, Shortlisted, and Accepted stages.',
            targets: ['[data-tour-id="th-apps-first-status"]', '[data-tour-id="th-apps-header"]'],
          },
          {
            id: 'apps-actions',
            title: 'View Form & Download PDF',
            description:
              'Inspect all submitted responses anytime or download a PDF copy of your official application record.',
            targets: ['[data-tour-id="th-apps-first-actions"]', '[data-tour-id="th-apps-list"]', '[data-tour-id="th-apps-header"]'],
          },
        ];

      case 'referrals':
        return [
          {
            id: 'ref-code',
            title: 'Your Permanent Referral Code',
            description:
              'Copy and share your ZEN referral code. Any candidate applying through your link is automatically attributed to your account.',
            targets: ['[data-tour-id="th-ref-code"]'],
          },
          {
            id: 'ref-stats',
            title: 'Referral Funnel Metrics',
            description:
              'Monitor total referred candidates, submitted applications, shortlisted/accepted hires, and pending reviews in real time.',
            targets: ['[data-tour-id="th-ref-stats"]'],
          },
          {
            id: 'ref-card-counts',
            title: 'Project Referral Counts',
            description:
              'Each project card displays its live Referred, Applied, Selected, and Pending counts so you can track performance at a glance.',
            targets: [
              '[data-tour-id="th-ref-first-counts"]',
              '[data-tour-id="th-ref-first-card"]',
              '[data-tour-id="th-ref-projects"]',
            ],
          },
          {
            id: 'ref-card-group',
            title: 'WhatsApp Group (On / Off & Custom)',
            description:
              'Company WhatsApp stays On by default. Use the ON/OFF toggle to hide WhatsApp links for your referrals (Work Guidelines still send), or click + Add Group / Manage to set your own group link.',
            targets: [
              '[data-tour-id="th-ref-first-group"]',
              '[data-tour-id="th-ref-first-card"]',
              '[data-tour-id="th-ref-projects"]',
            ],
          },
          {
            id: 'ref-card-share',
            title: 'Share Project Link',
            description:
              'Copy your project referral link or share it directly via WhatsApp and native share when the opportunity is accepting applications.',
            targets: [
              '[data-tour-id="th-ref-first-share"]',
              '[data-tour-id="th-ref-first-card"]',
              '[data-tour-id="th-ref-projects"]',
            ],
          },
          {
            id: 'ref-card-view',
            title: 'View Project Referrals',
            description:
              'Click View Project Referrals to inspect the referred candidate list, check application statuses, and export CSV, Excel, or PDF reports.',
            targets: [
              '[data-tour-id="th-ref-first-view"]',
              '[data-tour-id="th-ref-first-card"]',
              '[data-tour-id="th-ref-projects"]',
            ],
          },
        ];

      case 'payments':
        return [
          {
            id: 'pay-summary',
            title: 'Verified Earnings & Tier',
            description:
              'Track your total settled earnings in INR alongside your current contributor tier badge.',
            targets: ['[data-tour-id="th-pay-summary"]'],
          },
          {
            id: 'pay-journey',
            title: 'Contributor Journey Milestones',
            description:
              'Open Contributor Journey to see tier thresholds from Bronze up to Diamond and how close you are to the next level.',
            targets: ['[data-tour-id="th-pay-journey-btn"]'],
          },
          {
            id: 'pay-rank',
            title: 'Rank & Next Milestone',
            description:
              'See your standing among contributors and the exact rupee amount remaining to unlock your next tier.',
            targets: ['[data-tour-id="th-pay-rank"]'],
          },
          {
            id: 'pay-tabs',
            title: 'History & Leaderboard',
            description:
              'Switch between detailed transaction records (filterable by Paid, Pending, or Processing) and the contributor leaderboard.',
            targets: ['[data-tour-id="th-pay-tabs"]', '[data-tour-id="th-pay-filters"]'],
          },
        ];

      case 'pools':
        return [
          {
            id: 'pools-header',
            title: 'Talent Interest Pools',
            description:
              'Signal interest in upcoming data pipelines so project teams can invite matching contributors before public openings.',
            targets: ['[data-tour-id="th-pools-header"]'],
          },
          {
            id: 'pools-tabs',
            title: 'Active Pools vs History',
            description:
              'Switch between open interest pools and your previously submitted pool responses.',
            targets: ['[data-tour-id="th-pools-tabs"]'],
          },
        ];

      case 'team':
        return [
          {
            id: 'team-header',
            title: 'Vendor & Agency Workspace',
            description:
              'View your Vendor Registration Code and manage contributors registered under your team network.',
            targets: ['[data-tour-id="th-team-header"]'],
          },
          {
            id: 'team-stats',
            title: 'Roster & Exports',
            description:
              'Monitor total and active team members, share invite links, and export roster sheets.',
            targets: ['[data-tour-id="th-team-stats"]'],
          },
        ];

      case 'support-zenemooindia':
      case 'support-history':
        return [
          {
            id: 'support-header',
            title: 'Community Support',
            description:
              'Manage voluntary community contributions or view your verified support transaction receipts.',
            targets: ['[data-tour-id="th-support-header"]', '[data-tour-id="th-header-notifications"]'],
          },
          {
            id: 'support-actions',
            title: 'Support Options & Receipts',
            description:
              'Use these quick actions to review past support payments or open a new support contribution.',
            targets: ['[data-tour-id="th-support-actions"]', '[data-tour-id="th-ai-helper"]'],
          },
        ];

      case 'dashboard':
      default:
        return [
          {
            id: 'reg-code',
            title: 'Your Contributor ID',
            description:
              'This unique Registration Code identifies your account across project assignments, referral tracking, and payouts.',
            targets: ['[data-tour-id="th-reg-code"]', '[data-tour-id="th-welcome-hero"]'],
            placement: 'bottom',
          },
          {
            id: 'profile',
            title: 'Profile & Languages',
            description:
              'Keep your languages, skills, and bio current. Project coordinators match openings using verified language pairs on your profile.',
            targets: ['[data-tour-id="th-nav-profile"]', '[data-tour-id="th-mobile-nav-profile"]', '[data-tour-id="th-card-profile"]'],
            placement: 'auto',
          },
          {
            id: 'opportunities',
            title: 'Open Opportunities',
            description:
              'Browse active speech collection, annotation, and multilingual dataset projects and submit applications directly.',
            targets: ['[data-tour-id="th-nav-opportunities"]', '[data-tour-id="th-mobile-nav-opportunities"]', '[data-tour-id="th-card-opportunities"]'],
            placement: 'auto',
          },
          {
            id: 'applications',
            title: 'Application Tracking',
            description:
              'Monitor real-time status updates as your submissions move through Pending Review, Shortlisted, and Accepted.',
            targets: ['[data-tour-id="th-nav-applications"]', '[data-tour-id="th-mobile-nav-applications"]', '[data-tour-id="th-card-applications"]'],
            placement: 'auto',
          },
          {
            id: 'payments-more',
            title: hasTeamAccess ? 'Payouts, Referrals & Team' : 'Payouts & Referrals',
            desktopDescription:
              'Review verified earnings, tier progress, and payout records here—alongside your referral links in the Referrals tab.',
            mobileDescription: hasTeamAccess
              ? 'Open the menu to reach Payments, Referrals, Talent Pools, My Team, and Support History.'
              : 'Open the menu to reach Payments, Referrals, Talent Pools, and Support History.',
            description:
              'Review verified earnings, payout status, and referral links from the navigation bar.',
            targets: ['[data-tour-id="th-nav-payments"]', '[data-tour-id="th-mobile-menu"]'],
            placement: 'auto',
          },
          {
            id: 'notifications-help',
            title: 'Alerts & Support',
            description:
              'Check review updates and announcements in Notifications, or use the assistant drawer in the bottom-right corner whenever you need help.',
            targets: ['[data-tour-id="th-header-notifications"]', '[data-tour-id="th-ai-helper"]'],
            placement: 'bottom',
          },
        ];
    }
  }, [currentTab, hasTeamAccess]);

  const findVisibleTarget = useCallback((selectors: string[]): HTMLElement | null => {
    if (typeof document === 'undefined') return null;
    for (const selector of selectors) {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return el;
      }
    }
    return null;
  }, []);

  // Keep only steps whose target element is currently present on the active page
  const steps: TourStep[] = useMemo(() => {
    if (!isOpen) return rawStepsForTab;
    const filtered = rawStepsForTab.filter((step) => Boolean(findVisibleTarget(step.targets)));
    return filtered.length > 0 ? filtered : rawStepsForTab;
  }, [isOpen, rawStepsForTab, findVisibleTarget]);

  useEffect(() => {
    if (isOpen) {
      setStepIndex(startAtSpotlight ? 0 : -1);
    } else {
      setTargetRect(null);
    }
  }, [isOpen, startAtSpotlight, currentTab]);

  useEffect(() => {
    if (stepIndex >= steps.length) {
      setStepIndex(Math.max(0, steps.length - 1));
    }
  }, [stepIndex, steps.length]);

  const measureCurrentStep = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    if (!isOpen || stepIndex < 0 || stepIndex >= steps.length) {
      setTargetRect(null);
      return;
    }

    const el = findVisibleTarget(steps[stepIndex].targets);
    if (!el) {
      setTargetRect(null);
      return;
    }

    const r = el.getBoundingClientRect();
    setTargetRect({
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
      right: r.right,
      bottom: r.bottom,
    });
  }, [isOpen, stepIndex, steps, findVisibleTarget]);

  // Scroll target smoothly into view on step change before measuring
  useEffect(() => {
    if (!isOpen || stepIndex < 0 || stepIndex >= steps.length) return;
    const el = findVisibleTarget(steps[stepIndex].targets);
    if (el) {
      const r = el.getBoundingClientRect();
      const isOffScreen = r.top < 72 || r.bottom > window.innerHeight - 80;
      if (isOffScreen) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    const t1 = window.setTimeout(measureCurrentStep, 60);
    const t2 = window.setTimeout(measureCurrentStep, 320);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isOpen, stepIndex, steps, findVisibleTarget, measureCurrentStep]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    measureCurrentStep();
    const onResizeOrScroll = () => measureCurrentStep();
    window.addEventListener('resize', onResizeOrScroll, { passive: true });
    window.addEventListener('scroll', onResizeOrScroll, { passive: true });
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll);
    };
  }, [isOpen, measureCurrentStep]);

  const handleFinish = useCallback(() => {
    onComplete();
    onClose();
  }, [onComplete, onClose]);

  const handleNext = useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex((i) => i + 1);
    } else {
      handleFinish();
    }
  }, [stepIndex, steps.length, handleFinish]);

  const handleBack = useCallback(() => {
    if (stepIndex > 0) {
      setStepIndex((i) => i - 1);
    }
  }, [stepIndex]);

  // Keyboard navigation: Escape, Right/Enter, Left
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || (e.key === 'Enter' && stepIndex >= 0)) {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, stepIndex, onClose, handleNext, handleBack]);

  const isDesktop = viewport.w >= 1024;
  const activeStep = isOpen && stepIndex >= 0 && stepIndex < steps.length ? steps[stepIndex] : null;
  const stepCopy = activeStep
    ? isDesktop && activeStep.desktopDescription
      ? activeStep.desktopDescription
      : !isDesktop && activeStep.mobileDescription
      ? activeStep.mobileDescription
      : activeStep.description
    : '';

  // Compute safe popover coordinates clamped inside viewport
  const cardWidth = Math.min(CARD_WIDTH_MAX, viewport.w - VIEWPORT_MARGIN * 2);
  const estimatedCardHeight = 200;

  let cardTop = Math.max(VIEWPORT_MARGIN, (viewport.h - estimatedCardHeight) / 2);
  let cardLeft = Math.max(VIEWPORT_MARGIN, (viewport.w - cardWidth) / 2);

  if (targetRect) {
    const spaceBelow = viewport.h - (targetRect.bottom + PADDING + 12);
    const spaceAbove = targetRect.top - PADDING - 12;

    if (spaceBelow >= estimatedCardHeight || spaceBelow >= spaceAbove) {
      cardTop = Math.min(
        viewport.h - estimatedCardHeight - VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, targetRect.bottom + PADDING + 12)
      );
    } else {
      cardTop = Math.max(
        VIEWPORT_MARGIN,
        targetRect.top - PADDING - 12 - estimatedCardHeight
      );
    }

    const centeredLeft = targetRect.left + targetRect.width / 2 - cardWidth / 2;
    cardLeft = Math.min(
      viewport.w - cardWidth - VIEWPORT_MARGIN,
      Math.max(VIEWPORT_MARGIN, centeredLeft)
    );
  }

  const cutLeft = targetRect ? Math.max(4, targetRect.left - PADDING) : 0;
  const cutTop = targetRect ? Math.max(4, targetRect.top - PADDING) : 0;
  const cutWidth = targetRect ? Math.min(viewport.w - 8, targetRect.width + PADDING * 2) : 0;
  const cutHeight = targetRect ? Math.min(viewport.h - 8, targetRect.height + PADDING * 2) : 0;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[180]"
          role="dialog"
          aria-modal="true"
          aria-label="Talent Hub Guided Walkthrough"
        >
          {/* Step -1: Quiet Welcome Prompt (First-Time Dashboard Open Only) */}
          {stepIndex === -1 && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={onClose}
            >
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-[420px] rounded-2xl bg-[#0d111a] border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.85)] p-6 space-y-5 text-left"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="w-9 h-9 rounded-xl bg-white/[0.06] border border-white/10 flex items-center justify-center text-slate-200 shrink-0">
                    <Compass className="w-4.5 h-4.5 text-cyan-400" />
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                    aria-label="Dismiss guide"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  <h2 className="text-lg font-semibold text-white tracking-tight font-display">
                    Welcome to Talent Hub, {contributorName}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                    Take a short walkthrough to see where your contributor profile, open projects, application statuses, and payout records live.
                  </p>
                </div>

                <div className="rounded-xl bg-white/[0.03] border border-white/10 px-3.5 py-2.5 text-[11px] text-slate-400 leading-relaxed">
                  Click <strong className="text-slate-200">Guide</strong> anytime on any page (Profile, Opportunities, Applications, Referrals, or Payments) for a tour tailored to that section.
                </div>

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Skip for now
                  </button>
                  <button
                    type="button"
                    onClick={() => setStepIndex(0)}
                    className="px-4 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                  >
                    <span>Start Walkthrough</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}

          {/* Steps 0..N-1: Crisp SVG Spotlight Cutout + Floating Popover */}
          {activeStep && (
            <>
              <svg
                className="fixed inset-0 w-full h-full pointer-events-auto"
                onClick={onClose}
              >
                <defs>
                  <mask id="th-tour-spotlight-mask">
                    <rect x="0" y="0" width="100%" height="100%" fill="white" />
                    {targetRect && (
                      <rect
                        x={cutLeft}
                        y={cutTop}
                        width={cutWidth}
                        height={cutHeight}
                        rx="12"
                        ry="12"
                        fill="black"
                      />
                    )}
                  </mask>
                </defs>
                <rect
                  x="0"
                  y="0"
                  width="100%"
                  height="100%"
                  fill="rgba(4, 6, 12, 0.74)"
                  mask="url(#th-tour-spotlight-mask)"
                />
              </svg>

              {targetRect && (
                <motion.div
                  layout
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="fixed pointer-events-none rounded-xl border border-cyan-400/75 ring-1 ring-white/25"
                  style={{
                    top: cutTop,
                    left: cutLeft,
                    width: cutWidth,
                    height: cutHeight,
                  }}
                />
              )}

              <motion.div
                key={`${currentTab}_${activeStep.id}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  top: cardTop,
                  left: cardLeft,
                  width: cardWidth,
                }}
                className="fixed z-[185] rounded-2xl bg-[#0d111a] border border-white/15 shadow-[0_24px_64px_rgba(0,0,0,0.88)] p-4 sm:p-5 text-left"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[11px] font-mono font-medium text-slate-400">
                    Step {stepIndex + 1} of {steps.length}
                  </span>
                  <button
                    type="button"
                    onClick={onClose}
                    className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                    aria-label="Close guide"
                    title="Close (Esc)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <h3 className="text-sm sm:text-[15px] font-semibold text-white tracking-tight">
                  {activeStep.title}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed mt-1.5">
                  {stepCopy}
                </p>

                <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    {steps.map((s, idx) => (
                      <span
                        key={s.id}
                        className={`h-1.5 rounded-full transition-all duration-200 ${
                          idx === stepIndex
                            ? 'w-4 bg-white'
                            : idx < stepIndex
                            ? 'w-1.5 bg-cyan-400/70'
                            : 'w-1.5 bg-white/20'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {stepIndex > 0 && (
                      <button
                        type="button"
                        onClick={handleBack}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <ArrowLeft className="w-3 h-3" />
                        <span>Back</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleNext}
                      className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-950 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>{stepIndex === steps.length - 1 ? 'Done' : 'Next'}</span>
                      {stepIndex < steps.length - 1 && <ArrowRight className="w-3 h-3" />}
                    </button>
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </div>
      )}
    </AnimatePresence>
  );
};

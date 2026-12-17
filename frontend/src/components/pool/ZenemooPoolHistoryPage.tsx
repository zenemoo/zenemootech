import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Clock,
  RefreshCw,
  Calendar,
  ShieldCheck,
  LogOut,
  User,
  Vote,
  Check,
  Search,
  X,
  Ban,
  PauseCircle,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Lock,
} from 'lucide-react';
import { poolApi, PoolHistoryItem } from '../../services/poolApi';
import { supabase } from '../../lib/supabaseClient';
import { setAuthReturnDestination } from '../../lib/authReturnRouting';
import { SeoImage } from '../../seo/components/SeoImage';
import { Navbar } from '../Navbar';
import { useActiveLogo } from '../../lib/useActiveLogo';

const PAGE_SIZE = 6;

interface ZenemooPoolHistoryPageProps {
  onNavigatePools?: () => void;
  onNavigateHome?: () => void;
  onBack?: () => void;
  onNavigateTalentRegistration?: () => void;
  onOpenAiDrawer?: () => void;
}

export const ZenemooPoolHistoryPage: React.FC<ZenemooPoolHistoryPageProps> = ({
  onNavigatePools,
  onNavigateHome,
  onBack,
  onNavigateTalentRegistration,
  onOpenAiDrawer,
}) => {
  const { logoUrl } = useActiveLogo();

  const [sessionUser, setSessionUser] = useState<any>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isInitialHistoryLoading, setIsInitialHistoryLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [history, setHistory] = useState<PoolHistoryItem[]>([]);

  // Filter, Search & Pagination
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'stopped'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  const initialHistoryFetchedRef = useRef(false);

  const loadUserHistory = async (token: string, opts?: { silent?: boolean }) => {
    if (history.length === 0 && !opts?.silent) {
      setIsInitialHistoryLoading(true);
    } else {
      setIsRefreshing(true);
    }
    setErrorMsg('');
    try {
      const res = await poolApi.getAuthenticatedHistory(token);
      if (res.success) {
        setHistory(res.history || []);
      } else {
        setErrorMsg('Failed to load submission history.');
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Failed to load your pool responses. Please try again.');
    } finally {
      setIsInitialHistoryLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const applySession = (session: any) => {
      setSessionUser(session.user);
      setAccessToken(session.access_token);
      if (!initialHistoryFetchedRef.current) {
        initialHistoryFetchedRef.current = true;
        loadUserHistory(session.access_token);
      }
    };

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isMounted) return;
        if (data?.session?.user) {
          applySession(data.session);
        }
      })
      .catch((err: any) => {
        console.warn('[Pool History Auth Check]:', err?.message);
      })
      .finally(() => {
        if (isMounted) setIsAuthChecking(false);
      });

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      if (session?.user) {
        if (event === 'SIGNED_IN') {
          initialHistoryFetchedRef.current = false;
        }
        applySession(session);
      } else if (event === 'SIGNED_OUT') {
        initialHistoryFetchedRef.current = false;
        setSessionUser(null);
        setAccessToken(null);
        setHistory([]);
      }
      setIsAuthChecking(false);
    });

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setIsGoogleLoading(true);
    setErrorMsg('');
    try {
      const returnPath = '/pool/history';
      setAuthReturnDestination(returnPath, 'pool-history');

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${returnPath}`,
          queryParams: { prompt: 'select_account' },
        },
      });

      if (error) {
        setErrorMsg(error.message || 'Google sign in failed. Please try again.');
        setIsGoogleLoading(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to connect to Google authentication.');
      setIsGoogleLoading(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut().catch(() => {});
    initialHistoryFetchedRef.current = false;
    setSessionUser(null);
    setAccessToken(null);
    setHistory([]);
  };

  const displayName =
    sessionUser?.user_metadata?.full_name ||
    sessionUser?.user_metadata?.name ||
    sessionUser?.email?.split('@')[0] ||
    'Talent Contributor';

  const userEmail = sessionUser?.email || '';

  const metrics = useMemo(() => {
    let live = 0;
    let stopped = 0;
    const catSet = new Set<string>();

    history.forEach((h) => {
      const st = String(h.pool_status || 'published').toLowerCase();
      if (st === 'paused' || st === 'closed' || st === 'archived') stopped += 1;
      else live += 1;
      if (h.category) catSet.add(h.category);
    });

    return {
      total: history.length,
      live,
      stopped,
      categories: Array.from(catSet).sort(),
    };
  }, [history]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      const st = String(item.pool_status || 'published').toLowerCase();
      const isStopped = st === 'paused' || st === 'closed' || st === 'archived';
      if (statusFilter === 'published' && isStopped) return false;
      if (statusFilter === 'stopped' && !isStopped) return false;
      if (categoryFilter !== 'all' && (item.category || 'General') !== categoryFilter) return false;
      if (q) {
        const optsText = (item.selected_options || item.selectedOptions || [])
          .map((o) => `${o.option_text || ''} ${o.custom_text || ''}`)
          .join(' ');
        const hay = `${item.pool_title || item.title || ''} ${item.description || ''} ${item.category || ''} ${item.public_id || ''} ${optsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [history, statusFilter, categoryFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE));
  const clampedPage = Math.min(currentPage, totalPages);
  const visibleHistory = useMemo(() => {
    const start = (clampedPage - 1) * PAGE_SIZE;
    return filteredHistory.slice(start, start + PAGE_SIZE);
  }, [filteredHistory, clampedPage]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, categoryFilter, searchQuery]);

  return (
    <div className="min-h-screen bg-[#050505] text-slate-100 flex flex-col justify-between relative selection:bg-cyan-500/30 selection:text-cyan-200 font-sans overflow-x-clip">
      {/* Shared Fixed Top Navbar (Matches All Other Pages) */}
      <Navbar
        onBack={onNavigatePools || onBack || onNavigateHome}
        showBackButton={true}
        backButtonLabel="Back to Pools"
        onOpenAiDrawer={onOpenAiDrawer}
      />

      {/* ── Main Container (Offset for Fixed Navbar) ── */}
      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-24 sm:pt-28 pb-12 flex-1 relative z-10 space-y-6 sm:space-y-8">
        {isAuthChecking ? (
          <div className="py-24 text-center text-slate-400 text-xs flex flex-col items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <RefreshCw className="w-5 h-5 animate-spin" />
            </div>
            <span className="font-mono">Verifying Google identity &amp; responses...</span>
          </div>
        ) : !sessionUser ? (
          /* ── Unauthenticated State: Sign In Card ── */
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="max-w-lg mx-auto bg-gradient-to-b from-[#0c1024]/90 to-[#070a18]/90 border border-cyan-500/30 rounded-3xl p-6 sm:p-9 shadow-2xl backdrop-blur-xl text-center space-y-6"
          >
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-gradient-to-tr from-cyan-500/20 via-blue-500/20 to-purple-600/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400 mx-auto shadow-xl shadow-cyan-500/15">
              <ShieldCheck className="w-7 h-7 sm:w-8 sm:h-8" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-bold text-white font-display tracking-tight">
                My Pool History
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
                Sign in with your verified Google account to review all your submitted Zenemoo Talent Pool responses and update open selections.
              </p>
            </div>

            {errorMsg && (
              <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-4 py-2.5 rounded-xl text-left">
                {errorMsg}
              </p>
            )}

            <div className="space-y-3">
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isGoogleLoading}
                className="w-full py-3.5 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-xs tracking-wider uppercase transition-all shadow-xl shadow-white/10 flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50"
              >
                {isGoogleLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-slate-900" />
                    <span>Connecting to Google...</span>
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </>
                )}
              </button>

              {onNavigatePools && (
                <button
                  type="button"
                  onClick={onNavigatePools}
                  className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer transition"
                >
                  Browse Talent Pools
                </button>
              )}
            </div>
          </motion.div>
        ) : (
          /* ── Authenticated View ── */
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
            {/* Contributor Identity & Actions Header */}
            <div className="p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-cyan-500/25 bg-gradient-to-r from-cyan-950/30 via-[#0a0f26]/90 to-blue-950/30 backdrop-blur-xl shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center text-white font-black text-base shadow-lg shadow-cyan-500/20 shrink-0">
                  <User className="w-5 h-5 sm:w-6 sm:h-6" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="text-base sm:text-xl font-bold text-white font-display leading-snug truncate">
                      {displayName}
                    </h1>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold uppercase inline-flex items-center gap-1 shrink-0">
                      <ShieldCheck className="w-3 h-3 text-emerald-400" />
                      <span>Verified</span>
                    </span>
                  </div>
                  <p className="text-xs text-cyan-300 font-mono mt-0.5 break-all">{userEmail}</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onNavigatePools && (
                  <button
                    type="button"
                    onClick={onNavigatePools}
                    className="px-3.5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Vote className="w-3.5 h-3.5" />
                    <span>Browse Pools</span>
                  </button>
                )}

                {onNavigateTalentRegistration && (
                  <button
                    type="button"
                    onClick={onNavigateTalentRegistration}
                    className="px-3.5 py-2 rounded-xl border border-white/10 hover:border-cyan-500/40 text-xs font-semibold text-slate-200 bg-white/5 cursor-pointer transition"
                  >
                    Register Profile
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => accessToken && loadUserHistory(accessToken, { silent: true })}
                  disabled={isRefreshing || isInitialHistoryLoading}
                  className="px-3.5 py-2 rounded-xl border border-white/10 hover:border-cyan-500/40 text-xs text-slate-200 bg-white/5 transition-all inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3.5 py-2 rounded-xl border border-rose-500/25 hover:border-rose-500/45 text-xs text-rose-300 hover:bg-rose-500/10 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>

            {/* Filter & Search Toolbar */}
            {!isInitialHistoryLoading && history.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-[#080b18]/90 p-3.5 sm:p-4 space-y-3 shadow-lg">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
                    {[
                      { id: 'all', label: `All Responses (${metrics.total})` },
                      { id: 'published', label: `Live Pools (${metrics.live})` },
                      ...(metrics.stopped > 0
                        ? [{ id: 'stopped', label: `Paused / Closed (${metrics.stopped})` }]
                        : []),
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStatusFilter(tab.id as any)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                          statusFilter === tab.id
                            ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="relative w-full sm:w-72">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search your answers or pool ID..."
                      className="w-full pl-10 pr-9 py-2 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500/60 text-xs text-white placeholder:text-slate-500 outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {metrics.categories.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-white/5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1">
                      Topic:
                    </span>
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('all')}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition cursor-pointer ${
                        categoryFilter === 'all'
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                          : 'bg-white/[0.03] text-slate-400 hover:text-white border border-white/10'
                      }`}
                    >
                      All Topics
                    </button>
                    {metrics.categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition cursor-pointer ${
                          categoryFilter === cat
                            ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                            : 'bg-white/[0.03] text-slate-400 hover:text-white border border-white/10'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* History List / Loading / Empty */}
            {isInitialHistoryLoading ? (
              <div className="py-20 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
                  <RefreshCw className="w-5 h-5 animate-spin" />
                </div>
                <span className="font-mono">Loading your submissions...</span>
              </div>
            ) : history.length === 0 ? (
              <div className="max-w-lg mx-auto text-center py-14 px-6 rounded-3xl border border-white/10 bg-[#080b18]/90 space-y-4 shadow-xl">
                <div className="w-14 h-14 rounded-2xl bg-slate-800/80 border border-white/10 flex items-center justify-center mx-auto text-slate-400">
                  <Clock className="w-7 h-7 text-cyan-400" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-white font-display">No Pool Responses Found</h2>
                  <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
                    You haven&apos;t submitted any responses yet under <strong className="text-cyan-300">{userEmail}</strong>.
                  </p>
                </div>
                {onNavigatePools && (
                  <button
                    type="button"
                    onClick={onNavigatePools}
                    className="mt-2 px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs inline-flex items-center gap-2 cursor-pointer shadow-lg shadow-cyan-500/20"
                  >
                    <Vote className="w-4 h-4" />
                    <span>Browse Talent Pools</span>
                  </button>
                )}
              </div>
            ) : visibleHistory.length === 0 ? (
              <div className="max-w-md mx-auto text-center py-12 px-6 rounded-2xl border border-white/10 bg-[#080b18]/80 space-y-3">
                <Search className="w-7 h-7 text-slate-500 mx-auto" />
                <p className="text-sm font-bold text-white">No history entries match your filter</p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setCategoryFilter('all');
                    setSearchQuery('');
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-xs font-semibold text-cyan-300 cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`grid gap-5 sm:gap-6 ${
                    visibleHistory.length === 1 ? 'grid-cols-1 max-w-2xl mx-auto w-full' : 'grid-cols-1 lg:grid-cols-2'
                  }`}
                >
                  {visibleHistory.map((item, idx) => {
                    const statusLower = String(item.pool_status || 'published').toLowerCase();
                    const isClosed = statusLower === 'closed' || statusLower === 'archived';
                    const isPaused = statusLower === 'paused';
                    const isLocked = isClosed || isPaused;
                    const chosenList = item.selected_options || item.selectedOptions || [];
                    const poolHref = item.public_id ? `/pool/${encodeURIComponent(item.public_id)}` : '/pool';

                    return (
                      <div
                        key={item.pool_id || item.public_id || idx}
                        className={`rounded-2xl sm:rounded-3xl border p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-xl transition-all min-w-0 ${
                          isClosed
                            ? 'border-rose-500/25 bg-slate-950/90'
                            : isPaused
                            ? 'border-amber-500/25 bg-[#0e0c18]/95'
                            : 'border-white/10 hover:border-cyan-500/35 bg-gradient-to-b from-[#090f24]/95 via-[#070b1a]/95 to-[#050814]/95'
                        }`}
                      >
                        <div className="space-y-3.5 min-w-0">
                          {/* Status + Category + Public ID */}
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {isClosed ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-rose-500/15 text-rose-300 border border-rose-500/35 inline-flex items-center gap-1">
                                  <Ban className="w-3 h-3" /> CLOSED
                                </span>
                              ) : isPaused ? (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/35 inline-flex items-center gap-1">
                                  <PauseCircle className="w-3 h-3" /> PAUSED
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                  LIVE
                                </span>
                              )}

                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-cyan-500/10 text-cyan-300 border border-cyan-500/25">
                                {item.category || 'AI DATA SOLUTIONS'}
                              </span>
                            </div>

                            {item.public_id && (
                              <span className="text-[10px] font-mono text-slate-400 bg-white/5 px-2 py-0.5 rounded border border-white/10">
                                #{item.public_id}
                              </span>
                            )}
                          </div>

                          {/* Title & Description */}
                          <div className="space-y-1">
                            <h2 className="text-base sm:text-lg font-bold text-white font-display leading-snug break-words">
                              {item.pool_title || item.title}
                            </h2>
                            {item.description && (
                              <p className="text-xs text-slate-300 leading-relaxed line-clamp-2 break-words">
                                {item.description}
                              </p>
                            )}
                          </div>

                          {/* Submitted Options */}
                          <div className="pt-2 border-t border-white/5 space-y-2">
                            <span className="text-[10px] font-mono uppercase text-slate-400 block tracking-wider font-bold">
                              YOUR RECORDED ANSWER
                            </span>
                            <div className="space-y-1.5">
                              {chosenList.map((opt, oIdx) => (
                                <div
                                  key={oIdx}
                                  className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs sm:text-sm font-semibold min-w-0"
                                >
                                  <div className="flex items-start gap-2 min-w-0">
                                    <Check className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0 mt-0.5" />
                                    <span className="break-words">{opt.option_text || (opt as any).text}</span>
                                  </div>
                                  {opt.custom_text && (
                                    <span className="text-slate-300 text-xs font-normal break-words pl-6 sm:pl-0">
                                      Note: {opt.custom_text}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>

                        {/* Card Footer */}
                        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                          <span className="text-slate-400 inline-flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                            <span>
                              {item.submitted_at
                                ? new Date(item.submitted_at).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                  })
                                : 'Recorded'}
                            </span>
                          </span>

                          <a
                            href={poolHref}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                              isLocked
                                ? 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
                                : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-300 hover:bg-cyan-500/25'
                            }`}
                          >
                            {isLocked ? (
                              <>
                                <Lock className="w-3 h-3" />
                                <span>View Pool</span>
                              </>
                            ) : (
                              <>
                                <ExternalLink className="w-3 h-3" />
                                <span>View / Update</span>
                              </>
                            )}
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
                    <span className="text-slate-400 font-mono">
                      Showing {(clampedPage - 1) * PAGE_SIZE + 1}–{Math.min(clampedPage * PAGE_SIZE, filteredHistory.length)} of{' '}
                      <strong className="text-cyan-300">{filteredHistory.length}</strong> responses
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={clampedPage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" /> Prev
                      </button>
                      <span className="px-3 py-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-mono">
                        Page {clampedPage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={clampedPage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                      >
                        Next <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}
      </main>

      {/* ── Public Footer ── */}
      <footer className="relative z-10 bg-[#020307] text-slate-400 border-t border-white/10 pt-10 pb-8 font-sans">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 pb-6 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[2px] shadow-lg shadow-cyan-500/25 shrink-0">
                <SeoImage
                  src={logoUrl || '/assets/logo.png'}
                  alt="Zenemoo Official Logo"
                  width={40}
                  height={40}
                  className="w-full h-full object-contain rounded-full bg-white p-0.5"
                  fallbackSrc="/assets/logo.png"
                />
              </div>
              <div className="flex flex-col">
                <span className="text-lg font-extrabold tracking-wider font-display text-white">ZENEMOO</span>
                <span className="text-[9px] tracking-widest uppercase text-cyan-400 font-mono font-semibold">
                  AI CONTRIBUTOR PLATFORM
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-slate-300">
              <a
                href="/pool"
                onClick={(e) => {
                  if (onNavigatePools) {
                    e.preventDefault();
                    onNavigatePools();
                  }
                }}
                className="hover:text-cyan-400 transition-colors"
              >
                Pools
              </a>
              <a href="/opportunities" className="hover:text-cyan-400 transition-colors">
                Opportunities
              </a>
              <a href="/#services" className="hover:text-cyan-400 transition-colors">
                Services
              </a>
              <a href="/#contact" className="hover:text-cyan-400 transition-colors">
                Contact
              </a>
              <a href="/#terms" className="hover:text-cyan-400 transition-colors">
                Terms &amp; Conditions
              </a>
              <a href="/#privacy" className="hover:text-cyan-400 transition-colors">
                Privacy Policy
              </a>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 font-mono">
            <span>© {new Date().getFullYear()} Zenemoo Technologies. All rights reserved.</span>
            <a href="mailto:info@zenemoo.in" className="text-cyan-400 hover:underline">
              info@zenemoo.in
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};

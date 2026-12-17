import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sparkles,
  CheckCircle2,
  Share2,
  Check,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  User,
  Mail,
  Users,
  Search,
  RefreshCw,
  HelpCircle,
  Menu,
  X,
  Vote,
  Edit3,
  MessageSquare,
  Bell,
  Lock,
  PauseCircle,
  Ban,
  ShieldCheck,
  CheckSquare,
  CircleDot,
} from 'lucide-react';
import { poolApi, PoolItem, PoolHistoryItem } from '../../services/poolApi';
import { SeoImage } from '../../seo/components/SeoImage';
import { supabase } from '../../lib/supabaseClient';
import { setAuthReturnDestination } from '../../lib/authReturnRouting';
import { useActiveLogo } from '../../lib/useActiveLogo';
import { PoolShareModal } from './PoolShareModal';

interface LocalPoolProfile {
  email: string;
  name: string;
  participantType: string;
  authMethod: 'google' | 'manual';
}

interface LocalSubmittedRecord {
  optionIds: string[];
  optionTexts: string[];
  customText?: string;
  submittedAt: string;
}

const STORAGE_KEY = 'zenemoo_pool_profile';
const LOCAL_ANSWERS_KEY = 'zenemoo_pool_local_answers';
const PENDING_OPTION_STORAGE_KEY = 'zenemoo_pool_pending_option';
const PAGE_SIZE = 6;

const PARTICIPANT_TYPES = [
  { id: 'Individual', label: 'Individual Contributor', desc: 'Working independently on freelance / project tasks' },
  { id: 'Vendor / Agency', label: 'Vendor / Agency', desc: 'Managing an agency team or delivering bulk deliverables' },
  { id: 'Team Leader', label: 'Team Leader', desc: 'Leading a group of linguistic or annotation specialists' },
  { id: 'Other', label: 'Other', desc: 'Institution, student, or other participant' },
];

// Extract option ID from URL query/hash or persistent session storage (for 1-click links)
function getOptionIdFromUrlOrStorage(publicId?: string | null): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const searchOpt = searchParams.get('option');
    if (searchOpt && /^[A-Za-z0-9_-]{1,128}$/.test(searchOpt)) {
      return searchOpt;
    }

    if (window.location.hash && window.location.hash.includes('option=')) {
      const hashQuery = window.location.hash.split('?')[1];
      if (hashQuery) {
        const hashParams = new URLSearchParams(hashQuery);
        const hashOpt = hashParams.get('option');
        if (hashOpt && /^[A-Za-z0-9_-]{1,128}$/.test(hashOpt)) {
          return hashOpt;
        }
      }
    }

    const stored = localStorage.getItem(PENDING_OPTION_STORAGE_KEY) || sessionStorage.getItem(PENDING_OPTION_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && (!publicId || parsed.publicId === publicId) && parsed.optionId) {
        return parsed.optionId;
      }
    }
  } catch (_) {}
  return null;
}

function getPoolLockState(pool: PoolItem) {
  const status = String(pool.status || 'published').toLowerCase();
  const isExpired = Boolean(pool.end_time && new Date(pool.end_time).getTime() < Date.now());
  const isClosed = Boolean(pool.is_closed) || status === 'closed' || isExpired;
  const isPaused = Boolean(!isClosed && (pool.is_paused || status === 'paused'));
  const isOpen = Boolean(!isClosed && !isPaused && status === 'published' && pool.is_open !== false);
  return { isClosed, isPaused, isLocked: isClosed || isPaused || !isOpen, isOpen };
}

interface ZenemooPoolPageProps {
  initialPublicId?: string | null;
  onNavigateHome?: () => void;
  onBack?: () => void;
  onNavigateTalentRegistration?: () => void;
  onNavigateHistory?: () => void;
}

export const ZenemooPoolPage: React.FC<ZenemooPoolPageProps> = ({
  initialPublicId,
  onNavigateHome,
  onBack,
  onNavigateTalentRegistration,
  onNavigateHistory,
}) => {
  const { logoUrl, isLoading: isLogoLoading } = useActiveLogo();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Auth & Profile
  const [sessionUser, setSessionUser] = useState<any>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [userHistory, setUserHistory] = useState<PoolHistoryItem[]>([]);
  const [isGoogleAuthLoading, setIsGoogleAuthLoading] = useState(false);

  const [profile, setProfile] = useState<LocalPoolProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  // Local submitted answers persistence (covers manual profiles + optimistic transitions)
  const [localAnswers, setLocalAnswers] = useState<Record<string, LocalSubmittedRecord>>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_ANSWERS_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Modal state (Browse-first: only opened on user demand or unauthenticated submit attempt)
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [onboardingMode, setOnboardingMode] = useState<'choice' | 'manual' | 'google_type'>('choice');
  const [tempEmail, setTempEmail] = useState(profile?.email || '');
  const [tempType, setTempType] = useState(profile?.participantType || 'Individual');
  const [tempName, setTempName] = useState(profile?.name || '');
  const [onboardingError, setOnboardingError] = useState('');

  // Pools list
  const [pools, setPools] = useState<PoolItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters, Search & Pagination
  const [statusTab, setStatusTab] = useState<'all' | 'open' | 'answered' | 'stopped'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // Card interaction state
  const [selectedOptionsMap, setSelectedOptionsMap] = useState<Record<string, string[]>>({});
  const [customTextMap, setCustomTextMap] = useState<Record<string, string>>({});
  const [editingPoolIds, setEditingPoolIds] = useState<Record<string, boolean>>({});
  const [expandedOptionsMap, setExpandedOptionsMap] = useState<Record<string, boolean>>({});
  const [expandedDescMap, setExpandedDescMap] = useState<Record<string, boolean>>({});
  const [submittingPoolId, setSubmittingPoolId] = useState<string | null>(null);
  const [submitFeedbackMap, setSubmitFeedbackMap] = useState<Record<string, { message: string; isError?: boolean }>>({});

  // Queued submission waiting for quick profile completion
  const [queuedSubmitPool, setQueuedSubmitPool] = useState<PoolItem | null>(null);

  // Share Modal state
  const [sharingPool, setSharingPool] = useState<PoolItem | null>(null);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);

  const autoSubmittedRef = useRef<Set<string>>(new Set());
  const initialHistoryFetchedRef = useRef(false);

  const fetchUserHistory = async (token: string) => {
    try {
      const res = await poolApi.getAuthenticatedHistory(token);
      if (res.success && Array.isArray(res.history)) {
        setUserHistory(res.history);
      }
    } catch (_) {}
  };

  // Helper: Core submission execution logic (optimistic, smooth, no full page refresh)
  const executePoolSubmission = async (
    pool: PoolItem,
    optionIdsToSubmit: string[],
    targetProfile: LocalPoolProfile | null
  ) => {
    const lockState = getPoolLockState(pool);
    if (lockState.isLocked) {
      setSubmitFeedbackMap((prev) => ({
        ...prev,
        [pool.id]: {
          message: lockState.isPaused
            ? 'This pool is temporarily paused and not accepting responses.'
            : 'This pool is closed and no longer accepting responses.',
          isError: true,
        },
      }));
      return;
    }

    if (!targetProfile || !targetProfile.email) {
      setQueuedSubmitPool(pool);
      setTempEmail(profile?.email || '');
      setTempName(profile?.name || '');
      setTempType(profile?.participantType || 'Individual');
      setOnboardingMode('choice');
      setIsProfileModalOpen(true);
      return;
    }

    if (optionIdsToSubmit.length === 0) {
      setSubmitFeedbackMap((prev) => ({
        ...prev,
        [pool.id]: { message: 'Please select an answer before submitting.', isError: true },
      }));
      return;
    }

    setSubmittingPoolId(pool.id);
    setSubmitFeedbackMap((prev) => {
      const copy = { ...prev };
      delete copy[pool.id];
      return copy;
    });

    try {
      const res = await poolApi.submitPublicResponse({
        publicId: pool.public_id,
        email: targetProfile.email,
        name: targetProfile.name,
        participantType: targetProfile.participantType,
        selectedOptionIds: optionIdsToSubmit,
        customText: customTextMap[pool.id] || '',
      });

      if (res.success) {
        const isUpdate = Boolean(res.is_update || res.updated);
        const nowIso = new Date().toISOString();
        const chosenLabels = optionIdsToSubmit
          .map((oid) => (pool.options || []).find((o) => o.id === oid)?.option_text)
          .filter(Boolean) as string[];

        setSubmitFeedbackMap((prev) => ({
          ...prev,
          [pool.id]: {
            message: res.message || (isUpdate ? 'Response updated successfully!' : 'Response recorded successfully!'),
            isError: false,
          },
        }));

        setEditingPoolIds((prev) => ({ ...prev, [pool.id]: false }));
        setQueuedSubmitPool(null);

        // Save locally so card stays smoothly marked Submitted without re-fetching
        setLocalAnswers((prev) => {
          const updated = {
            ...prev,
            [pool.id]: {
              optionIds: optionIdsToSubmit,
              optionTexts: chosenLabels,
              customText: customTextMap[pool.id] || '',
              submittedAt: nowIso,
            },
          };
          try {
            localStorage.setItem(LOCAL_ANSWERS_KEY, JSON.stringify(updated));
          } catch (_) {}
          return updated;
        });

        // Optimistically update userHistory too so all UI indicators stay in sync
        setUserHistory((prev) => {
          const newEntry: PoolHistoryItem = {
            pool_id: pool.id,
            public_id: pool.public_id,
            pool_title: pool.title,
            description: pool.description || null,
            category: pool.category || 'General',
            pool_status: pool.status,
            submitted_at: nowIso,
            updated_at: nowIso,
            selected_options: optionIdsToSubmit.map((oid, idx) => ({
              option_id: oid,
              option_text: chosenLabels[idx] || '',
              custom_text: customTextMap[pool.id] || null,
            })),
            selectedOptions: optionIdsToSubmit.map((oid, idx) => ({
              option_id: oid,
              option_text: chosenLabels[idx] || '',
              custom_text: customTextMap[pool.id] || null,
            })),
          };
          const filtered = prev.filter((h) => h.pool_id !== pool.id && h.public_id !== pool.public_id);
          return [newEntry, ...filtered];
        });

        // Update response count accurately (prefer backend count, never double-increment on update)
        setPools((prevList) =>
          prevList.map((p) => {
            if (p.id !== pool.id) return p;
            const nextCount =
              typeof res.total_responses_count === 'number'
                ? res.total_responses_count
                : (p.total_responses_count || 0) + (isUpdate ? 0 : 1);
            return { ...p, total_responses_count: nextCount };
          })
        );

        try {
          localStorage.removeItem(PENDING_OPTION_STORAGE_KEY);
          sessionStorage.removeItem(PENDING_OPTION_STORAGE_KEY);
        } catch (_) {}
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to record response. Please try again.';
      setSubmitFeedbackMap((prev) => ({
        ...prev,
        [pool.id]: { message: msg, isError: true },
      }));
    } finally {
      setSubmittingPoolId(null);
    }
  };

  // Sync Google OAuth Session (single initial history fetch — zero duplicate flicker)
  useEffect(() => {
    let isMounted = true;

    const applySession = (session: any) => {
      const gUser = session.user;
      const token = session.access_token;
      setSessionUser(gUser);
      setAccessToken(token);

      const gEmail = gUser.email || '';
      const gName = gUser.user_metadata?.full_name || gUser.user_metadata?.name || gEmail.split('@')[0] || '';

      setProfile((prev) => {
        const nextProf: LocalPoolProfile = {
          email: gEmail,
          name: gName,
          participantType: prev?.participantType || 'Individual',
          authMethod: 'google',
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProf));
        } catch (_) {}
        return nextProf;
      });
      setIsProfileModalOpen(false);

      if (!initialHistoryFetchedRef.current) {
        initialHistoryFetchedRef.current = true;
        fetchUserHistory(token);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      if (isMounted && data?.session?.user) {
        applySession(data.session);
      }
    }).catch(() => {});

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
        setUserHistory([]);
      }
    });

    return () => {
      isMounted = false;
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  // Load Pools from Cloudflare D1 (keeps cards visible during manual refresh)
  const loadPoolsData = async (isManualRefresh = false) => {
    if (isManualRefresh && pools.length > 0) {
      setIsRefreshing(true);
    } else {
      setIsInitialLoading(true);
    }
    setLoadError(null);
    try {
      if (initialPublicId) {
        const res = await poolApi.getPoolByPublicId(initialPublicId);
        if (res.success && res.pool) {
          setPools([res.pool]);
        } else {
          setLoadError('Talent pool not found or has been removed.');
        }
      } else {
        const res = await poolApi.getActivePools();
        if (res.success && Array.isArray(res.pools)) {
          setPools(res.pools);
        } else {
          setPools([]);
        }
      }
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || 'Unable to load talent pools. Please check your connection.');
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadPoolsData();
  }, [initialPublicId]);

  const userHistoryMap = useMemo(() => {
    const map = new Map<string, PoolHistoryItem>();
    userHistory.forEach((h) => {
      if (h.pool_id) map.set(h.pool_id, h);
      if (h.public_id) map.set(h.public_id, h);
      if (h.pool_title) map.set(h.pool_title.trim().toLowerCase(), h);
    });
    return map;
  }, [userHistory]);

  // Synchronize initial selections from user's history or local saved answers (only when not editing)
  useEffect(() => {
    if (pools.length === 0) return;

    setSelectedOptionsMap((prev) => {
      const updated = { ...prev };
      let changed = false;

      pools.forEach((p) => {
        if (editingPoolIds[p.id] || (updated[p.id] && updated[p.id].length > 0)) return;

        const histEntry =
          userHistoryMap.get(p.id) ||
          userHistoryMap.get(p.public_id) ||
          userHistoryMap.get(p.title.trim().toLowerCase());

        if (histEntry) {
          const rawOpts = histEntry.selected_options || histEntry.selectedOptions || [];
          const optIds: string[] = [];
          rawOpts.forEach((so) => {
            if (so.option_id) optIds.push(so.option_id);
            else if (so.option_text) {
              const matched = (p.options || []).find(
                (o) => o.option_text.trim().toLowerCase() === so.option_text.trim().toLowerCase()
              );
              if (matched) optIds.push(matched.id);
            }
          });
          if (optIds.length > 0) {
            updated[p.id] = optIds;
            changed = true;
          }
        } else if (localAnswers[p.id]?.optionIds?.length) {
          updated[p.id] = localAnswers[p.id].optionIds;
          changed = true;
        }
      });

      return changed ? updated : prev;
    });
  }, [pools, userHistoryMap, localAnswers, editingPoolIds]);

  // One-Click ?option= Link Resolution (blocked safely if pool is paused/closed)
  useEffect(() => {
    if (pools.length === 0 || isInitialLoading) return;

    pools.forEach((pool) => {
      const { isLocked } = getPoolLockState(pool);
      const optionIdParam = getOptionIdFromUrlOrStorage(pool.public_id);
      if (!optionIdParam || isLocked) return;

      const matchedOption = (pool.options || []).find((o) => o.id === optionIdParam);
      if (!matchedOption) return;

      setSelectedOptionsMap((prev) => {
        const currentList = prev[pool.id] || [];
        if (!pool.allow_multiple) {
          return { ...prev, [pool.id]: [matchedOption.id] };
        }
        return currentList.includes(matchedOption.id)
          ? prev
          : { ...prev, [pool.id]: [...currentList, matchedOption.id] };
      });

      if (!pool.allow_multiple) {
        const autoKey = `${pool.id}_${matchedOption.id}_${profile?.email || 'pending'}`;
        if (profile && profile.email) {
          if (!autoSubmittedRef.current.has(autoKey)) {
            autoSubmittedRef.current.add(autoKey);
            executePoolSubmission(pool, [matchedOption.id], profile);
          }
        } else {
          try {
            const pendingPayload = JSON.stringify({ publicId: pool.public_id, optionId: matchedOption.id });
            localStorage.setItem(PENDING_OPTION_STORAGE_KEY, pendingPayload);
            sessionStorage.setItem(PENDING_OPTION_STORAGE_KEY, pendingPayload);
          } catch (_) {}
          setQueuedSubmitPool(pool);
          setOnboardingMode('choice');
          setIsProfileModalOpen(true);
        }
      }
    });
  }, [pools, profile, isInitialLoading]);

  // Google OAuth Sign-In
  const handleStartGoogleAuth = async () => {
    setIsGoogleAuthLoading(true);
    setOnboardingError('');
    try {
      let optionParam = '';
      if (initialPublicId) {
        const currentPool = pools.find((p) => p.public_id === initialPublicId || p.id === initialPublicId);
        const selIds = currentPool ? selectedOptionsMap[currentPool.id] : [];
        const optId = selIds?.[0] || getOptionIdFromUrlOrStorage(initialPublicId);
        if (optId) {
          optionParam = `?option=${encodeURIComponent(optId)}`;
          try {
            const pendingPayload = JSON.stringify({ publicId: initialPublicId, optionId: optId });
            localStorage.setItem(PENDING_OPTION_STORAGE_KEY, pendingPayload);
            sessionStorage.setItem(PENDING_OPTION_STORAGE_KEY, pendingPayload);
          } catch (_) {}
        }
      }

      const returnPath = initialPublicId
        ? `/pool/${encodeURIComponent(initialPublicId)}${optionParam}`
        : '/pool';

      setAuthReturnDestination(returnPath, 'pool');

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}${returnPath}`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        setOnboardingError(error.message || 'Google sign-in failed.');
        setIsGoogleAuthLoading(false);
      }
    } catch (err: any) {
      setOnboardingError(err?.message || 'Failed to initiate Google authentication.');
      setIsGoogleAuthLoading(false);
    }
  };

  // Save Manual / Role Profile & run any queued submission seamlessly
  const handleSaveProfile = (authMethod: 'google' | 'manual') => {
    setOnboardingError('');
    const emailNorm = (authMethod === 'google' ? sessionUser?.email || tempEmail : tempEmail).trim().toLowerCase();
    const nameClean = (authMethod === 'google' ? tempName || profile?.name || displayName : tempName).trim();

    if (!emailNorm || !emailNorm.includes('@')) {
      setOnboardingError('Please enter a valid email address.');
      return;
    }
    if (!nameClean) {
      setOnboardingError('Please enter your name.');
      return;
    }
    if (!tempType) {
      setOnboardingError('Please select a participant category.');
      return;
    }

    const newProfile: LocalPoolProfile = {
      email: emailNorm,
      name: nameClean,
      participantType: tempType,
      authMethod,
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newProfile));
    } catch (_) {}

    setProfile(newProfile);
    setIsProfileModalOpen(false);

    if (queuedSubmitPool) {
      const selIds = selectedOptionsMap[queuedSubmitPool.id] || [];
      if (selIds.length > 0) {
        executePoolSubmission(queuedSubmitPool, selIds, newProfile);
      }
      setQueuedSubmitPool(null);
    }
  };

  const handleOptionToggle = (pool: PoolItem, optionId: string) => {
    const { isLocked } = getPoolLockState(pool);
    if (isLocked) return; // Non-respondable when paused or stopped

    const currentList = selectedOptionsMap[pool.id] || [];
    if (!pool.allow_multiple) {
      setSelectedOptionsMap((prev) => ({ ...prev, [pool.id]: [optionId] }));
    } else {
      const exists = currentList.includes(optionId);
      const updated = exists ? currentList.filter((id) => id !== optionId) : [...currentList, optionId];
      setSelectedOptionsMap((prev) => ({ ...prev, [pool.id]: updated }));
    }

    if (submitFeedbackMap[pool.id]) {
      setSubmitFeedbackMap((prev) => {
        const copy = { ...prev };
        delete copy[pool.id];
        return copy;
      });
    }
  };

  const toggleEditing = (poolId: string) => {
    setEditingPoolIds((prev) => ({ ...prev, [poolId]: !prev[poolId] }));
  };

  const displayName =
    sessionUser?.user_metadata?.full_name ||
    sessionUser?.user_metadata?.name ||
    sessionUser?.email?.split('@')[0] ||
    profile?.name ||
    'Talent Contributor';

  // Derived pool counts, categories, filtering & pagination
  const poolMetrics = useMemo(() => {
    let open = 0;
    let answered = 0;
    let openAnswered = 0;
    let stopped = 0;
    const catSet = new Set<string>();

    pools.forEach((p) => {
      const { isLocked, isOpen } = getPoolLockState(p);
      const hasResp = Boolean(
        userHistoryMap.get(p.id) ||
          userHistoryMap.get(p.public_id) ||
          userHistoryMap.get(p.title.trim().toLowerCase()) ||
          localAnswers[p.id] ||
          submitFeedbackMap[p.id]?.isError === false
      );
      if (p.category) catSet.add(p.category);
      if (isOpen) open += 1;
      if (isLocked) stopped += 1;
      if (hasResp) {
        answered += 1;
        if (isOpen) openAnswered += 1;
      }
    });

    return {
      total: pools.length,
      open,
      answered,
      openAnswered,
      stopped,
      categories: Array.from(catSet).sort(),
    };
  }, [pools, userHistoryMap, localAnswers, submitFeedbackMap]);

  const filteredPools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pools.filter((p) => {
      const { isLocked, isOpen } = getPoolLockState(p);
      const hasResp = Boolean(
        userHistoryMap.get(p.id) ||
          userHistoryMap.get(p.public_id) ||
          userHistoryMap.get(p.title.trim().toLowerCase()) ||
          localAnswers[p.id] ||
          submitFeedbackMap[p.id]?.isError === false
      );

      if (statusTab === 'open' && !isOpen) return false;
      if (statusTab === 'answered' && !hasResp) return false;
      if (statusTab === 'stopped' && !isLocked) return false;
      if (categoryFilter !== 'all' && (p.category || 'General') !== categoryFilter) return false;

      if (q) {
        const hay = `${p.title} ${p.description || ''} ${p.category || ''} ${p.public_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pools, statusTab, categoryFilter, searchQuery, userHistoryMap, localAnswers, submitFeedbackMap]);

  const totalPages = Math.max(1, Math.ceil(filteredPools.length / PAGE_SIZE));
  const clampedPage = Math.min(currentPage, totalPages);
  const visiblePools = useMemo(() => {
    if (initialPublicId) return filteredPools;
    const start = (clampedPage - 1) * PAGE_SIZE;
    return filteredPools.slice(start, start + PAGE_SIZE);
  }, [filteredPools, clampedPage, initialPublicId]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, categoryFilter, searchQuery]);

  const openProfileEditor = (targetMode: 'choice' | 'manual' | 'google_type') => {
    setTempEmail(sessionUser?.email || profile?.email || '');
    setTempName(
      sessionUser?.user_metadata?.full_name ||
        sessionUser?.user_metadata?.name ||
        profile?.name ||
        ''
    );
    setTempType(profile?.participantType || 'Individual');
    setOnboardingError('');
    setOnboardingMode(targetMode);
    setIsProfileModalOpen(true);
  };

  const completionPct =
    poolMetrics.open > 0 ? Math.min(100, Math.round((poolMetrics.openAnswered / poolMetrics.open) * 100)) : 0;

  return (
    <div className="min-h-screen bg-[#05060b] text-slate-100 flex flex-col justify-between selection:bg-cyan-500/30 selection:text-cyan-200 font-sans overflow-x-hidden">
      {/* ── Public Navbar ── */}
      <header className="sticky top-0 z-40 bg-[#070913]/95 backdrop-blur-xl border-b border-white/10 px-4 sm:px-8 py-3.5 shadow-xl shadow-black/50">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              if (onNavigateHome) {
                e.preventDefault();
                onNavigateHome();
              }
            }}
            className="flex items-center gap-3 group cursor-pointer shrink-0"
            aria-label="Zenemoo Home"
          >
            {isLogoLoading ? (
              <div className="w-10 h-10 rounded-full bg-slate-900 animate-pulse border border-white/10 shrink-0" />
            ) : (
              <div className="relative w-10 h-10 rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[2px] shadow-lg shadow-cyan-500/30 group-hover:scale-105 transition-all shrink-0">
                <SeoImage
                  src={logoUrl || '/assets/logo.png'}
                  alt="Zenemoo Official Logo"
                  width={40}
                  height={40}
                  className="w-full h-full object-contain rounded-full bg-white p-0.5"
                  fallbackSrc="/assets/logo.png"
                />
              </div>
            )}
            <div className="flex flex-col">
              <span className="text-lg sm:text-xl font-black tracking-wider font-display text-white group-hover:text-cyan-400 transition-colors leading-none">
                ZENEMOO
              </span>
              <span className="text-[9px] font-mono text-cyan-400 tracking-wider uppercase mt-0.5">
                TALENT INTEREST POOLS
              </span>
            </div>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-xs font-semibold tracking-wide">
            <a
              href="/pool"
              onClick={(e) => {
                if (initialPublicId && onBack) {
                  e.preventDefault();
                  onBack();
                }
              }}
              className="text-cyan-400 font-bold transition-colors cursor-pointer"
            >
              Pools
            </a>
            <a href="/opportunities" className="text-slate-300 hover:text-cyan-400 transition-colors">
              Opportunities
            </a>
            <a href="/#services" className="text-slate-300 hover:text-cyan-400 transition-colors">
              Services
            </a>
            <a href="/#contact" className="text-slate-300 hover:text-cyan-400 transition-colors">
              Contact
            </a>
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            {sessionUser ? (
              <>
                <button
                  type="button"
                  onClick={() => openProfileEditor('google_type')}
                  className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer transition"
                  title="Edit participant category"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span className="uppercase tracking-wider truncate max-w-[140px]">{displayName}</span>
                </button>
                {onNavigateHistory && (
                  <button
                    type="button"
                    onClick={onNavigateHistory}
                    className="px-4 py-1.5 rounded-xl bg-[#00c5ff] hover:bg-[#38d4ff] text-slate-950 font-bold text-xs transition-all flex items-center gap-1.5 shadow-md shadow-cyan-500/20 cursor-pointer active:scale-95"
                  >
                    <Vote className="w-3.5 h-3.5" />
                    <span>My History</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {onNavigateHistory && (
                  <button
                    type="button"
                    onClick={onNavigateHistory}
                    className="px-3.5 py-1.5 rounded-xl border border-white/10 hover:border-cyan-500/40 text-xs text-slate-300 hover:text-white bg-white/5 transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <Vote className="w-3.5 h-3.5 text-cyan-400" />
                    <span>My History</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleStartGoogleAuth}
                  disabled={isGoogleAuthLoading}
                  className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-xs transition-all flex items-center gap-2 shadow-md cursor-pointer disabled:opacity-50 active:scale-95"
                >
                  {isGoogleAuthLoading ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <User className="w-3.5 h-3.5 text-blue-600" />
                  )}
                  <span>Sign In</span>
                </button>

                {onNavigateTalentRegistration && (
                  <button
                    type="button"
                    onClick={onNavigateTalentRegistration}
                    className="px-3.5 py-1.5 rounded-xl border border-cyan-500/30 hover:border-cyan-500/60 bg-cyan-500/10 text-cyan-300 font-semibold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>Register Profile</span>
                  </button>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="md:hidden p-2 rounded-xl border border-white/10 text-slate-300 hover:text-white bg-white/5 cursor-pointer"
            aria-label="Toggle Navigation Menu"
          >
            {mobileNavOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="md:hidden border-t border-white/10 mt-3 pt-4 pb-2 space-y-3 overflow-hidden"
            >
              <nav className="flex flex-col space-y-1.5 text-sm font-semibold">
                <a
                  href="/pool"
                  onClick={() => setMobileNavOpen(false)}
                  className="px-3 py-2 rounded-lg bg-cyan-500/10 text-cyan-300 font-bold"
                >
                  Pools
                </a>
                <a
                  href="/opportunities"
                  onClick={() => setMobileNavOpen(false)}
                  className="px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 hover:text-cyan-400"
                >
                  Opportunities
                </a>
                <a
                  href="/#services"
                  onClick={() => setMobileNavOpen(false)}
                  className="px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 hover:text-cyan-400"
                >
                  Services
                </a>
                <a
                  href="/#contact"
                  onClick={() => setMobileNavOpen(false)}
                  className="px-3 py-2 rounded-lg hover:bg-white/5 text-slate-200 hover:text-cyan-400"
                >
                  Contact
                </a>
              </nav>

              <div className="pt-3 border-t border-white/10 space-y-2">
                {sessionUser ? (
                  <div className="space-y-2">
                    <div className="p-3 rounded-xl bg-white/5 text-xs text-slate-300 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{displayName}</p>
                        <p className="text-[11px] text-cyan-300 font-mono truncate">{sessionUser.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          openProfileEditor('google_type');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] text-white shrink-0"
                      >
                        Role
                      </button>
                    </div>

                    {onNavigateHistory && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          onNavigateHistory();
                        }}
                        className="w-full py-2.5 rounded-xl bg-cyan-500 text-black font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Vote className="w-3.5 h-3.5" />
                        <span>My Pool History</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileNavOpen(false);
                        handleStartGoogleAuth();
                      }}
                      className="w-full py-2.5 rounded-xl bg-white text-black font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <span>Continue with Google</span>
                    </button>

                    {onNavigateHistory && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          onNavigateHistory();
                        }}
                        className="w-full py-2.5 rounded-xl border border-white/10 hover:border-cyan-500/40 text-slate-200 text-xs font-semibold bg-white/5 flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Vote className="w-3.5 h-3.5 text-cyan-400" />
                        <span>My Pool History</span>
                      </button>
                    )}

                    {onNavigateTalentRegistration && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileNavOpen(false);
                          onNavigateTalentRegistration();
                        }}
                        className="w-full py-2.5 rounded-xl border border-cyan-500/30 text-cyan-300 text-xs font-semibold bg-cyan-500/10 flex items-center justify-center cursor-pointer"
                      >
                        <span>Register Profile</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* ── Main Content Container ── */}
      <main className={`${initialPublicId ? 'max-w-3xl' : 'max-w-6xl'} mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-9 flex-1 space-y-6 sm:space-y-8`}>
        {/* Back button when inspecting single shared pool */}
        {initialPublicId && onBack && (
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 text-cyan-400" />
              <span>View All Talent Pools</span>
            </button>
          </div>
        )}

        {/* ── Hero Section ── */}
        {!initialPublicId && (
          <div className="text-center space-y-3 max-w-2xl mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-widest">
              <Sparkles className="w-3 h-3 text-cyan-400" />
              <span>ZENEMOO INTEREST POOLS</span>
            </div>

            <h1 className="text-2xl sm:text-4xl md:text-5xl font-black text-white font-display tracking-tight leading-tight">
              Quick questions.{' '}
              <span className="bg-gradient-to-r from-cyan-400 to-blue-500 bg-clip-text text-transparent">
                Better opportunities.
              </span>
            </h1>

            <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto leading-relaxed">
              Browse live project polls, submit your availability in seconds, and track your submitted responses — open pools stay interactive while paused or closed pools remain visible for reference.
            </p>
          </div>
        )}

        {/* ── Contributor Identity Strip (Browse-First, Zero Blocking Popup) ── */}
        <div className="rounded-2xl border border-white/10 bg-[#090d1e]/90 px-4 py-3 sm:px-5 sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
              profile?.email
                ? profile.authMethod === 'google'
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-cyan-500/15 border-cyan-500/30 text-cyan-300'
                : 'bg-white/5 border-white/10 text-slate-400'
            }`}>
              {profile?.authMethod === 'google' ? <ShieldCheck className="w-4 h-4" /> : <User className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              {profile?.email ? (
                <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs sm:text-sm font-bold text-white truncate">{profile.name}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/5 border border-white/10 text-cyan-300">
                      {profile.participantType}
                    </span>
                    {profile.authMethod === 'google' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                        Verified
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-slate-400 truncate">{profile.email}</p>
                </>
              ) : (
                <>
                  <p className="text-xs sm:text-sm font-semibold text-white">Browsing as Guest</p>
                  <p className="text-[11px] text-slate-400">
                    Explore any poll freely — sign in or enter quick details when ready to submit.
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {profile?.email ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    openProfileEditor(profile.authMethod === 'google' ? 'google_type' : 'manual')
                  }
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer transition"
                >
                  {profile.authMethod === 'google' ? 'Change Role' : 'Edit Details'}
                </button>
                {profile.authMethod === 'manual' && (
                  <button
                    type="button"
                    onClick={handleStartGoogleAuth}
                    disabled={isGoogleAuthLoading}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-xs cursor-pointer transition"
                  >
                    Link Google
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openProfileEditor('manual')}
                  className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-slate-200 cursor-pointer transition"
                >
                  Enter Quick Details
                </button>
                <button
                  type="button"
                  onClick={handleStartGoogleAuth}
                  disabled={isGoogleAuthLoading}
                  className="px-3.5 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs cursor-pointer transition"
                >
                  Sign In with Google
                </button>
              </>
            )}
          </div>
        </div>

        {/* ── Filter, Search & Completion Progress Bar (Multi-Pool List Mode) ── */}
        {!initialPublicId && !isInitialLoading && pools.length > 0 && (
          <div className="rounded-2xl border border-white/10 bg-[#080b18]/90 p-3.5 sm:p-4 space-y-3 shadow-lg">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              {/* Status Filter Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
                {[
                  { id: 'all', label: `All (${poolMetrics.total})` },
                  { id: 'open', label: `Live Open (${poolMetrics.open})` },
                  { id: 'answered', label: `Answered (${poolMetrics.answered})` },
                  ...(poolMetrics.stopped > 0
                    ? [{ id: 'stopped', label: `Paused / Closed (${poolMetrics.stopped})` }]
                    : []),
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusTab(tab.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                      statusTab === tab.id
                        ? 'bg-cyan-500 text-slate-950 font-bold shadow-md shadow-cyan-500/20'
                        : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search + Refresh + Progress */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                {poolMetrics.open > 0 && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/40 border border-white/10 text-[11px] font-mono text-slate-300 shrink-0">
                    <span>
                      Answered{' '}
                      <strong className="text-emerald-400">
                        {poolMetrics.openAnswered}/{poolMetrics.open}
                      </strong>
                    </span>
                    <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                        style={{ width: `${completionPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 flex-1 sm:w-64">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search pools or ID..."
                      className="w-full pl-8.5 pr-8 py-1.5 rounded-xl bg-black/40 border border-white/10 focus:border-cyan-500/60 text-xs text-white placeholder:text-slate-500 outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => loadPoolsData(true)}
                    disabled={isRefreshing}
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-cyan-400 cursor-pointer shrink-0 disabled:opacity-50"
                    title="Refresh pools"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
            </div>

            {/* Category Filter Pills (if multiple categories) */}
            {poolMetrics.categories.length > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-white/5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mr-1">Topic:</span>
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
                {poolMetrics.categories.map((cat) => (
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

        {/* ── Loading / Empty / Error States ── */}
        {isInitialLoading ? (
          <div className="py-20 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
              <RefreshCw className="w-5 h-5 animate-spin" />
            </div>
            <span className="font-mono">Loading Zenemoo Talent Pools...</span>
          </div>
        ) : loadError || pools.length === 0 ? (
          <div className="max-w-md mx-auto text-center py-14 px-6 rounded-3xl border border-white/10 bg-[#080b18]/90 space-y-4 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-slate-800/80 border border-white/10 flex items-center justify-center mx-auto text-slate-400">
              <HelpCircle className="w-7 h-7 text-cyan-400" />
            </div>
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-white font-display">
                {loadError ? 'Pool Unavailable' : 'No Talent Pools Available'}
              </h2>
              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                {loadError || 'Zenemoo does not have any pools posted right now. New project interest polls are added frequently.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => loadPoolsData()}
              className="px-4 py-2 rounded-xl bg-cyan-500 text-black font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer shadow-md shadow-cyan-500/20 active:scale-95"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        ) : visiblePools.length === 0 ? (
          <div className="max-w-md mx-auto text-center py-12 px-6 rounded-2xl border border-white/10 bg-[#080b18]/80 space-y-3">
            <Search className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-sm font-bold text-white">No pools match this filter</p>
            <button
              type="button"
              onClick={() => {
                setStatusTab('all');
                setCategoryFilter('all');
                setSearchQuery('');
              }}
              className="px-3.5 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-xs font-semibold text-cyan-300 cursor-pointer"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          /* ── Responsive Pool Cards Grid ── */
          <>
            <div className={`grid gap-5 sm:gap-6 ${initialPublicId ? 'grid-cols-1 max-w-2xl mx-auto' : 'grid-cols-1 lg:grid-cols-2'}`}>
              {visiblePools.map((pool) => {
                const { isClosed, isPaused, isLocked, isOpen } = getPoolLockState(pool);

                const histEntry =
                  userHistoryMap.get(pool.id) ||
                  userHistoryMap.get(pool.public_id) ||
                  userHistoryMap.get(pool.title.trim().toLowerCase());
                const localSaved = localAnswers[pool.id];

                const selectedIds = selectedOptionsMap[pool.id] || [];
                const hasResponded = Boolean(
                  histEntry || localSaved || submitFeedbackMap[pool.id]?.isError === false
                );
                const isEditing = Boolean(editingPoolIds[pool.id]) && !isLocked;
                const feedback = submitFeedbackMap[pool.id];
                const isSubmitting = submittingPoolId === pool.id;
                const isOtherSelected = (pool.options || []).some(
                  (o) => o.option_text.toLowerCase().includes('other') && selectedIds.includes(o.id)
                );

                const answeredLabels: string[] = [];
                if (histEntry?.selected_options?.length) {
                  histEntry.selected_options.forEach((so) => {
                    if (so.option_text) answeredLabels.push(so.option_text);
                  });
                } else if (localSaved?.optionTexts?.length) {
                  answeredLabels.push(...localSaved.optionTexts);
                } else if (selectedIds.length > 0) {
                  selectedIds.forEach((sid) => {
                    const match = (pool.options || []).find((o) => o.id === sid);
                    if (match) answeredLabels.push(match.option_text);
                  });
                }

                const submissionDate =
                  histEntry?.submitted_at || localSaved?.submittedAt || pool.updated_at || pool.created_at;
                const isDescLong = Boolean(pool.description && pool.description.length > 165);
                const showFullDesc = Boolean(expandedDescMap[pool.id]);
                const showAllAnsweredOpts = Boolean(expandedOptionsMap[pool.id]);
                const useCompactTwoColOpts =
                  (pool.options || []).length >= 4 &&
                  (pool.options || []).every((o) => o.option_text.length <= 28);

                return (
                  <motion.div
                    key={pool.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    className={`rounded-2xl sm:rounded-3xl border transition-all duration-200 p-4 sm:p-6 flex flex-col justify-between gap-4 shadow-xl min-w-0 ${
                      isClosed
                        ? 'bg-slate-950/90 border-rose-500/25 opacity-90'
                        : isPaused
                        ? 'bg-[#0e0c18]/95 border-amber-500/25 opacity-95'
                        : hasResponded && !isEditing
                        ? 'bg-gradient-to-b from-[#09161f]/95 via-[#060f16]/95 to-[#04080d]/95 border-emerald-500/35'
                        : 'bg-gradient-to-b from-[#0a1026]/95 via-[#070b1c]/95 to-[#050714]/95 border-white/10 hover:border-cyan-500/35'
                    }`}
                  >
                    <div className="space-y-3.5 min-w-0">
                      {/* Card Top Status & Meta Badges */}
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
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              LIVE
                            </span>
                          )}

                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-cyan-500/10 text-cyan-300 border border-cyan-500/25">
                            {pool.category || 'AI DATA SOLUTIONS'}
                          </span>

                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono text-slate-300 bg-white/5 border border-white/10 inline-flex items-center gap-1">
                            {pool.allow_multiple ? (
                              <>
                                <CheckSquare className="w-3 h-3 text-purple-400" /> Multi-Select
                              </>
                            ) : (
                              <>
                                <CircleDot className="w-3 h-3 text-cyan-400" /> Pick 1
                              </>
                            )}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {hasResponded && (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 inline-flex items-center gap-1">
                              <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />
                              <span>Submitted</span>
                            </span>
                          )}
                          {pool.total_responses_count > 0 && (
                            <span className="text-[11px] text-slate-400 font-mono inline-flex items-center gap-1">
                              <Users className="w-3 h-3 text-cyan-400" />
                              <span>{pool.total_responses_count}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Question Title & Description */}
                      <div className="space-y-1.5">
                        <h2 className="text-base sm:text-lg font-bold text-white font-display leading-snug break-words">
                          {pool.title}
                        </h2>
                        {pool.description && (
                          <div>
                            <p
                              className={`text-xs sm:text-sm text-slate-300 leading-relaxed break-words ${
                                isDescLong && !showFullDesc ? 'line-clamp-3' : ''
                              }`}
                            >
                              {pool.description}
                            </p>
                            {isDescLong && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDescMap((prev) => ({ ...prev, [pool.id]: !prev[pool.id] }))
                                }
                                className="text-[11px] text-cyan-400 hover:underline font-semibold mt-1 inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                {showFullDesc ? 'Show less' : 'Read full details'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Stopped / Paused Banner (when locked) */}
                      {isLocked && (
                        <div
                          className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                            isClosed
                              ? 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                              : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                          }`}
                        >
                          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            <p className="font-bold">
                              {isClosed ? 'Pool Closed — Submissions Stopped' : 'Pool Temporarily Paused'}
                            </p>
                            <p className="text-[11px] opacity-85">
                              {isClosed
                                ? 'This poll is no longer accepting new responses or edits.'
                                : 'Submissions are paused right now. Options below are view-only.'}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* ── Answered Clean Summary View (when responded & not editing) ── */}
                      {hasResponded && !isEditing ? (
                        <div className="space-y-3 pt-1">
                          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 flex items-start gap-2.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            <div className="space-y-1 flex-1 min-w-0">
                              <p className="font-bold text-white text-xs sm:text-sm">Your response is saved</p>
                              {answeredLabels.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                  {answeredLabels.map((lbl, idx) => (
                                    <span
                                      key={idx}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-xs font-semibold text-emerald-100 break-words"
                                    >
                                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                                      {lbl}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {(customTextMap[pool.id] || localSaved?.customText) && (
                                <p className="text-[11px] text-slate-300 pt-1 break-words">
                                  Note: {customTextMap[pool.id] || localSaved?.customText}
                                </p>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedOptionsMap((prev) => ({ ...prev, [pool.id]: !prev[pool.id] }))
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-cyan-300 cursor-pointer"
                          >
                            {showAllAnsweredOpts ? (
                              <>
                                <ChevronUp className="w-3.5 h-3.5" /> Hide all options
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3.5 h-3.5" /> View all {(pool.options || []).length} options
                              </>
                            )}
                          </button>

                          {showAllAnsweredOpts && (
                            <div className={`grid gap-2 ${useCompactTwoColOpts ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                              {(pool.options || []).map((opt) => {
                                const isSel =
                                  selectedIds.includes(opt.id) || answeredLabels.includes(opt.option_text);
                                return (
                                  <div
                                    key={opt.id}
                                    className={`p-2.5 rounded-xl border flex items-center gap-2 text-xs ${
                                      isSel
                                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100 font-bold'
                                        : 'bg-white/[0.02] border-white/5 text-slate-500 opacity-65'
                                    }`}
                                  >
                                    <Check className={`w-3.5 h-3.5 shrink-0 ${isSel ? 'text-emerald-400' : 'opacity-20'}`} />
                                    <span className="break-words min-w-0 flex-1">{opt.option_text}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      ) : (
                        /* ── Interactive Options (or Read-Only Disabled when Paused/Closed) ── */
                        <div className="space-y-2 pt-1">
                          <div className={`grid gap-2 ${useCompactTwoColOpts ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                            {(pool.options || []).map((opt) => {
                              const isSelected = selectedIds.includes(opt.id);
                              return (
                                <button
                                  type="button"
                                  key={opt.id}
                                  disabled={isLocked}
                                  onClick={() => handleOptionToggle(pool, opt.id)}
                                  className={`w-full text-left p-3 rounded-xl border transition-all flex items-center gap-2.5 min-w-0 ${
                                    isLocked
                                      ? 'bg-white/[0.02] border-white/5 text-slate-500 cursor-not-allowed opacity-70'
                                      : isSelected
                                      ? 'bg-cyan-500/15 border-cyan-400 text-white shadow-md shadow-cyan-500/15 cursor-pointer'
                                      : 'bg-white/[0.02] border-white/10 text-slate-200 hover:border-cyan-500/40 hover:bg-white/[0.04] cursor-pointer'
                                  }`}
                                >
                                  <div
                                    className={`w-4 h-4 rounded-${pool.allow_multiple ? 'md' : 'full'} border flex items-center justify-center shrink-0 ${
                                      isLocked
                                        ? 'border-slate-700'
                                        : isSelected
                                        ? 'border-cyan-400 bg-cyan-400'
                                        : 'border-slate-500'
                                    }`}
                                  >
                                    {isSelected &&
                                      (pool.allow_multiple ? (
                                        <Check className="w-3 h-3 text-black stroke-[3]" />
                                      ) : (
                                        <div className="w-1.5 h-1.5 rounded-full bg-black" />
                                      ))}
                                  </div>
                                  <span className="text-xs sm:text-sm font-medium leading-snug break-words min-w-0 flex-1">
                                    {opt.option_text}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {!isLocked && isOtherSelected && (
                            <input
                              type="text"
                              placeholder="Please specify additional details..."
                              value={customTextMap[pool.id] || ''}
                              onChange={(e) =>
                                setCustomTextMap((prev) => ({
                                  ...prev,
                                  [pool.id]: e.target.value,
                                }))
                              }
                              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-cyan-500/40 text-xs text-white placeholder-slate-500 outline-none focus:ring-1 focus:ring-cyan-400"
                            />
                          )}
                        </div>
                      )}
                    </div>

                    {/* ── Card Footer Actions ── */}
                    <div className="pt-3.5 border-t border-white/10 space-y-2.5">
                      {feedback && (
                        <p
                          className={`text-xs px-3.5 py-2 rounded-xl ${
                            feedback.isError
                              ? 'text-rose-300 bg-rose-500/10 border border-rose-500/25'
                              : 'text-emerald-300 bg-emerald-500/10 border border-emerald-500/25'
                          }`}
                        >
                          {feedback.message}
                        </p>
                      )}

                      {isLocked ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-mono text-[11px] font-semibold ${
                              isClosed
                                ? 'bg-rose-500/10 border-rose-500/25 text-rose-300'
                                : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                            }`}
                          >
                            <Lock className="w-3.5 h-3.5" />
                            {isClosed ? 'Responses Closed' : 'Submissions Paused'}
                          </span>
                          <div className="flex items-center gap-2">
                            {hasResponded && onNavigateHistory && (
                              <button
                                type="button"
                                onClick={onNavigateHistory}
                                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer"
                              >
                                My History
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSharingPool(pool);
                                setIsShareModalOpen(true);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                              Share
                            </button>
                          </div>
                        </div>
                      ) : hasResponded && !isEditing ? (
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                          <div className="text-[11px] text-slate-400 font-mono flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            <span>
                              Submitted{' '}
                              {submissionDate
                                ? `· ${new Date(submissionDate).toLocaleDateString('en-IN', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                  })}`
                                : ''}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            {onNavigateHistory && (
                              <button
                                type="button"
                                onClick={onNavigateHistory}
                                className="px-3 py-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <Vote className="w-3.5 h-3.5" />
                                <span>History</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setSharingPool(pool);
                                setIsShareModalOpen(true);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5 text-cyan-400" />
                              <span>Share</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => toggleEditing(pool.id)}
                              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-slate-300" />
                              <span>Update</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={isSubmitting || selectedIds.length === 0}
                            onClick={() => executePoolSubmission(pool, selectedIds, profile)}
                            className={`w-full py-2.5 sm:py-3 rounded-xl font-bold text-xs tracking-wider uppercase transition-all flex items-center justify-center gap-2 ${
                              selectedIds.length > 0 && !isSubmitting
                                ? 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 shadow-lg shadow-cyan-500/25 cursor-pointer active:scale-[0.99]'
                                : 'bg-slate-800/80 text-slate-500 border border-white/5 cursor-not-allowed'
                            }`}
                          >
                            {isSubmitting ? (
                              <>
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                <span>{hasResponded ? 'Saving Update...' : 'Submitting Response...'}</span>
                              </>
                            ) : (
                              <span>{hasResponded ? 'Save Updated Response' : 'Submit Response →'}</span>
                            )}
                          </button>

                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 pt-0.5 flex-wrap">
                            <span>
                              {profile?.email ? `Submitting as ${profile.name}` : 'Quick sign-in/details asked on submit'}
                            </span>
                            <div className="flex items-center gap-3">
                              {isEditing && (
                                <button
                                  type="button"
                                  onClick={() => toggleEditing(pool.id)}
                                  className="text-slate-300 hover:text-white cursor-pointer"
                                >
                                  Cancel
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSharingPool(pool);
                                  setIsShareModalOpen(true);
                                }}
                                className="text-cyan-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Share2 className="w-3 h-3" />
                                <span>Share Pool</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>

            {/* Clean Pagination Bar when > 6 pools */}
            {!initialPublicId && totalPages > 1 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
                <span className="text-slate-400 font-mono">
                  Showing {(clampedPage - 1) * PAGE_SIZE + 1}–{Math.min(clampedPage * PAGE_SIZE, filteredPools.length)} of{' '}
                  <strong className="text-cyan-300">{filteredPools.length}</strong> pools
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

        {/* ── Compact HOW IT WORKS Strip ── */}
        <div className="pt-6 border-t border-white/10 space-y-4 text-center">
          <h3 className="text-xs font-mono uppercase tracking-widest text-cyan-400 font-bold">
            HOW IT WORKS
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4 text-left">
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-1.5">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400 mb-2">
                <MessageSquare className="w-3.5 h-3.5" />
              </div>
              <h4 className="text-xs font-bold text-white">1. Answer</h4>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Pick your interests and availability across live Zenemoo polls.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-1.5">
              <div className="w-7 h-7 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 mb-2">
                <Sparkles className="w-3.5 h-3.5" />
              </div>
              <h4 className="text-xs font-bold text-white">2. Match</h4>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Our team matches your capabilities with upcoming AI &amp; data projects.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/5 space-y-1.5">
              <div className="w-7 h-7 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 mb-2">
                <Bell className="w-3.5 h-3.5" />
              </div>
              <h4 className="text-xs font-bold text-white">3. Get Invited</h4>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Receive direct email &amp; project invites tailored to your profile.
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* ── Dismissible Contributor Onboarding / Edit Modal ── */}
      <AnimatePresence>
        {isProfileModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              setIsProfileModalOpen(false);
              setQueuedSubmitPool(null);
            }}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0, y: 16 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.96, opacity: 0, y: 16 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-gradient-to-b from-[#0c1024] to-[#070a18] border border-cyan-500/30 rounded-3xl p-5 sm:p-7 shadow-2xl relative"
            >
              <button
                type="button"
                onClick={() => {
                  setIsProfileModalOpen(false);
                  setQueuedSubmitPool(null);
                }}
                className="absolute right-4 top-4 p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 mb-5 pr-8">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-cyan-500 to-blue-600 flex items-center justify-center text-white font-bold shadow-lg shadow-cyan-500/30 shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-white font-display">
                    {queuedSubmitPool ? 'Quick Step to Submit' : 'Contributor Details'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {onboardingMode === 'choice'
                      ? 'Choose how you want to record your answer'
                      : onboardingMode === 'google_type'
                      ? 'Select your participant category'
                      : 'Enter your contact info once to submit'}
                  </p>
                </div>
              </div>

              {onboardingError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 px-3.5 py-2.5 rounded-xl mb-4">
                  {onboardingError}
                </p>
              )}

              {onboardingMode === 'choice' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Sign in with Google to save your answer history across devices, or enter your name and email manually.
                  </p>

                  <button
                    type="button"
                    onClick={handleStartGoogleAuth}
                    disabled={isGoogleAuthLoading}
                    className="w-full py-3.5 rounded-xl bg-white hover:bg-slate-100 text-slate-950 font-bold text-xs tracking-wider uppercase transition-all shadow-xl shadow-white/10 flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50"
                  >
                    {isGoogleAuthLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-slate-900" />
                        <span>Connecting to Google...</span>
                      </>
                    ) : (
                      <span>Continue with Google</span>
                    )}
                  </button>

                  <div className="flex items-center gap-3 py-1">
                    <div className="h-px bg-white/10 flex-1" />
                    <span className="text-[10px] uppercase font-semibold tracking-wider text-slate-500 font-mono">OR</span>
                    <div className="h-px bg-white/10 flex-1" />
                  </div>

                  <button
                    type="button"
                    onClick={() => setOnboardingMode('manual')}
                    className="w-full py-3 rounded-xl border border-white/15 hover:border-cyan-500/40 text-slate-200 bg-slate-900/60 font-semibold text-xs tracking-wider transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Enter Details Manually</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {onboardingMode === 'google_type' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl border border-cyan-500/30 bg-cyan-950/20 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-cyan-500/20 flex items-center justify-center text-cyan-300 font-bold shrink-0">
                      <User className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-white truncate">{tempName || displayName}</p>
                      <p className="text-[11px] text-cyan-300 font-mono truncate">{tempEmail || sessionUser?.email}</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-cyan-300">
                      Participant Category *
                    </label>
                    <div className="space-y-2">
                      {PARTICIPANT_TYPES.map((t) => (
                        <button
                          type="button"
                          key={t.id}
                          onClick={() => setTempType(t.id)}
                          className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-all flex items-start gap-3 ${
                            tempType === t.id
                              ? 'bg-cyan-500/10 border-cyan-400 text-white shadow-md shadow-cyan-500/10'
                              : 'bg-slate-900/60 border-white/10 text-slate-300 hover:border-white/20'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                              tempType === t.id ? 'border-cyan-400 bg-cyan-400' : 'border-slate-500'
                            }`}
                          >
                            {tempType === t.id && <div className="w-1.5 h-1.5 rounded-full bg-black" />}
                          </div>
                          <div>
                            <p className="text-xs font-bold text-slate-100">{t.label}</p>
                            <p className="text-[11px] text-slate-400 leading-tight mt-0.5">{t.desc}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsProfileModalOpen(false)}
                      className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveProfile('google')}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-black font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <span>Save Category</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {onboardingMode === 'manual' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveProfile('manual');
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-1.5">
                      Email Address *
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="email"
                        required
                        placeholder="e.g. name@example.com"
                        value={tempEmail}
                        onChange={(e) => setTempEmail(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-white/15 focus:border-cyan-400 text-xs text-white placeholder-slate-500 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-1.5">
                      Full Name *
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="text"
                        required
                        placeholder="e.g. Prem Kumar"
                        value={tempName}
                        onChange={(e) => setTempName(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-white/15 focus:border-cyan-400 text-xs text-white placeholder-slate-500 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-1.5">
                      Participant Type *
                    </label>
                    <select
                      value={tempType}
                      onChange={(e) => setTempType(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-white/15 focus:border-cyan-400 text-xs text-white outline-none"
                    >
                      {PARTICIPANT_TYPES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => setOnboardingMode('choice')}
                      className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-black font-bold text-xs flex items-center gap-2 cursor-pointer"
                    >
                      <span>{queuedSubmitPool ? 'Save & Submit' : 'Save Details'}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
                  if (initialPublicId && onBack) {
                    e.preventDefault();
                    onBack();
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

      <PoolShareModal
        isOpen={isShareModalOpen}
        pool={sharingPool}
        onClose={() => {
          setIsShareModalOpen(false);
          setSharingPool(null);
        }}
      />
    </div>
  );
};

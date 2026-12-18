import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  ImageIcon,
  Upload,
  Trash2,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Monitor,
  ShieldCheck,
  X,
  FileCheck,
  Eye,
  Info,
  Link as LinkIcon,
  Calendar,
  Clock,
  Pause,
  Play,
  Edit3,
  Zap,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { brandingApi, ScheduledLogoItem } from '../services/api';
import { useActiveLogo, notifyLogoUpdated } from '../lib/useActiveLogo';
import { SeoImage } from '../seo/components/SeoImage';

type UploadState =
  | 'IDLE'
  | 'SELECTED'
  | 'VALIDATING'
  | 'UPLOADING'
  | 'PROCESSING'
  | 'SAVING'
  | 'ACTIVATING'
  | 'SUCCESS'
  | 'ERROR';

const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'];
const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const getIstTodayString = () => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

const toIstDateAndTime = (isoStr?: string): { date: string; time: string } => {
  if (!isoStr) return { date: getIstTodayString(), time: '00:00' };
  // Matches explicit YYYY-MM-DDTHH:mm... directly or formats in Asia/Kolkata
  const direct = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(isoStr);
  if (direct && isoStr.includes('+05:30')) {
    return { date: direct[1], time: direct[2] };
  }
  try {
    const dt = new Date(isoStr);
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts: Record<string, string> = {};
    fmt.formatToParts(dt).forEach((p) => {
      if (p.type !== 'literal') parts[p.type] = p.value;
    });
    const h = parts.hour === '24' ? '00' : parts.hour;
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${h}:${parts.minute}` };
  } catch {
    return { date: getIstTodayString(), time: '00:00' };
  }
};

const buildIstIso = (dateStr: string, timeStr: string, seconds = '00') => {
  const cleanDate = dateStr || getIstTodayString();
  const cleanTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '00:00';
  return `${cleanDate}T${cleanTime}:${seconds}+05:30`;
};

const formatIstRangeDisplay = (isoStr?: string) => {
  if (!isoStr) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(isoStr));
  } catch {
    return isoStr;
  }
};

const formatCountdown = (targetIso: string, prefix: string): string => {
  const diffMs = Date.parse(targetIso) - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return '';
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${prefix} ${days}d ${hours}h`;
  if (hours > 0) return `${prefix} ${hours}h ${mins}m`;
  return `${prefix} ${Math.max(1, mins)}m`;
};

export const AdminBrandLogoSettings: React.FC = () => {
  const { logoUrl, logoData, refetchLogo } = useActiveLogo();

  // Schedule & Base Logo State
  const [schedules, setSchedules] = useState<ScheduledLogoItem[]>([]);
  const [baseLogo, setBaseLogo] = useState<any>(null);
  const [isLoadingSchedules, setIsLoadingSchedules] = useState<boolean>(true);

  // Selection & Upload Pipeline State
  const [uploadState, setUploadState] = useState<UploadState>('IDLE');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string>('');
  const [fileSpecs, setFileSpecs] = useState({
    format: '',
    dimensions: '',
    width: 0,
    height: 0,
    size: '',
  });

  // Mode Switchers
  const [publishMode, setPublishMode] = useState<'immediate' | 'schedule'>('immediate');
  const [activeTabMode, setActiveTabMode] = useState<'upload' | 'url'>('upload');
  const [directUrlInput, setDirectUrlInput] = useState<string>('');

  // Metadata / Schedule Form Fields
  const [altText, setAltText] = useState<string>('Zenemoo official site logo');
  const [logoTitle, setLogoTitle] = useState<string>('Zenemoo Official Logo');
  const [scheduleTitle, setScheduleTitle] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(() => getIstTodayString());
  const [startTime, setStartTime] = useState<string>('00:00');
  const [endDate, setEndDate] = useState<string>(() => getIstTodayString());
  const [endTime, setEndTime] = useState<string>('23:59');

  // Feedback
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [successMessage, setSuccessMessage] = useState<string>('');

  // Modals & Preview
  const [previewTarget, setPreviewTarget] = useState<{ url: string; label: string } | null>(null);
  const [previewNavbarTheme, setPreviewNavbarTheme] = useState<'dark' | 'light'>('dark');
  const [showReplaceModal, setShowReplaceModal] = useState<boolean>(false);
  const [showDeleteBaseModal, setShowDeleteBaseModal] = useState<boolean>(false);
  const [deleteScheduleTarget, setDeleteScheduleTarget] = useState<ScheduledLogoItem | null>(null);
  const [editingSchedule, setEditingSchedule] = useState<ScheduledLogoItem | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editStartDate, setEditStartDate] = useState<string>('');
  const [editStartTime, setEditStartTime] = useState<string>('00:00');
  const [editEndDate, setEditEndDate] = useState<string>('');
  const [editEndTime, setEditEndTime] = useState<string>('23:59');
  const [isMutatingScheduleId, setIsMutatingScheduleId] = useState<string | null>(null);

  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchSchedules = useCallback(async () => {
    setIsLoadingSchedules(true);
    try {
      const res = await brandingApi.getSchedules();
      if (res?.data?.success) {
        setSchedules(Array.isArray(res.data.schedules) ? res.data.schedules : []);
        setBaseLogo(res.data.baseLogo || null);
      }
    } catch {
      // ignore initial schedule error cleanly
    } finally {
      setIsLoadingSchedules(false);
    }
  }, []);

  useEffect(() => {
    fetchSchedules();
  }, [fetchSchedules]);

  useEffect(() => {
    if (logoData && !logoData.isScheduled) {
      if (logoData.altText) setAltText(logoData.altText);
      if (logoData.title) setLogoTitle(logoData.title);
    }
  }, [logoData]);

  // Live overlap detection for the Schedule Campaign form (only evaluates when user is drafting a schedule)
  const overlappingSchedule = useMemo(() => {
    if (publishMode !== 'schedule') return null;
    if (!scheduleTitle.trim() && !selectedFile && !directUrlInput.trim()) return null;
    const sMs = Date.parse(buildIstIso(startDate, startTime, '00'));
    const eMs = Date.parse(buildIstIso(endDate, endTime, '59'));
    if (Number.isNaN(sMs) || Number.isNaN(eMs) || eMs <= sMs) return null;

    return (
      schedules.find((item) => {
        if (!item.isEnabled) return false;
        const iStart = Date.parse(item.scheduleStartAt);
        const iEnd = Date.parse(item.scheduleEndAt);
        if (Number.isNaN(iStart) || Number.isNaN(iEnd)) return false;
        return sMs <= iEnd && eMs >= iStart;
      }) || null
    );
  }, [publishMode, scheduleTitle, selectedFile, directUrlInput, startDate, startTime, endDate, endTime, schedules]);

  const processFile = (file: File) => {
    setErrorMessage('');
    setSuccessMessage('');

    const mime = (file.type || '').toLowerCase();
    const ext = file.name.split('.').pop()?.toLowerCase() || '';

    if (!ALLOWED_MIME_TYPES.includes(mime) && !ALLOWED_EXTENSIONS.includes(ext)) {
      setErrorMessage('Please upload a PNG, JPG, WEBP or supported SVG image under 5 MB.');
      setUploadState('ERROR');
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setErrorMessage('Please upload a PNG, JPG, WEBP or supported SVG image under 5 MB.');
      setUploadState('ERROR');
      return;
    }

    setUploadState('VALIDATING');
    const localUrl = URL.createObjectURL(file);

    const img = new Image();
    img.onerror = () => {
      setErrorMessage('Corrupted or invalid image file. Please upload a valid PNG, JPG, WEBP or SVG file.');
      setUploadState('ERROR');
      URL.revokeObjectURL(localUrl);
    };
    img.onload = () => {
      setFileSpecs({
        format: ext.toUpperCase(),
        dimensions: `${img.width} × ${img.height}`,
        width: img.width,
        height: img.height,
        size: `${(file.size / 1024).toFixed(1)} KB`,
      });
      setSelectedFile(file);
      setFilePreviewUrl(localUrl);
      setUploadState('SELECTED');
      setAltText(`Zenemoo site logo — ${file.name.replace(/\.[^/.]+$/, '')}`);
    };
    img.src = localUrl;
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleCancelSelection = () => {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    setSelectedFile(null);
    setFilePreviewUrl('');
    setErrorMessage('');
    setUploadState('IDLE');
    setUploadProgress(0);
  };

  const syncAfterChange = async () => {
    await Promise.all([refetchLogo(), fetchSchedules()]);
    notifyLogoUpdated();
  };

  // Immediate Base Logo Upload OR Direct URL
  const executeImmediateSave = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    setShowReplaceModal(false);

    try {
      if (activeTabMode === 'upload') {
        if (!selectedFile) return;
        setUploadState('UPLOADING');
        setUploadProgress(25);

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('altText', altText.trim());
        formData.append('title', logoTitle.trim() || 'Zenemoo Official Logo');

        setUploadProgress(55);
        setUploadState('SAVING');
        const response = await brandingApi.uploadLogo(formData);
        if (!response?.data?.success) throw new Error(response?.data?.message || 'Upload failed');

        setUploadProgress(95);
        await syncAfterChange();
        setUploadProgress(100);
        setUploadState('SUCCESS');
        setSuccessMessage('✓ Base logo uploaded and activated across the site.');
        handleCancelSelection();
      } else {
        if (!directUrlInput.trim()) return;
        setUploadState('SAVING');
        setUploadProgress(45);
        const response = await brandingApi.saveLogoUrl({
          url: directUrlInput.trim(),
          altText: altText.trim(),
          title: logoTitle.trim() || 'Zenemoo Official Logo',
        });
        if (!response?.data?.success) throw new Error(response?.data?.message || 'Save failed');

        setUploadProgress(95);
        await syncAfterChange();
        setUploadProgress(100);
        setUploadState('SUCCESS');
        setSuccessMessage('✓ Direct URL base logo activated successfully.');
        setDirectUrlInput('');
      }
      setTimeout(() => setUploadState('IDLE'), 3000);
    } catch (err: any) {
      setUploadState('ERROR');
      setUploadProgress(0);
      setErrorMessage(err?.response?.data?.message || err?.message || 'Logo could not be saved. Please try again.');
    }
  };

  // Scheduled Campaign Create (Upload OR Direct URL)
  const executeScheduleCreate = async () => {
    setErrorMessage('');
    setSuccessMessage('');

    const title = scheduleTitle.trim();
    if (!title) {
      setErrorMessage('Please enter a Campaign / Festival Name (e.g., Christmas 2026).');
      return;
    }

    const startAt = buildIstIso(startDate, startTime, '00');
    const endAt = buildIstIso(endDate, endTime, '59');
    if (Date.parse(endAt) <= Date.parse(startAt)) {
      setErrorMessage('End date & time must be after start date & time.');
      return;
    }

    try {
      if (activeTabMode === 'upload') {
        if (!selectedFile) {
          setErrorMessage('Please select or drop a logo image file first.');
          return;
        }
        setUploadState('UPLOADING');
        setUploadProgress(25);

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('title', title);
        formData.append('altText', `Zenemoo ${title} logo`);
        formData.append('startAt', startAt);
        formData.append('endAt', endAt);
        formData.append('isEnabled', 'true');

        setUploadProgress(60);
        setUploadState('SAVING');
        const response = await brandingApi.createSchedule(formData);
        if (!response?.data?.success) throw new Error(response?.data?.message || 'Schedule failed');

        setUploadProgress(95);
        await syncAfterChange();
        setUploadProgress(100);
        setUploadState('SUCCESS');
        setSuccessMessage(`✓ Scheduled "${title}" (${formatIstRangeDisplay(startAt)} → ${formatIstRangeDisplay(endAt)}).`);
        handleCancelSelection();
        setScheduleTitle('');
        const todayStr = getIstTodayString();
        setStartDate(todayStr);
        setStartTime('00:00');
        setEndDate(todayStr);
        setEndTime('23:59');
      } else {
        if (!directUrlInput.trim()) {
          setErrorMessage('Please enter a valid image URL first.');
          return;
        }
        setUploadState('SAVING');
        setUploadProgress(50);
        const response = await brandingApi.createScheduleUrl({
          url: directUrlInput.trim(),
          title,
          altText: `Zenemoo ${title} logo`,
          startAt,
          endAt,
          isEnabled: true,
        });
        if (!response?.data?.success) throw new Error(response?.data?.message || 'Schedule failed');

        setUploadProgress(95);
        await syncAfterChange();
        setUploadProgress(100);
        setUploadState('SUCCESS');
        setSuccessMessage(`✓ Scheduled "${title}" via URL successfully.`);
        setDirectUrlInput('');
        setScheduleTitle('');
        const todayStr = getIstTodayString();
        setStartDate(todayStr);
        setStartTime('00:00');
        setEndDate(todayStr);
        setEndTime('23:59');
      }
      setTimeout(() => setUploadState('IDLE'), 3000);
    } catch (err: any) {
      setUploadState('ERROR');
      setUploadProgress(0);
      setErrorMessage(err?.response?.data?.message || err?.message || 'Failed to save scheduled logo.');
    }
  };

  // Delete Immediate Base Logo Only (Preserves Scheduled Campaigns)
  const executeDeleteBaseLogo = async () => {
    setErrorMessage('');
    setSuccessMessage('');
    setShowDeleteBaseModal(false);

    try {
      setUploadState('SAVING');
      const response = await brandingApi.deleteLogo();
      if (response?.data?.success) {
        if (typeof window !== 'undefined') {
          localStorage.removeItem('zenemoo_active_logo_cache');
        }
        await syncAfterChange();
        setSuccessMessage('✓ Base custom logo removed. Default Zenemoo brandmark restored (scheduled logos preserved).');
        setUploadState('SUCCESS');
        setTimeout(() => setUploadState('IDLE'), 3000);
      } else {
        throw new Error(response?.data?.message || 'Delete failed');
      }
    } catch (err: any) {
      setUploadState('ERROR');
      setErrorMessage(err?.response?.data?.message || 'Unable to remove custom base logo.');
    }
  };

  const handleToggleSchedulePause = async (item: ScheduledLogoItem) => {
    setIsMutatingScheduleId(item.id);
    setErrorMessage('');
    try {
      const res = await brandingApi.updateSchedule(item.id, { isEnabled: !item.isEnabled });
      if (res?.data?.success) {
        await syncAfterChange();
        setSuccessMessage(
          !item.isEnabled ? `✓ Resumed schedule "${item.title}".` : `Paused schedule "${item.title}".`
        );
      }
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to update schedule state.');
    } finally {
      setIsMutatingScheduleId(null);
    }
  };

  const openEditScheduleModal = (item: ScheduledLogoItem) => {
    const startParts = toIstDateAndTime(item.scheduleStartAt);
    const endParts = toIstDateAndTime(item.scheduleEndAt);
    setEditingSchedule(item);
    setEditTitle(item.title);
    setEditStartDate(startParts.date);
    setEditStartTime(startParts.time);
    setEditEndDate(endParts.date);
    setEditEndTime(endParts.time);
  };

  const handleSaveEditedSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    const startAt = buildIstIso(editStartDate, editStartTime, '00');
    const endAt = buildIstIso(editEndDate, editEndTime, '59');
    if (Date.parse(endAt) <= Date.parse(startAt)) {
      setErrorMessage('End date & time must be after start date & time.');
      return;
    }

    setIsMutatingScheduleId(editingSchedule.id);
    try {
      const res = await brandingApi.updateSchedule(editingSchedule.id, {
        title: editTitle.trim() || editingSchedule.title,
        startAt,
        endAt,
      });
      if (res?.data?.success) {
        setEditingSchedule(null);
        await syncAfterChange();
        setSuccessMessage(`✓ Updated schedule "${editTitle.trim() || editingSchedule.title}".`);
      }
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to update schedule dates.');
    } finally {
      setIsMutatingScheduleId(null);
    }
  };

  const executeDeleteSchedule = async () => {
    if (!deleteScheduleTarget) return;
    const target = deleteScheduleTarget;
    setDeleteScheduleTarget(null);
    setIsMutatingScheduleId(target.id);
    try {
      const res = await brandingApi.deleteSchedule(target.id);
      if (res?.data?.success) {
        await syncAfterChange();
        setSuccessMessage(`✓ Deleted scheduled logo "${target.title}".`);
      }
    } catch (err: any) {
      setErrorMessage(err?.response?.data?.message || 'Failed to delete schedule.');
    } finally {
      setIsMutatingScheduleId(null);
    }
  };

  const isLiveScheduled = Boolean(logoData?.isScheduled);
  const hasBaseCustomLogo = Boolean(baseLogo && (baseLogo.cloudinary_public_id || baseLogo.url));
  const hasAnyCustomActive = Boolean(logoData && (logoData.cloudinary_public_id || logoData.url) && !logoData.isDefault);
  const isBusy = ['UPLOADING', 'PROCESSING', 'SAVING', 'ACTIVATING'].includes(uploadState);

  const liveOrUpcomingCount = schedules.filter((s) => s.status === 'live' || s.status === 'upcoming').length;
  const activePreviewUrl = previewTarget?.url || filePreviewUrl || directUrlInput || logoUrl || '/assets/logo.png';

  return (
    <div className="space-y-6 font-sans max-w-6xl mx-auto">
      {/* ── HEADER TITLE BAR ── */}
      <div className="glass-panel p-5 sm:p-7 rounded-3xl border border-cyan-500/30 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5 shadow-2xl relative overflow-hidden">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-wider">
              SITE BRANDING
            </span>
            <span className="px-3 py-1 rounded-full bg-purple-500/20 border border-purple-500/40 text-purple-300 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-purple-400" /> Enterprise Media CDN
            </span>
            {liveOrUpcomingCount > 0 && (
              <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold uppercase flex items-center gap-1">
                <Calendar className="w-3 h-3" /> {liveOrUpcomingCount} Scheduled
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-3xl font-extrabold font-display text-white tracking-tight">
            Site Settings &amp; Brand Logo Manager
          </h2>
          <p className="text-xs text-slate-400 font-mono max-w-2xl leading-relaxed">
            Manage your live brandmark and queue scheduled festival or event logos (e.g., Christmas, New Year) with automatic IST switch-over and fallback.
          </p>
        </div>

        <div className="w-full lg:w-auto shrink-0">
          <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 lg:text-right font-mono text-xs">
            <span className="text-slate-500 text-[10px] block uppercase font-bold">ACTIVE BRAND STATUS</span>
            {isLiveScheduled ? (
              <span className="text-emerald-400 font-bold flex items-center lg:justify-end gap-1.5 mt-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>SCHEDULED LIVE: {logoData?.campaignName || logoData?.title}</span>
              </span>
            ) : hasAnyCustomActive ? (
              <span className="text-cyan-300 font-bold flex items-center lg:justify-end gap-1.5 mt-1">
                <CheckCircle className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> ACTIVE BASE LOGO
              </span>
            ) : (
              <span className="text-amber-400 font-bold flex items-center lg:justify-end gap-1.5 mt-1">
                <Info className="w-3.5 h-3.5 text-amber-400 shrink-0" /> DEFAULT BRANDMARK
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── ALERTS ── */}
      {successMessage && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-mono flex items-center justify-between shadow-xl">
          <div className="flex items-center gap-3">
            <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage('')} className="p-1 text-emerald-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-300 text-xs font-mono flex items-center justify-between shadow-xl">
          <div className="flex items-center gap-3">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button onClick={() => setErrorMessage('')} className="p-1 text-red-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ── PROGRESS BAR ── */}
      {isBusy && (
        <div className="glass-panel p-5 rounded-2xl border border-cyan-500/40 space-y-3 font-mono text-xs shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="text-cyan-300 font-bold uppercase tracking-wider flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
              {uploadState === 'UPLOADING' && 'Uploading Logo to Cloudinary...'}
              {uploadState === 'SAVING' && 'Saving Branding Schedule...'}
              {uploadState === 'PROCESSING' && 'Processing Media Asset...'}
              {uploadState === 'ACTIVATING' && 'Updating Site Branding...'}
            </span>
            <span className="text-white font-bold">{uploadProgress}%</span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-900 overflow-hidden border border-white/10 p-0.5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-500 transition-all duration-300"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* ── MAIN GRID: CURRENT LIVE LOGO & UPLOAD/SCHEDULE BUILDER ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN: CURRENT LIVE LOGO */}
        <div className="lg:col-span-6">
          <div className="glass-panel p-5 sm:p-7 rounded-3xl border border-white/10 space-y-5 h-full flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                <h3 className="text-sm sm:text-base font-bold font-display text-white flex items-center gap-2">
                  <ImageIcon className="w-5 h-5 text-cyan-400" /> CURRENT LIVE LOGO
                </h3>
                <span className="text-[11px] font-mono text-slate-400">
                  {isLiveScheduled ? 'Temporary Festival Active' : 'Zenemoo Site Identity'}
                </span>
              </div>

              {isLiveScheduled && logoData?.scheduleEndAt && (
                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-200 flex items-center justify-between gap-2">
                  <span>
                    Active until <strong>{formatIstRangeDisplay(logoData.scheduleEndAt)}</strong>
                  </span>
                  <span className="text-emerald-300 font-bold shrink-0">
                    Fallback: {hasBaseCustomLogo ? 'Base Custom Logo' : 'Default'}
                  </span>
                </div>
              )}

              <div className="relative w-full h-44 rounded-2xl bg-[#08090d] border border-white/10 flex items-center justify-center p-5 overflow-hidden">
                <div className="absolute inset-0 bg-gradient-to-tr from-cyan-500/5 via-transparent to-purple-500/5 opacity-50" />
                <div className="relative w-28 h-28 rounded-2xl bg-white/10 p-3 border border-white/10 flex items-center justify-center shadow-2xl">
                  <SeoImage
                    src={logoUrl}
                    alt={logoData?.altText || 'Zenemoo Official Site Logo'}
                    className="w-full h-full object-contain"
                    fallbackSrc="/assets/logo.png"
                  />
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-black/40 border border-white/10 space-y-2 font-mono text-xs">
                <div className="flex items-center justify-between gap-2 text-white font-bold">
                  <span className="truncate">{logoData?.campaignName || logoData?.title || 'Zenemoo Official Site Logo'}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] border shrink-0 ${
                      isLiveScheduled
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
                    }`}
                  >
                    {isLiveScheduled ? 'Scheduled Live' : hasAnyCustomActive ? 'Base Custom Logo' : 'Default Brandmark'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400 pt-1">
                  <div>Format: <span className="text-white font-bold uppercase">{logoData?.format || 'PNG'}</span></div>
                  <div>Dimensions: <span className="text-purple-300 font-bold">{logoData?.width ? `${logoData.width} × ${logoData.height}` : 'Auto'}</span></div>
                  <div>File Size: <span className="text-slate-300">{logoData?.fileSize || 'N/A'}</span></div>
                  <div>Status: <span className="text-emerald-400 font-bold">{hasAnyCustomActive ? 'ACTIVE ✓' : 'DEFAULT'}</span></div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPreviewTarget({ url: logoUrl || '/assets/logo.png', label: logoData?.title || 'Current Live Logo' })}
                className="flex-1 min-w-[130px] py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-mono font-bold flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <Eye className="w-4 h-4 text-cyan-400" /> Preview Navbar
              </button>

              <button
                type="button"
                onClick={() => {
                  setPublishMode('immediate');
                  setActiveTabMode('upload');
                  fileInputRef.current?.click();
                }}
                disabled={isBusy}
                className="flex-1 min-w-[130px] py-2.5 px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-xs font-mono font-bold flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <Upload className="w-4 h-4 text-cyan-400" /> Replace Base Logo
              </button>

              {hasBaseCustomLogo && (
                <button
                  type="button"
                  onClick={() => setShowDeleteBaseModal(true)}
                  disabled={isBusy}
                  className="px-3.5 py-2.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-all"
                  title="Remove Custom Base Logo"
                >
                  <Trash2 className="w-4 h-4 text-red-400" /> Remove Base
                </button>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: UPLOAD / URL + IMMEDIATE VS SCHEDULE SWITCHER */}
        <div className="lg:col-span-6">
          <div className="glass-panel p-5 sm:p-7 rounded-3xl border border-white/10 space-y-5 h-full">
            {/* Publish Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-black/50 border border-white/10 font-mono text-xs">
              <button
                type="button"
                onClick={() => setPublishMode('immediate')}
                className={`py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  publishMode === 'immediate'
                    ? 'bg-cyan-500 text-black shadow-lg shadow-cyan-500/20'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Activate Now</span>
              </button>
              <button
                type="button"
                onClick={() => setPublishMode('schedule')}
                className={`py-2.5 px-3 rounded-xl font-bold flex items-center justify-center gap-2 transition-all cursor-pointer ${
                  publishMode === 'schedule'
                    ? 'bg-gradient-to-r from-purple-500 to-cyan-500 text-black shadow-lg shadow-purple-500/20'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Schedule Dates</span>
              </button>
            </div>

            {/* Schedule Date Fields (When Schedule Mode Selected) */}
            {publishMode === 'schedule' && (
              <div className="p-4 rounded-2xl bg-purple-500/[0.06] border border-purple-500/25 space-y-3 font-mono text-xs">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-purple-200 block">
                    Campaign / Festival Name *
                  </label>
                  <input
                    type="text"
                    value={scheduleTitle}
                    onChange={(e) => setScheduleTitle(e.target.value)}
                    placeholder="e.g., Christmas 2026 or New Year 2027"
                    className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-xs focus:outline-none focus:border-cyan-400"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-400 uppercase block">
                      Start Date &amp; Time (IST)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="flex-1 px-2.5 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-xs [color-scheme:dark] focus:outline-none focus:border-cyan-400"
                      />
                      <input
                        type="time"
                        value={startTime}
                        onChange={(e) => setStartTime(e.target.value)}
                        className="w-24 px-2 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-xs [color-scheme:dark] focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-bold text-slate-400 uppercase block">
                      End Date &amp; Time (IST)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="flex-1 px-2.5 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-xs [color-scheme:dark] focus:outline-none focus:border-cyan-400"
                      />
                      <input
                        type="time"
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="w-24 px-2 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-xs [color-scheme:dark] focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                  </div>
                </div>

                {overlappingSchedule && (
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      Date range overlaps with <strong>"{overlappingSchedule.title}"</strong>. If both are active, the newest schedule takes priority.
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* File vs Direct URL Tabs */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveTabMode('upload')}
                  className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer ${
                    activeTabMode === 'upload'
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  📁 File Upload
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTabMode('url')}
                  className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold transition-all cursor-pointer ${
                    activeTabMode === 'url'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  🔗 Direct Image URL
                </button>
              </div>
              <span className="text-[11px] font-mono text-cyan-400">
                {publishMode === 'schedule' ? 'Scheduled Asset' : 'Immediate Asset'}
              </span>
            </div>

            {activeTabMode === 'upload' ? (
              !selectedFile ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`p-8 rounded-3xl border-2 border-dashed transition-all flex flex-col items-center justify-center text-center space-y-3 cursor-pointer ${
                    isDragOver
                      ? 'border-cyan-400 bg-cyan-500/10 scale-[1.01]'
                      : 'border-white/15 bg-white/[0.01] hover:border-purple-400/50 hover:bg-white/[0.03]'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-purple-500/20 border border-white/10 flex items-center justify-center text-cyan-400 shadow-xl">
                    <Upload className="w-7 h-7" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-white font-display">
                      {publishMode === 'schedule' ? 'Drop Festival / Event Logo Here' : 'Drag & Drop Logo Here'}
                    </h4>
                    <p className="text-xs font-mono text-slate-400">or click to browse from computer</p>
                  </div>
                  <div className="px-3.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[11px] font-mono text-cyan-300 font-bold">
                    PNG / JPG / WEBP / SVG &bull; Max 5 MB
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 space-y-3 font-mono text-xs">
                  <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2">
                    <span className="font-bold text-cyan-300 flex items-center gap-2">
                      <FileCheck className="w-4 h-4 text-cyan-400" /> FILE READY
                    </span>
                    <button type="button" onClick={handleCancelSelection} className="p-1 text-slate-400 hover:text-white cursor-pointer">
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <img src={filePreviewUrl} alt="Preview" className="w-14 h-14 object-contain rounded-xl bg-slate-900 border border-white/10 p-1" />
                    <div className="space-y-0.5 text-[11px] min-w-0">
                      <div className="text-white font-bold truncate">{selectedFile.name}</div>
                      <div className="text-slate-300">{fileSpecs.dimensions} px ({fileSpecs.size})</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTarget({
                          url: filePreviewUrl,
                          label: publishMode === 'schedule' ? scheduleTitle || selectedFile.name : selectedFile.name,
                        })
                      }
                      className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-cyan-300" /> Preview Navbar
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        if (publishMode === 'schedule') {
                          executeScheduleCreate();
                        } else if (hasBaseCustomLogo) {
                          setShowReplaceModal(true);
                        } else {
                          executeImmediateSave();
                        }
                      }}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold text-xs shadow-lg shadow-cyan-500/20 cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {publishMode === 'schedule' ? (
                        <>
                          <Calendar className="w-4 h-4" /> Save Scheduled Logo
                        </>
                      ) : (
                        <>
                          <CheckCircle className="w-4 h-4" /> Save &amp; Activate Now
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-4 font-mono text-xs">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <LinkIcon className="w-4 h-4 text-cyan-400" /> Paste Direct Cloudinary or Image URL:
                  </label>
                  <input
                    type="url"
                    placeholder="https://res.cloudinary.com/.../logo.png"
                    value={directUrlInput}
                    onChange={(e) => setDirectUrlInput(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-black/60 border border-white/15 text-white placeholder-slate-500 font-mono text-xs focus:outline-none focus:border-cyan-400"
                  />
                </div>

                {directUrlInput.trim().length > 0 && (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={directUrlInput.trim()}
                        alt="URL Preview"
                        onError={(e) => ((e.target as HTMLElement).style.display = 'none')}
                        className="w-12 h-12 object-contain rounded-lg bg-slate-900 border border-white/10 p-1"
                      />
                      <div className="text-[11px] text-slate-300 font-bold truncate">URL Preview Ready</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewTarget({
                          url: directUrlInput.trim(),
                          label: publishMode === 'schedule' ? scheduleTitle || 'Scheduled Logo' : 'URL Logo',
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-cyan-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" /> Preview
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isBusy || !directUrlInput.trim()}
                  onClick={() => {
                    if (publishMode === 'schedule') {
                      executeScheduleCreate();
                    } else if (hasBaseCustomLogo) {
                      setShowReplaceModal(true);
                    } else {
                      executeImmediateSave();
                    }
                  }}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-purple-500 hover:from-cyan-400 hover:to-purple-400 text-black font-extrabold text-xs shadow-lg shadow-cyan-500/20 cursor-pointer flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  {publishMode === 'schedule' ? (
                    <>
                      <Calendar className="w-4 h-4 text-black" /> Schedule Direct URL Logo
                    </>
                  ) : (
                    <>
                      <CheckCircle className="w-4 h-4 text-black" /> Save &amp; Activate URL Logo
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── SCHEDULED CAMPAIGNS TIMELINE / QUEUE ── */}
      <div className="glass-panel p-5 sm:p-7 rounded-3xl border border-white/10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3.5">
          <div>
            <h3 className="text-sm sm:text-base font-bold font-display text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-purple-400" /> Scheduled Festival &amp; Campaign Logos ({schedules.length})
            </h3>
            <p className="text-[11px] font-mono text-slate-400 mt-0.5">
              Queued logos activate automatically at their IST start time and revert cleanly after the end date — no extra database table required.
            </p>
          </div>
          <button
            type="button"
            disabled={isLoadingSchedules}
            onClick={fetchSchedules}
            className="self-start sm:self-auto px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono text-slate-300 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSchedules ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {isLoadingSchedules ? (
          <div className="py-8 text-center text-xs font-mono text-slate-400">
            Loading scheduled logo campaigns...
          </div>
        ) : schedules.length === 0 ? (
          <div className="py-8 px-4 rounded-2xl bg-black/30 border border-white/5 text-center space-y-1.5">
            <p className="text-xs font-bold text-slate-300">No scheduled logo campaigns yet</p>
            <p className="text-[11px] font-mono text-slate-500">
              Switch to &ldquo;Schedule Dates&rdquo; above to queue Christmas (Dec 25–30), New Year, or event logos in advance.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {schedules.map((item) => {
              const countdown =
                item.status === 'upcoming'
                  ? formatCountdown(item.scheduleStartAt, 'Starts in')
                  : item.status === 'live'
                    ? formatCountdown(item.scheduleEndAt, 'Ends in')
                    : '';

              const isItemBusy = isMutatingScheduleId === item.id;

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-2xl border transition-all space-y-3 ${
                    item.status === 'live'
                      ? 'bg-emerald-500/[0.06] border-emerald-500/40'
                      : item.status === 'upcoming'
                        ? 'bg-cyan-500/[0.04] border-cyan-500/25'
                        : 'bg-black/40 border-white/10'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-16 h-16 rounded-xl bg-white/10 border border-white/15 p-1.5 flex items-center justify-center shrink-0">
                      <SeoImage
                        src={item.secure_url || item.url}
                        alt={item.altText || item.title}
                        className="w-full h-full object-contain"
                        fallbackSrc="/assets/logo.png"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-white truncate">{item.title}</h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase shrink-0 ${
                            item.status === 'live'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : item.status === 'upcoming'
                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/35'
                                : item.status === 'paused'
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                                  : 'bg-slate-700/60 text-slate-400 border border-white/10'
                          }`}
                        >
                          {item.status === 'live' ? 'LIVE NOW' : item.status}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-slate-300 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3 h-3 text-cyan-400 shrink-0" />
                          <span className="truncate">{formatIstRangeDisplay(item.scheduleStartAt)}</span>
                        </div>
                        <div className="pl-4 text-slate-400 truncate">
                          to {formatIstRangeDisplay(item.scheduleEndAt)}
                        </div>
                      </div>

                      {countdown && (
                        <div className="text-[10px] font-mono text-cyan-300 font-bold">
                          {countdown}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10 text-[11px] font-mono">
                    <button
                      type="button"
                      onClick={() => setPreviewTarget({ url: item.secure_url || item.url, label: item.title })}
                      className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-cyan-400" /> Preview
                    </button>

                    <button
                      type="button"
                      disabled={isItemBusy}
                      onClick={() => openEditScheduleModal(item)}
                      className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-purple-300" /> Edit Dates
                    </button>

                    <button
                      type="button"
                      disabled={isItemBusy}
                      onClick={() => handleToggleSchedulePause(item)}
                      className={`px-2.5 py-1.5 rounded-lg font-bold flex items-center gap-1 cursor-pointer ${
                        item.isEnabled
                          ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                      }`}
                    >
                      {item.isEnabled ? (
                        <>
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5" /> Resume
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isItemBusy}
                      onClick={() => setDeleteScheduleTarget(item)}
                      className="ml-auto px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── PREVIEW NAVBAR SIMULATION MODAL ── */}
      {previewTarget && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 font-sans">
          <div className="w-full max-w-2xl bg-[#090a10] border border-cyan-500/40 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl relative max-h-[90vh] overflow-y-auto font-mono text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <Eye className="w-6 h-6 text-cyan-400" />
                <div>
                  <h3 className="text-base sm:text-lg font-bold font-display text-white">
                    NAVBAR PREVIEW &bull; {previewTarget.label}
                  </h3>
                  <p className="text-[10px] text-slate-400">Verify appearance on Dark &amp; Light headers</p>
                </div>
              </div>
              <button onClick={() => setPreviewTarget(null)} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-400 font-bold flex items-center gap-2">
                <Monitor className="w-4 h-4 text-cyan-400" /> Navbar Theme Simulation
              </label>
              <div className="inline-flex rounded-xl p-1 bg-white/5 border border-white/10 gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewNavbarTheme('dark')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    previewNavbarTheme === 'dark' ? 'bg-cyan-500 text-black' : 'text-slate-400'
                  }`}
                >
                  Dark Navbar
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewNavbarTheme('light')}
                  className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    previewNavbarTheme === 'light' ? 'bg-cyan-500 text-black' : 'text-slate-400'
                  }`}
                >
                  Light Navbar
                </button>
              </div>
            </div>

            <div
              className={`p-4 rounded-2xl border flex items-center justify-between shadow-2xl transition-colors ${
                previewNavbarTheme === 'dark'
                  ? 'bg-[#050505] border-white/10 text-white'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="relative h-10 w-10 rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[2px] shadow-lg shrink-0">
                  <SeoImage src={activePreviewUrl} alt="Preview" className="w-full h-full object-contain rounded-full bg-white p-0.5" />
                </div>
                <span className="text-lg font-extrabold font-display tracking-wider">ZENEMOO</span>
              </div>
              <div className={`hidden sm:flex items-center gap-4 text-xs font-mono ${previewNavbarTheme === 'dark' ? 'text-slate-400' : 'text-slate-600'}`}>
                <span>Home</span>
                <span>Services</span>
                <span>Opportunities</span>
                <span className="px-3 py-1 rounded-full bg-cyan-500 text-black font-bold text-[10px]">Talent Hub</span>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPreviewTarget(null)}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── EDIT SCHEDULE MODAL ── */}
      {editingSchedule && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 font-mono text-xs">
          <form
            onSubmit={handleSaveEditedSchedule}
            className="w-full max-w-md bg-[#0c0d12] border border-cyan-500/40 rounded-3xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-base font-bold font-display text-white flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-cyan-400" /> Edit Logo Schedule
              </h3>
              <button type="button" onClick={() => setEditingSchedule(null)} className="text-slate-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Campaign Title</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Start Date &amp; Time (IST)</label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={editStartDate}
                    onChange={(e) => setEditStartDate(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white [color-scheme:dark]"
                  />
                  <input
                    type="time"
                    value={editStartTime}
                    onChange={(e) => setEditStartTime(e.target.value)}
                    className="w-28 px-2.5 py-2 rounded-xl bg-black/70 border border-white/15 text-white [color-scheme:dark]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">End Date &amp; Time (IST)</label>
                <div className="flex gap-2">
                  <input
                    type="date"
                    value={editEndDate}
                    onChange={(e) => setEditEndDate(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white [color-scheme:dark]"
                  />
                  <input
                    type="time"
                    value={editEndTime}
                    onChange={(e) => setEditEndTime(e.target.value)}
                    className="w-28 px-2.5 py-2 rounded-xl bg-black/70 border border-white/15 text-white [color-scheme:dark]"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingSchedule(null)}
                className="px-4 py-2 rounded-xl bg-white/5 text-slate-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isMutatingScheduleId === editingSchedule.id}
                className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ── REPLACE BASE LOGO MODAL ── */}
      {showReplaceModal && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 font-mono text-xs">
          <div className="w-full max-w-md bg-[#0c0d12] border border-cyan-500/40 rounded-3xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3 text-cyan-400">
              <RefreshCw className="w-6 h-6" />
              <h3 className="text-base font-bold font-display text-white">Replace Base Logo?</h3>
            </div>
            <p className="text-slate-300 leading-relaxed bg-white/[0.03] p-4 rounded-xl border border-white/10">
              This updates your base custom logo immediately. Your scheduled festival logos will stay safe and override automatically during their scheduled dates.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button type="button" onClick={() => setShowReplaceModal(false)} disabled={isBusy} className="px-4 py-2.5 rounded-xl bg-white/5 text-slate-300 font-bold cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={executeImmediateSave}
                disabled={isBusy}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold shadow-lg shadow-cyan-500/20 cursor-pointer flex items-center gap-2"
              >
                <CheckCircle className="w-4 h-4" /> Replace Base Logo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DELETE BASE LOGO MODAL ── */}
      {showDeleteBaseModal && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 font-mono text-xs">
          <div className="w-full max-w-md bg-[#0c0d12] border border-red-500/40 rounded-3xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <Trash2 className="w-6 h-6" />
              <h3 className="text-base font-bold font-display text-white">Remove Base Logo?</h3>
            </div>
            <p className="text-slate-300 leading-relaxed bg-white/[0.03] p-4 rounded-xl border border-white/10">
              This restores the built-in Zenemoo brandmark as your fallback logo. Queued scheduled campaigns are preserved.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button type="button" onClick={() => setShowDeleteBaseModal(false)} disabled={isBusy} className="px-4 py-2.5 rounded-xl bg-white/5 text-slate-300 font-bold cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={executeDeleteBaseLogo}
                disabled={isBusy}
                className="px-5 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold shadow-lg shadow-red-500/20 cursor-pointer flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> Remove Base Logo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── DELETE SCHEDULE CONFIRM MODAL ── */}
      {deleteScheduleTarget && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center bg-black/80 backdrop-blur-md p-4 font-mono text-xs">
          <div className="w-full max-w-md bg-[#0c0d12] border border-red-500/40 rounded-3xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-center gap-3 text-red-400">
              <Trash2 className="w-6 h-6" />
              <h3 className="text-base font-bold font-display text-white">Delete Scheduled Logo?</h3>
            </div>
            <p className="text-slate-300 leading-relaxed bg-white/[0.03] p-4 rounded-xl border border-white/10">
              Delete <strong>&ldquo;{deleteScheduleTarget.title}&rdquo;</strong> and remove its hosted image from Cloudinary?
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button type="button" onClick={() => setDeleteScheduleTarget(null)} className="px-4 py-2.5 rounded-xl bg-white/5 text-slate-300 font-bold cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={executeDeleteSchedule}
                className="px-5 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 text-white font-bold shadow-lg shadow-red-500/20 cursor-pointer flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> Delete Schedule
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

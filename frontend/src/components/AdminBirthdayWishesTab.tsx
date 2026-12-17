import React, { useState, useEffect, useCallback } from 'react';
import {
  Cake,
  Mail,
  Send,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Save,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Power,
  Eye,
  UserCheck,
} from 'lucide-react';
import {
  birthdayWishesApi,
  BirthdaySettings,
  BirthdayCandidate,
  BirthdayEmailLog,
} from '../services/api';
import { ZENEMOO_SOCIAL_LINKS } from './SocialData';

const BIRTHDAY_BANNER_URL =
  'https://res.cloudinary.com/rwoe0mm9/image/upload/c_crop,g_north,w_1344,h_490/w_600,q_auto:good/v1797505015/zenemoo/email-assets/birthday_banner_v1.jpg';
const BIRTHDAY_CUPCAKE_URL =
  'https://res.cloudinary.com/rwoe0mm9/image/upload/c_crop,g_center,w_820,h_780/w_320,q_auto:good/v1797505011/zenemoo/email-assets/birthday_cupcake_v1.jpg';

const DEFAULT_SETTINGS: BirthdaySettings = {
  id: 'default',
  is_enabled: true,
  sender_name: 'Zenemoo Greetings',
  sender_email: 'greetings@zenemoo.in',
  send_window_start_ist: '00:30',
  send_window_end_ist: '01:30',
  feb29_fallback: '02-28',
  subject_template: 'Happy Birthday, {first_name}! Today is your special day 🎂 — Zenemoo',
  message_template:
    'Wishing you a joyful birthday filled with happiness, good health, and wonderful memories! Thank you for being a valued part of the Zenemoo community — we wish you an amazing year ahead.',
  last_processed_ist_date: null,
};

interface AdminBirthdayWishesTabProps {
  showToast: (msg: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const SOCIAL_BADGE_MAP: Record<string, { label: string; bg: string }> = {
  linkedin: { label: 'in', bg: '#0A66C2' },
  x: { label: 'X', bg: '#111827' },
  instagram: { label: 'IG', bg: '#E4405F' },
  youtube: { label: 'YT', bg: '#FF0000' },
  whatsapp: { label: 'WA', bg: '#25D366' },
};

export const AdminBirthdayWishesTab: React.FC<AdminBirthdayWishesTabProps> = ({ showToast }) => {
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [todayIstDate, setTodayIstDate] = useState('');
  const [currentIstTime, setCurrentIstTime] = useState('');
  const [settings, setSettings] = useState<BirthdaySettings>(DEFAULT_SETTINGS);
  const [todayCandidates, setTodayCandidates] = useState<BirthdayCandidate[]>([]);
  const [stats, setStats] = useState({
    todayCount: 0,
    sentTodayCount: 0,
    pendingTodayCount: 0,
    suppressedTodayCount: 0,
    sentThisYearCount: 0,
  });

  const [savingSettings, setSavingSettings] = useState(false);
  const [runningNow, setRunningNow] = useState(false);
  const [sendingCandidateId, setSendingCandidateId] = useState<string | null>(null);
  const [testEmail, setTestEmail] = useState('mr.prem2006@gmail.com');
  const [previewName, setPreviewName] = useState('Prem Prasad Pradhan');
  const [sendingTest, setSendingTest] = useState(false);

  // Paginated Sent History Log (10 rows/page for low egress)
  const [logs, setLogs] = useState<BirthdayEmailLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logPage, setLogPage] = useState(1);
  const [logTotalPages, setLogTotalPages] = useState(1);
  const [logTotal, setLogTotal] = useState(0);

  const loadLogs = useCallback(async (pageNum: number) => {
    setLogsLoading(true);
    try {
      const res = await birthdayWishesApi.getLogs(pageNum, 10);
      if (res.data?.success) {
        setLogs(res.data.data || []);
        setLogPage(res.data.page || pageNum);
        setLogTotalPages(res.data.totalPages || 1);
        setLogTotal(res.data.total || 0);
      }
    } catch {
      // ignore initial log failure
    } finally {
      setLogsLoading(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await birthdayWishesApi.getOverview();
      if (res.data?.success) {
        setMigrationPending(Boolean(res.data.migrationPending));
        setTodayIstDate(res.data.todayIstDate || '');
        setCurrentIstTime(res.data.currentIstTime || '');
        setSettings(res.data.settings || DEFAULT_SETTINGS);
        setTodayCandidates(res.data.todayCandidates || []);
        setStats(
          res.data.stats || {
            todayCount: 0,
            sentTodayCount: 0,
            pendingTodayCount: 0,
            suppressedTodayCount: 0,
            sentThisYearCount: 0,
          }
        );
      }
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to load birthday automation data.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadOverview();
    loadLogs(1);
  }, [loadOverview, loadLogs]);

  const handleToggleEnabled = async () => {
    const nextVal = !settings.is_enabled;
    setSavingSettings(true);
    try {
      const res = await birthdayWishesApi.updateSettings({ is_enabled: nextVal });
      if (res.data?.success) {
        setSettings(res.data.settings);
        showToast(
          nextVal ? 'Automated Birthday Wishes enabled (12:30–1:30 AM IST).' : 'Automated Birthday Wishes paused.',
          nextVal ? 'success' : 'info'
        );
      }
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to update toggle.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await birthdayWishesApi.updateSettings({
        is_enabled: settings.is_enabled,
        sender_name: settings.sender_name,
        sender_email: settings.sender_email,
        send_window_start_ist: settings.send_window_start_ist,
        send_window_end_ist: settings.send_window_end_ist,
        feb29_fallback: settings.feb29_fallback,
        subject_template: settings.subject_template,
        message_template: settings.message_template,
      });
      if (res.data?.success) {
        setSettings(res.data.settings);
        showToast('Birthday email template & schedule saved!', 'success');
      }
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to save birthday settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRunTodayNow = async () => {
    setRunningNow(true);
    try {
      const res = await birthdayWishesApi.runNow();
      showToast(res.data?.message || 'Processed today’s birthdays.', 'success');
      await Promise.all([loadOverview(), loadLogs(1)]);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to run birthday batch.', 'error');
    } finally {
      setRunningNow(false);
    }
  };

  const handleSendIndividual = async (candidateId: string) => {
    setSendingCandidateId(candidateId);
    try {
      const res = await birthdayWishesApi.sendIndividual(candidateId);
      showToast(res.data?.message || 'Birthday wish sent!', 'success');
      await Promise.all([loadOverview(), loadLogs(1)]);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to send birthday wish.', 'error');
    } finally {
      setSendingCandidateId(null);
    }
  };

  const handleSendTest = async () => {
    if (!testEmail.trim() || !testEmail.includes('@')) {
      showToast('Enter a valid test email address.', 'warning');
      return;
    }
    setSendingTest(true);
    try {
      const res = await birthdayWishesApi.sendTest({
        testEmail: testEmail.trim(),
        sampleName: previewName.trim() || 'Prem Prasad Pradhan',
        subject_template: settings.subject_template,
        message_template: settings.message_template,
        sender_name: settings.sender_name,
        sender_email: settings.sender_email,
      });
      showToast(res.data?.message || 'Test birthday greeting sent!', 'success');
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'Failed to send test greeting.', 'error');
    } finally {
      setSendingTest(false);
    }
  };

  const resolvePreviewText = (tpl: string) => {
    const cleanFull = previewName.trim() || 'Prem Prasad Pradhan';
    const first = cleanFull.split(/\s+/)[0] || 'Friend';
    return (tpl || '')
      .replace(/\{first_name\}/gi, first)
      .replace(/\{full_name\}/gi, cleanFull)
      .replace(/\{name\}/gi, cleanFull);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300 w-full max-w-full min-w-0">
      {/* Migration Pending Notice */}
      {migrationPending && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-start gap-3 text-xs">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-amber-300">Supabase SQL Migration Needed</p>
            <p className="text-amber-200/80 mt-0.5 font-mono">
              Run <code>backend/src/database/20261217_birthday_automation.sql</code> in Supabase SQL Editor to enable birthday settings storage, RPC matching, and delivery logs.
            </p>
          </div>
        </div>
      )}

      {/* Top Control Header */}
      <div className="modern-dashboard-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/30 flex items-center justify-center text-cyan-300 shrink-0">
            <Cake className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-extrabold text-white font-display">
                Automated Birthday Wishes
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 text-[10px] font-mono font-bold">
                {settings.send_window_start_ist}–{settings.send_window_end_ist} IST
              </span>
              {todayIstDate && (
                <span className="text-[11px] font-mono text-slate-400">
                  IST: {todayIstDate} {currentIstTime}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Sends from <span className="text-cyan-300 font-mono">{settings.sender_email}</span> to all non-archived members (excluding Do-Not-Contact), with 0 DB reads outside the schedule window.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={savingSettings}
            onClick={handleToggleEnabled}
            className={`px-3.5 py-2 rounded-xl border text-xs font-mono font-bold flex items-center gap-2 transition-all cursor-pointer ${
              settings.is_enabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-slate-800/80 border-white/15 text-slate-400 hover:text-white'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{settings.is_enabled ? 'Auto-Send: ON' : 'Auto-Send: OFF'}</span>
          </button>

          <button
            type="button"
            disabled={runningNow}
            onClick={handleRunTodayNow}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-500 hover:from-cyan-400 hover:to-blue-400 text-black text-xs font-mono font-extrabold flex items-center gap-1.5 shadow-lg shadow-cyan-500/20 disabled:opacity-50 cursor-pointer"
          >
            {runningNow ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Process Today Now</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => {
              loadOverview();
              loadLogs(logPage);
            }}
            className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 text-slate-300 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 3 Compact Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="modern-dashboard-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase text-slate-400">Today’s Birthdays</p>
            <p className="text-2xl font-extrabold text-white font-mono mt-1">{stats.todayCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {stats.pendingTodayCount} pending • {stats.suppressedTodayCount} DNC
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-400">
            <Cake className="w-5 h-5" />
          </div>
        </div>

        <div className="modern-dashboard-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase text-slate-400">Sent Today</p>
            <p className="text-2xl font-extrabold text-emerald-400 font-mono mt-1">{stats.sentTodayCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {settings.last_processed_ist_date === todayIstDate
                ? `Auto batch completed (${todayIstDate})`
                : `Scheduled ${settings.send_window_start_ist}–${settings.send_window_end_ist} IST`}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="modern-dashboard-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-mono uppercase text-slate-400">Sent This Year</p>
            <p className="text-2xl font-extrabold text-blue-300 font-mono mt-1">{stats.sentThisYearCount}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Duplicate-protected per year</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
            <Mail className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Section 1: Today's Birthday List */}
      <div className="modern-dashboard-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-cyan-400" />
              <span>Today’s Birthdays ({todayCandidates.length})</span>
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Low-egress RPC match for {todayIstDate || 'today'} (includes all non-archived members).
            </p>
          </div>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center text-slate-400 text-xs font-mono gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Checking today’s birthdays...</span>
          </div>
        ) : todayCandidates.length === 0 ? (
          <div className="py-8 text-center rounded-2xl bg-black/30 border border-white/5 text-slate-400 text-xs">
            No registered members have a birthday matching today ({todayIstDate || 'IST'}).
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-2.5 px-3">Member</th>
                    <th className="py-2.5 px-3">Email</th>
                    <th className="py-2.5 px-3">Birth Date</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {todayCandidates.map((c) => (
                    <tr key={c.id} className="hover:bg-white/[0.02]">
                      <td className="py-3 px-3">
                        <div className="font-bold text-white">{c.full_name}</div>
                        <div className="text-[10px] font-mono text-slate-500 capitalize">
                          Role status: {c.member_status || 'pending'}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-cyan-300">{c.email}</td>
                      <td className="py-3 px-3 font-mono text-slate-300">
                        {c.date_of_birth}
                        {c.turning_age !== null && (
                          <span className="ml-1.5 text-slate-500">({c.turning_age} yrs)</span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        {c.effective_status === 'sent' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold">
                            <CheckCircle2 className="w-3 h-3" /> Sent
                          </span>
                        ) : c.effective_status === 'skipped_dnc' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] font-mono font-bold">
                            <ShieldAlert className="w-3 h-3" /> DNC Suppressed
                          </span>
                        ) : c.effective_status === 'failed' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono font-bold">
                            <AlertTriangle className="w-3 h-3" /> Failed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[10px] font-mono font-bold">
                            <Clock className="w-3 h-3" /> Pending
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        {c.effective_status === 'sent' ? (
                          <span className="text-[11px] font-mono text-slate-500">Delivered</span>
                        ) : c.is_suppressed ? (
                          <span className="text-[11px] font-mono text-rose-400/80">Blocked</span>
                        ) : (
                          <button
                            type="button"
                            disabled={sendingCandidateId === c.id}
                            onClick={() => handleSendIndividual(c.id)}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 font-mono text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {sendingCandidateId === c.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Send className="w-3 h-3" />
                            )}
                            <span>{c.effective_status === 'failed' ? 'Retry' : 'Send Wish'}</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {todayCandidates.map((c) => (
                <div
                  key={c.id}
                  className="p-3.5 rounded-2xl bg-black/40 border border-white/10 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{c.full_name}</p>
                      <p className="text-[11px] font-mono text-cyan-300 truncate">{c.email}</p>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10 text-slate-200 shrink-0">
                      {c.effective_status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-mono text-slate-400">
                      DOB: {c.date_of_birth} {c.turning_age !== null ? `(${c.turning_age} yrs)` : ''}
                    </span>
                    {c.effective_status !== 'sent' && !c.is_suppressed && (
                      <button
                        type="button"
                        disabled={sendingCandidateId === c.id}
                        onClick={() => handleSendIndividual(c.id)}
                        className="px-3 py-1 rounded-lg bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 text-[11px] font-mono font-bold cursor-pointer"
                      >
                        {sendingCandidateId === c.id ? 'Sending...' : 'Send Wish'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Section 2: Personal Message Editor + Greeting Card Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Editor Form */}
        <form
          onSubmit={handleSaveSettings}
          className="xl:col-span-6 modern-dashboard-card p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span>Template &amp; 12:30 AM Schedule Settings</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="text-slate-400 font-mono text-[11px] block">Sender Display Name</label>
              <input
                type="text"
                value={settings.sender_name}
                onChange={(e) => setSettings({ ...settings, sender_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="space-y-1">
              <label className="text-slate-400 font-mono text-[11px] block">Sender Email Address</label>
              <input
                type="email"
                value={settings.sender_email}
                onChange={(e) => setSettings({ ...settings, sender_email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-cyan-300 font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="space-y-1">
              <label className="text-slate-400 font-mono text-[11px] block">IST Window Start (HH:MM)</label>
              <input
                type="text"
                value={settings.send_window_start_ist}
                onChange={(e) => setSettings({ ...settings, send_window_start_ist: e.target.value })}
                placeholder="00:30"
                className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="space-y-1">
              <label className="text-slate-400 font-mono text-[11px] block">IST Window End (HH:MM)</label>
              <input
                type="text"
                value={settings.send_window_end_ist}
                onChange={(e) => setSettings({ ...settings, send_window_end_ist: e.target.value })}
                placeholder="01:30"
                className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label className="text-slate-400 font-mono text-[11px] block">Feb 29 Birthdays (Non-Leap Years)</label>
              <select
                value={settings.feb29_fallback}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    feb29_fallback: e.target.value === '03-01' ? '03-01' : '02-28',
                  })
                }
                className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white focus:outline-none focus:border-cyan-400"
              >
                <option value="02-28">Send on February 28</option>
                <option value="03-01">Send on March 1</option>
              </select>
            </div>

            <div className="space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between">
                <label className="text-slate-400 font-mono text-[11px]">Subject Line</label>
                <span className="text-[10px] font-mono text-cyan-400">
                  Vars: {'{first_name}'}, {'{full_name}'}
                </span>
              </div>
              <input
                type="text"
                value={settings.subject_template}
                onChange={(e) => setSettings({ ...settings, subject_template: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label className="text-slate-400 font-mono text-[11px] block">Personal Birthday Message</label>
              <textarea
                rows={4}
                value={settings.message_template}
                onChange={(e) => setSettings({ ...settings, message_template: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl bg-black/70 border border-white/15 text-white text-xs leading-relaxed focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-extrabold text-xs font-mono flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save Settings</span>
            </button>
          </div>

          {/* Send Test Email Box */}
          <div className="pt-3 border-t border-white/10 space-y-2">
            <label className="text-slate-400 font-mono text-[11px] block">
              Send Live Test Email (Uses current draft above)
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="mr.prem2006@gmail.com"
                className="flex-1 px-3 py-2 rounded-xl bg-black/70 border border-white/15 text-white text-xs font-mono focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={sendingTest}
                onClick={handleSendTest}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-mono font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {sendingTest ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Send Test</span>
              </button>
            </div>
          </div>
        </form>

        {/* Live Card Preview */}
        <div className="xl:col-span-6 modern-dashboard-card p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-400" />
              <span>Greeting Card Live Preview</span>
            </h3>
            <input
              type="text"
              value={previewName}
              onChange={(e) => setPreviewName(e.target.value)}
              placeholder="Preview recipient name"
              className="px-2.5 py-1 rounded-lg bg-black/60 border border-white/15 text-[11px] text-slate-200 font-mono focus:outline-none focus:border-cyan-400"
            />
          </div>

          <p className="text-[11px] font-mono text-slate-400 truncate">
            Subject: <span className="text-slate-200">{resolvePreviewText(settings.subject_template)}</span>
          </p>

          <div className="rounded-2xl bg-[#eef2f7] p-3 sm:p-4 flex justify-center">
            <div className="w-full max-w-[440px] bg-[#1b3461] rounded-xl p-3 shadow-xl">
              <div className="bg-[#fbfaf5] rounded-lg overflow-hidden text-center text-slate-800">
                <img
                  src={BIRTHDAY_BANNER_URL}
                  alt="Birthday Balloons Banner"
                  className="w-full h-auto block"
                />
                <div className="px-5 pt-2 pb-1">
                  <p className="text-[11px] text-slate-500">Today is your special day!</p>
                  <h4 className="text-2xl font-extrabold text-[#1b3461] leading-tight mt-0.5">
                    Happy Birthday
                  </h4>
                  <p className="text-sm font-bold text-[#1e3a6e] mt-0.5">
                    {previewName.trim() || 'Prem Prasad Pradhan'}
                  </p>
                </div>
                <div className="px-6 py-2 flex justify-center">
                  <img
                    src={BIRTHDAY_CUPCAKE_URL}
                    alt="Watercolor Birthday Cupcake"
                    className="w-36 h-auto object-contain"
                  />
                </div>
                <div className="px-6 pb-4 space-y-3">
                  <p className="text-xs leading-relaxed text-slate-600 whitespace-pre-line">
                    {resolvePreviewText(settings.message_template)}
                  </p>
                  <div>
                    <span className="inline-block px-4 py-1.5 rounded-full bg-[#1b3461] text-white text-[11px] font-bold">
                      Visit Zenemoo Talent Hub
                    </span>
                  </div>
                </div>
                {/* Official Footer Social Links */}
                <div className="flex items-center justify-center gap-2 pb-3">
                  {ZENEMOO_SOCIAL_LINKS.map((s) => {
                    const badge = SOCIAL_BADGE_MAP[s.id] || { label: s.name.slice(0, 2), bg: '#1b3461' };
                    return (
                      <a
                        key={s.id}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={s.name}
                        style={{ backgroundColor: badge.bg }}
                        className="w-7 h-7 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center"
                      >
                        {badge.label}
                      </a>
                    );
                  })}
                </div>
                <div className="px-5 pb-4 text-[10px] text-slate-400 space-y-1.5">
                  <p>
                    Zenemoo AI &amp; Talent Network •{' '}
                    <span className="text-[#1b3461] font-semibold">{settings.sender_email}</span>
                  </p>
                  <div className="h-px bg-slate-200 max-w-[240px] mx-auto" />
                  <p>© {new Date().getFullYear()} Zenemoo. All Rights Reserved.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Paginated Delivery History */}
      <div className="modern-dashboard-card p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h3 className="text-sm font-bold text-white">Birthday Delivery History</h3>
            <p className="text-[11px] text-slate-400">
              {logTotal} total record(s) • 10 per page
            </p>
          </div>
          {logTotalPages > 1 && (
            <div className="flex items-center gap-1.5 text-xs font-mono">
              <button
                type="button"
                disabled={logPage <= 1 || logsLoading}
                onClick={() => loadLogs(logPage - 1)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-slate-300">
                {logPage} / {logTotalPages}
              </span>
              <button
                type="button"
                disabled={logPage >= logTotalPages || logsLoading}
                onClick={() => loadLogs(logPage + 1)}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {logsLoading ? (
          <div className="py-8 flex items-center justify-center text-slate-400 text-xs font-mono gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
            <span>Loading delivery logs...</span>
          </div>
        ) : logs.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            No automated birthday wishes logged yet.
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] font-mono uppercase text-slate-400">
                    <th className="py-2 px-3">Date (IST)</th>
                    <th className="py-2 px-3">Member</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">Trigger</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-white/[0.02]">
                      <td className="py-2.5 px-3 font-mono text-slate-300">
                        {log.sent_ist_date || (log.sent_at ? new Date(log.sent_at).toLocaleDateString('en-IN') : '—')}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-white">{log.full_name || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-cyan-300">{log.email}</td>
                      <td className="py-2.5 px-3 font-mono text-slate-400 uppercase text-[10px]">
                        {log.trigger_source}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                            log.status === 'sent'
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : log.status === 'skipped_dnc'
                                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:hidden">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 rounded-xl bg-black/40 border border-white/10 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white truncate">{log.full_name || '—'}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold shrink-0 ${
                        log.status === 'sent'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : log.status === 'skipped_dnc'
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-cyan-300 truncate">{log.email}</p>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span>
                      {log.sent_ist_date || (log.sent_at ? new Date(log.sent_at).toLocaleDateString('en-IN') : '—')}
                    </span>
                    <span className="uppercase">{log.trigger_source}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

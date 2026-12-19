import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, X, Info, AlertTriangle } from 'lucide-react';
import {
  AdminToastItem,
  AdminConfirmRequest,
  subscribeAdminToasts,
  subscribeAdminConfirms,
} from '../lib/adminToastBus';

const TOAST_THEMES = {
  success: {
    card: 'bg-[#071a14]/95 border-emerald-500/40 shadow-[0_14px_34px_rgba(0,0,0,0.55),0_0_24px_rgba(16,185,129,0.12)]',
    iconWrap: 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/35',
    msgText: 'text-emerald-200/90',
    closeText: 'text-emerald-300/70 hover:text-white hover:bg-emerald-500/15',
    actionBtn: 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-200',
    bar: 'bg-gradient-to-r from-emerald-500 to-emerald-300',
    Icon: Check,
  },
  info: {
    card: 'bg-[#081621]/95 border-cyan-500/40 shadow-[0_14px_34px_rgba(0,0,0,0.55),0_0_24px_rgba(6,182,212,0.14)]',
    iconWrap: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/35',
    msgText: 'text-cyan-200/90',
    closeText: 'text-cyan-300/70 hover:text-white hover:bg-cyan-500/15',
    actionBtn: 'bg-cyan-500/18 hover:bg-cyan-500/28 border-cyan-500/45 text-cyan-200',
    bar: 'bg-gradient-to-r from-cyan-500 to-sky-300',
    Icon: Info,
  },
  warning: {
    card: 'bg-[#1c1408]/95 border-amber-500/45 shadow-[0_14px_34px_rgba(0,0,0,0.55),0_0_24px_rgba(245,158,11,0.14)]',
    iconWrap: 'bg-amber-500/20 text-amber-300 border border-amber-500/35',
    msgText: 'text-amber-200/90',
    closeText: 'text-amber-300/70 hover:text-white hover:bg-amber-500/15',
    actionBtn: 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/45 text-amber-200',
    bar: 'bg-gradient-to-r from-amber-500 to-yellow-300',
    Icon: AlertTriangle,
  },
  error: {
    card: 'bg-[#1f0a0e]/95 border-red-500/45 shadow-[0_14px_34px_rgba(0,0,0,0.55),0_0_24px_rgba(239,68,68,0.16)]',
    iconWrap: 'bg-red-500/20 text-red-400 border border-red-500/35',
    msgText: 'text-red-200/90',
    closeText: 'text-red-300/70 hover:text-white hover:bg-red-500/15',
    actionBtn: 'bg-red-500/20 hover:bg-red-500/30 border-red-500/45 text-red-200',
    bar: 'bg-gradient-to-r from-red-500 to-rose-400',
    Icon: X,
  },
};

export const AdminToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<AdminToastItem[]>([]);
  const [pausedId, setPausedId] = useState<string | null>(null);
  const [confirmQueue, setConfirmQueue] = useState<AdminConfirmRequest[]>([]);

  useEffect(() => {
    const unsubToast = subscribeAdminToasts((item) => {
      setToasts((prev) => [...prev.slice(-3), item]);
    });
    const unsubConfirm = subscribeAdminConfirms((req) => {
      setConfirmQueue((prev) => [...prev, req]);
    });
    return () => {
      unsubToast();
      unsubConfirm();
    };
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const activeConfirm = confirmQueue[0] || null;

  const resolveActiveConfirm = useCallback(
    (confirmed: boolean) => {
      if (!activeConfirm) return;
      activeConfirm.resolve(confirmed);
      setConfirmQueue((prev) => prev.slice(1));
    },
    [activeConfirm]
  );

  useEffect(() => {
    if (!activeConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') resolveActiveConfirm(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeConfirm, resolveActiveConfirm]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <>
      {/* DESIGN 1: OBSIDIAN GLASS & NEON BAR — SINGLE UNIFIED TOAST SYSTEM */}
      <div
        aria-live="polite"
        aria-label="System notifications"
        className="fixed top-4 left-3 right-3 sm:left-auto sm:top-5 sm:right-5 sm:w-[390px] z-[999999] flex flex-col gap-2.5 pointer-events-none font-sans"
      >
        <AnimatePresence mode="popLayout">
          {toasts.map((toast) => {
            const theme = TOAST_THEMES[toast.type] || TOAST_THEMES.info;
            const IconComp = theme.Icon;
            const isPaused = pausedId === toast.id;

            return (
              <motion.div
                key={toast.id}
                layout
                initial={{ opacity: 0, y: -16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, x: 40, scale: 0.94 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                onMouseEnter={() => setPausedId(toast.id)}
                onMouseLeave={() => setPausedId((cur) => (cur === toast.id ? null : cur))}
                className={`pointer-events-auto rounded-2xl border backdrop-blur-xl overflow-hidden relative ${theme.card}`}
              >
                <div className="px-3.5 py-3 flex items-start gap-2.5">
                  <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${theme.iconWrap}`}>
                    <IconComp className="w-3.5 h-3.5 stroke-[2.6]" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-white leading-snug break-words">
                      {toast.title}
                    </h4>
                    {toast.message && (
                      <p className={`text-[11px] font-mono mt-0.5 leading-relaxed break-words ${theme.msgText}`}>
                        {toast.message}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {toast.actionLabel && toast.onAction && (
                      <button
                        type="button"
                        onClick={() => {
                          toast.onAction?.();
                          removeToast(toast.id);
                        }}
                        className={`px-2 py-1 rounded-lg border font-mono text-[10px] font-bold transition-colors cursor-pointer ${theme.actionBtn}`}
                      >
                        {toast.actionLabel}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => removeToast(toast.id)}
                      aria-label="Dismiss notification"
                      className={`p-1 rounded-lg transition-colors cursor-pointer ${theme.closeText}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* 3px Animated Neon Countdown Progress Bar (pauses on hover) */}
                <div className="h-[3px] w-full bg-white/[0.04]">
                  <div
                    className={`h-full ${theme.bar} z-toast-progress-bar`}
                    style={{
                      animationDuration: `${toast.durationMs}ms`,
                      animationPlayState: isPaused ? 'paused' : 'running',
                    }}
                    onAnimationEnd={() => removeToast(toast.id)}
                  />
                </div>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* DESIGN 1: UNIFIED CONFIRMATION DIALOG (REPLACES NATIVE ALERT/CONFIRM) */}
      <AnimatePresence>
        {activeConfirm && (
          <div className="z-admin-ui">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => resolveActiveConfirm(false)}
              className="fixed inset-0 z-[999995] bg-black/80 backdrop-blur-md"
            />
            <div className="fixed inset-0 z-[999996] flex items-center justify-center p-4">
              <motion.div
                initial={{ scale: 0.94, opacity: 0, y: 8 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.94, opacity: 0, y: 8 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className={`w-full max-w-md rounded-2xl bg-[#070b15] p-5 sm:p-6 space-y-4 font-sans shadow-[0_24px_60px_rgba(0,0,0,0.75)] border ${
                  activeConfirm.intent === 'danger'
                    ? 'border-red-500/40'
                    : activeConfirm.intent === 'warning'
                    ? 'border-amber-500/40'
                    : 'border-cyan-500/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center font-extrabold text-sm shrink-0 ${
                      activeConfirm.intent === 'danger'
                        ? 'bg-red-500/15 border-red-500/35 text-red-400'
                        : activeConfirm.intent === 'warning'
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-400'
                        : 'bg-cyan-500/15 border-cyan-500/35 text-cyan-400'
                    }`}
                  >
                    !
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                      {activeConfirm.title}
                    </h3>
                    <p className="text-xs font-mono text-slate-300 mt-1.5 leading-relaxed whitespace-pre-line">
                      {activeConfirm.message}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => resolveActiveConfirm(false)}
                    className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 cursor-pointer"
                  >
                    {activeConfirm.cancelText || 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={() => resolveActiveConfirm(true)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer shadow-lg ${
                      activeConfirm.intent === 'danger'
                        ? 'bg-red-500 hover:bg-red-400 shadow-red-500/25'
                        : activeConfirm.intent === 'warning'
                        ? 'bg-amber-500 hover:bg-amber-400 text-black shadow-amber-500/25'
                        : 'bg-gradient-to-r from-cyan-500 to-purple-500 hover:from-cyan-400 hover:to-purple-400 shadow-cyan-500/25'
                    }`}
                  >
                    {activeConfirm.confirmText || 'Confirm'}
                  </button>
                </div>
              </motion.div>
            </div>
          </div>
        )}
      </AnimatePresence>
    </>,
    document.body
  );
};

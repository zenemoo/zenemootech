import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, RotateCcw, Send, ShieldCheck, AlertTriangle, X, Zap } from 'lucide-react';

export interface UndoSendExecuteResult {
  success: boolean;
  errorMessage?: string;
}

interface UndoSendCountdownModalProps {
  isOpen: boolean;
  durationSeconds?: number;
  recipientSummary: string;
  subject: string;
  attachmentCount?: number;
  actionLabel?: string;
  onExecuteSend: () => Promise<UndoSendExecuteResult>;
  onUndo: () => void;
  onComplete: () => void;
}

type ModalPhase = 'countdown' | 'sending' | 'done' | 'error';

export const UndoSendCountdownModal: React.FC<UndoSendCountdownModalProps> = ({
  isOpen,
  durationSeconds = 3,
  recipientSummary,
  subject,
  attachmentCount = 0,
  actionLabel = 'Sending Email...',
  onExecuteSend,
  onUndo,
  onComplete,
}) => {
  const durationMs = Math.max(1000, durationSeconds * 1000);
  const [phase, setPhase] = useState<ModalPhase>('countdown');
  const [remainingMs, setRemainingMs] = useState<number>(durationMs);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const onExecuteSendRef = useRef(onExecuteSend);
  const onUndoRef = useRef(onUndo);
  const onCompleteRef = useRef(onComplete);
  onExecuteSendRef.current = onExecuteSend;
  onUndoRef.current = onUndo;
  onCompleteRef.current = onComplete;

  const cancelledRef = useRef<boolean>(false);
  const hasDispatchedRef = useRef<boolean>(false);
  const intervalRef = useRef<number | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);

  const clearTimers = () => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  };

  const triggerSend = async () => {
    if (cancelledRef.current || hasDispatchedRef.current) return;
    hasDispatchedRef.current = true;
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    setPhase('sending');
    setErrorMessage('');

    try {
      const result = await onExecuteSendRef.current();
      if (cancelledRef.current) return;

      if (result.success) {
        setPhase('done');
        autoCloseTimerRef.current = window.setTimeout(() => {
          onCompleteRef.current();
        }, 1400);
      } else {
        setErrorMessage(result.errorMessage || 'Email delivery failed.');
        setPhase('error');
      }
    } catch (err: any) {
      if (cancelledRef.current) return;
      setErrorMessage(err?.message || 'Unexpected error while sending email.');
      setPhase('error');
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearTimers();
      return;
    }

    cancelledRef.current = false;
    hasDispatchedRef.current = false;
    setPhase('countdown');
    setRemainingMs(durationMs);
    setErrorMessage('');

    const deadline = Date.now() + durationMs;
    intervalRef.current = window.setInterval(() => {
      if (cancelledRef.current || hasDispatchedRef.current) return;
      const left = Math.max(0, deadline - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        void triggerSend();
      }
    }, 40);

    return () => {
      clearTimers();
    };
  }, [isOpen, durationMs]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase === 'countdown') {
        e.preventDefault();
        handleUndoClick();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, phase]);

  const handleUndoClick = () => {
    if (phase !== 'countdown' && phase !== 'error') return;
    cancelledRef.current = true;
    clearTimers();
    onUndoRef.current();
  };

  const handleSendNowClick = () => {
    if (phase !== 'countdown') return;
    setRemainingMs(0);
    void triggerSend();
  };

  const handleRetryClick = () => {
    if (phase !== 'error') return;
    hasDispatchedRef.current = false;
    cancelledRef.current = false;
    void triggerSend();
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(1, remainingMs / durationMs));
  const strokeDashoffset = circumference * (1 - progress);
  const secondsLeft = Math.max(1, Math.ceil(remainingMs / 1000));

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Email Outbox Undo Protection"
    >
      <div
        className={`w-full max-w-sm rounded-3xl bg-[#090d16]/95 border shadow-2xl p-6 text-center relative overflow-hidden transition-colors duration-300 ${
          phase === 'done'
            ? 'border-emerald-500/50 shadow-emerald-500/15'
            : phase === 'error'
            ? 'border-rose-500/50 shadow-rose-500/15'
            : 'border-cyan-500/40 shadow-cyan-500/15'
        }`}
      >
        {/* Top subtle neon bar */}
        <div
          className={`absolute top-0 inset-x-0 h-[3px] ${
            phase === 'done'
              ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-emerald-400'
              : phase === 'error'
              ? 'bg-gradient-to-r from-rose-500 via-red-400 to-rose-500'
              : 'bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-400'
          }`}
        />

        {/* Top badge */}
        <div className="flex items-center justify-center mb-4">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${
              phase === 'done'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : phase === 'error'
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                : 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
            }`}
          >
            <ShieldCheck className="w-3 h-3" />
            {phase === 'done'
              ? 'Dispatched'
              : phase === 'error'
              ? 'Delivery Failed'
              : phase === 'sending'
              ? 'Delivering'
              : 'Outbox Protection'}
          </span>
        </div>

        {/* Center Visual State */}
        <div className="flex flex-col items-center justify-center my-2">
          {phase === 'countdown' && (
            <div className="relative w-28 h-28 flex items-center justify-center">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 112 112">
                <defs>
                  <linearGradient id="zenemooUndoRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#06b6d4" />
                    <stop offset="100%" stopColor="#10b981" />
                  </linearGradient>
                </defs>
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="7"
                />
                <circle
                  cx="56"
                  cy="56"
                  r={radius}
                  fill="none"
                  stroke="url(#zenemooUndoRingGrad)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  style={{ transition: 'stroke-dashoffset 40ms linear' }}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-2xl font-extrabold font-mono text-white leading-none">
                  {secondsLeft}s
                </span>
              </div>
            </div>
          )}

          {phase === 'sending' && (
            <div className="w-24 h-24 rounded-full bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center my-2 shadow-lg shadow-cyan-500/10">
              <Loader2 className="w-10 h-10 text-cyan-400 animate-spin" />
            </div>
          )}

          {phase === 'done' && (
            <div className="w-24 h-24 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center my-2 shadow-lg shadow-emerald-500/25 animate-in zoom-in-90 duration-200">
              <Check className="w-11 h-11 text-emerald-300 stroke-[3]" />
            </div>
          )}

          {phase === 'error' && (
            <div className="w-24 h-24 rounded-full bg-rose-500/15 border-2 border-rose-400/70 flex items-center justify-center my-2 shadow-lg shadow-rose-500/20">
              <AlertTriangle className="w-10 h-10 text-rose-400" />
            </div>
          )}
        </div>

        {/* Heading & Details */}
        <div className="space-y-2 mt-2">
          <h3 className="text-lg font-extrabold font-display text-white">
            {phase === 'countdown'
              ? actionLabel
              : phase === 'sending'
              ? 'Dispatching via Brevo...'
              : phase === 'done'
              ? 'Email Sent!'
              : 'Send Failed'}
          </h3>

          {phase !== 'error' ? (
            <div className="inline-flex flex-wrap items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 text-[11px] font-mono text-slate-300 max-w-full">
              <span className="truncate max-w-[200px]">To: {recipientSummary}</span>
              {attachmentCount > 0 && (
                <>
                  <span className="text-slate-500">&bull;</span>
                  <span className="text-cyan-300 font-bold shrink-0">
                    {attachmentCount} Attachment{attachmentCount > 1 ? 's' : ''}
                  </span>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl p-2.5 font-mono break-words">
              {errorMessage}
            </p>
          )}

          {subject && phase === 'countdown' && (
            <p className="text-[11px] text-slate-400 font-sans truncate px-2">
              {subject}
            </p>
          )}

          {phase === 'done' && (
            <p className="text-xs text-slate-400 font-mono pt-1">
              Delivered via Brevo &bull; Closing automatically...
            </p>
          )}
        </div>

        {/* Action Buttons */}
        {phase === 'countdown' && (
          <div className="grid grid-cols-2 gap-2.5 mt-5 font-mono text-xs">
            <button
              type="button"
              onClick={handleUndoClick}
              className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/40 text-amber-300 font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-95"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>

            <button
              type="button"
              onClick={handleSendNowClick}
              className="px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 text-black font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-lg shadow-emerald-500/20 transition-all active:scale-95"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Send Now</span>
            </button>
          </div>
        )}

        {phase === 'done' && (
          <div className="mt-5 space-y-2">
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 rounded-full"
                style={{
                  animation: 'zenemooDoneProgress 1.35s linear forwards',
                }}
              />
            </div>
            <style>{`
              @keyframes zenemooDoneProgress {
                from { width: 0%; }
                to { width: 100%; }
              }
            `}</style>
          </div>
        )}

        {phase === 'error' && (
          <div className="grid grid-cols-2 gap-2.5 mt-5 font-mono text-xs">
            <button
              type="button"
              onClick={handleUndoClick}
              className="px-3.5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <X className="w-3.5 h-3.5" />
              <span>Back to Edit</span>
            </button>

            <button
              type="button"
              onClick={handleRetryClick}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Retry Send</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Info, X } from 'lucide-react';
import { renderTextWithLinks } from '../utils/renderTextWithLinks';

interface QuestionInfoTooltipProps {
  helperText?: string | null;
  label?: string;
}

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  arrowRight: number;
  placement: 'bottom' | 'top';
}

/**
 * Compact, responsive `(i)` helper icon that opens a crisp popover on hover (desktop)
 * and tap/click (mobile & touchscreens), rendered in a viewport-clamped portal so it
 * never clips inside scrollable modals on any screen size.
 */
export const QuestionInfoTooltip: React.FC<QuestionInfoTooltipProps> = ({
  helperText,
  label = 'Question guidance',
}) => {
  const cleanText = (helperText || '').trim();
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const padding = 12;
    const popoverWidth = Math.min(288, vw - padding * 2);
    const spaceBelow = vh - rect.bottom - padding;
    const placement: 'bottom' | 'top' = spaceBelow >= 130 || spaceBelow >= rect.top ? 'bottom' : 'top';

    const idealLeft = rect.right - popoverWidth;
    const clampedLeft = Math.max(padding, Math.min(idealLeft, vw - popoverWidth - padding));
    const triggerCenterX = rect.left + rect.width / 2;
    const arrowRight = Math.max(12, Math.min(popoverWidth - 16, clampedLeft + popoverWidth - triggerCenterX - 5));

    setCoords({
      top: placement === 'bottom' ? rect.bottom + 8 : rect.top - 8,
      left: clampedLeft,
      width: popoverWidth,
      arrowRight,
      placement,
    });
  }, []);

  const openPopover = useCallback(() => {
    clearCloseTimer();
    updatePosition();
    setIsOpen(true);
  }, [updatePosition]);

  const scheduleClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setIsOpen(false);
    }, 140);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    const handleScrollOrResize = () => {
      updatePosition();
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => () => clearCloseTimer(), []);

  if (!cleanText) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={isOpen}
        onMouseEnter={openPopover}
        onMouseLeave={scheduleClose}
        onFocus={openPopover}
        onBlur={scheduleClose}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          clearCloseTimer();
          if (isOpen) {
            setIsOpen(false);
          } else {
            openPopover();
          }
        }}
        className={`w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0 transition-all cursor-pointer border ${
          isOpen
            ? 'bg-cyan-500/25 border-cyan-400/70 text-cyan-300 shadow-sm shadow-cyan-500/30'
            : 'bg-white/[0.06] hover:bg-cyan-500/20 border-white/15 hover:border-cyan-400/50 text-slate-400 hover:text-cyan-300'
        }`}
        title="View field guidance"
      >
        <Info className="w-3 h-3" />
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.placement === 'top' ? 'translateY(-100%)' : 'none',
            }}
            className="z-[100000] rounded-xl bg-[#0b1324]/95 backdrop-blur-xl border border-cyan-500/35 p-3 shadow-2xl shadow-black/80 text-left animate-in fade-in duration-150"
          >
            <div
              style={{ right: coords.arrowRight }}
              className={`absolute w-2.5 h-2.5 rotate-45 bg-[#0b1324] border-cyan-500/35 ${
                coords.placement === 'bottom'
                  ? '-top-[6px] border-l border-t'
                  : '-bottom-[6px] border-r border-b'
              }`}
            />
            <div className="flex items-start justify-between gap-2 mb-1">
              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold uppercase tracking-wider text-cyan-300">
                <Info className="w-3 h-3 shrink-0" /> Guidance
              </span>
              <button
                type="button"
                aria-label="Close guidance"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsOpen(false);
                }}
                className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer sm:hidden"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-200 leading-relaxed break-words font-sans">
              {renderTextWithLinks(cleanText)}
            </p>
          </div>,
          document.body
        )}
    </>
  );
};

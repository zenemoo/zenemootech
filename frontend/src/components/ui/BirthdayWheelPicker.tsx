import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Calendar, X, Keyboard, Check, Loader2, ChevronRight } from 'lucide-react';

const ITEM_HEIGHT = 44;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS; // 220px
const WHEEL_PADDING = ITEM_HEIGHT * 2; // 88px top & bottom so items center cleanly
const MIN_YEAR = 1930;

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const getTodayParts = () => {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
};

const getDaysInMonth = (year: number, month: number): number => {
  return new Date(year, month, 0).getDate();
};

const parseIsoDob = (value?: string | null): { year: number; month: number; day: number } => {
  const today = getTodayParts();
  if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    if (y >= MIN_YEAR && y <= today.year && m >= 1 && m <= 12) {
      const maxM = y === today.year ? today.month : 12;
      const clampedM = Math.min(m, maxM);
      const maxD =
        y === today.year && clampedM === today.month
          ? Math.min(getDaysInMonth(y, clampedM), today.day)
          : getDaysInMonth(y, clampedM);
      const clampedD = Math.max(1, Math.min(d, maxD));
      return { year: y, month: clampedM, day: clampedD };
    }
  }
  return { year: 1998, month: 6, day: 24 };
};

const toIsoDob = (year: number, month: number, day: number): string => {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
};

export const formatBirthdayDisplay = (isoDate?: string | null): string => {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const monthLabel = SHORT_MONTHS[m - 1] || '';
  if (!monthLabel) return isoDate;
  return `${String(d).padStart(2, '0')} ${monthLabel} ${y}`;
};

export const calculateAgeFromDob = (isoDate?: string | null): number | null => {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [y, m, d] = isoDate.split('-').map(Number);
  const today = new Date();
  let age = today.getFullYear() - y;
  const monthDiff = today.getMonth() + 1 - m;
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < d)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
};

interface WheelColumnProps {
  items: { value: number; label: string }[];
  selectedValue: number;
  onSelect: (val: number) => void;
  ariaLabel: string;
}

const WheelColumn: React.FC<WheelColumnProps> = ({
  items,
  selectedValue,
  onSelect,
  ariaLabel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const scrollTimerRef = useRef<number | null>(null);

  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.value === selectedValue)
  );

  // Sync scroll position whenever external selection changes or modal opens
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const targetTop = selectedIndex * ITEM_HEIGHT;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      isProgrammaticScrollRef.current = true;
      el.scrollTo({ top: targetTop, behavior: 'auto' });
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 60);
    }
  }, [selectedIndex, items.length]);

  const handleScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    const el = containerRef.current;
    if (!el) return;

    if (scrollTimerRef.current) {
      window.clearTimeout(scrollTimerRef.current);
    }

    scrollTimerRef.current = window.setTimeout(() => {
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_HEIGHT)));
      const item = items[idx];
      if (item && item.value !== selectedValue) {
        onSelect(item.value);
      }
      // Gently snap exact pixel alignment
      const alignedTop = idx * ITEM_HEIGHT;
      if (Math.abs(el.scrollTop - alignedTop) > 1) {
        isProgrammaticScrollRef.current = true;
        el.scrollTo({ top: alignedTop, behavior: 'smooth' });
        window.setTimeout(() => {
          isProgrammaticScrollRef.current = false;
        }, 120);
      }
    }, 55);
  };

  const handleItemClick = (idx: number, val: number) => {
    const el = containerRef.current;
    if (el) {
      isProgrammaticScrollRef.current = true;
      el.scrollTo({ top: idx * ITEM_HEIGHT, behavior: 'smooth' });
      window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 180);
    }
    onSelect(val);
  };

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      role="listbox"
      aria-label={ariaLabel}
      style={{ height: `${WHEEL_HEIGHT}px`, paddingTop: `${WHEEL_PADDING}px`, paddingBottom: `${WHEEL_PADDING}px` }}
      className="relative flex-1 overflow-y-auto snap-y snap-mandatory scroll-smooth select-none [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden cursor-ns-resize z-10"
    >
      {items.map((item, idx) => {
        const distance = Math.abs(idx - selectedIndex);
        let textStyle = 'text-slate-600/70 text-xs scale-90';
        if (distance === 0) {
          textStyle = 'text-white font-bold text-lg sm:text-xl scale-100';
        } else if (distance === 1) {
          textStyle = 'text-slate-300/85 font-medium text-sm sm:text-base scale-95';
        } else if (distance === 2) {
          textStyle = 'text-slate-500/80 text-xs sm:text-sm scale-90';
        }

        return (
          <button
            key={item.value}
            type="button"
            role="option"
            aria-selected={distance === 0}
            onClick={() => handleItemClick(idx, item.value)}
            style={{ height: `${ITEM_HEIGHT}px` }}
            className={`w-full flex items-center justify-center snap-center transition-all duration-150 cursor-pointer focus:outline-none ${textStyle}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
};

interface BirthdayWheelModalProps {
  isOpen: boolean;
  initialValue?: string | null;
  title?: string;
  subtitle?: string;
  submitLabel?: string;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (isoDate: string) => void | Promise<void>;
}

export const BirthdayWheelModal: React.FC<BirthdayWheelModalProps> = ({
  isOpen,
  initialValue,
  title = 'SET BIRTHDAY',
  subtitle,
  submitLabel = 'SUBMIT',
  isSubmitting = false,
  errorMessage = null,
  onClose,
  onSubmit,
}) => {
  const today = useMemo(() => getTodayParts(), []);
  const parsedInitial = useMemo(() => parseIsoDob(initialValue), [initialValue]);

  const [year, setYear] = useState<number>(parsedInitial.year);
  const [month, setMonth] = useState<number>(parsedInitial.month);
  const [day, setDay] = useState<number>(parsedInitial.day);
  const [manualInputMode, setManualInputMode] = useState<boolean>(false);
  const [manualError, setManualError] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      const next = parseIsoDob(initialValue);
      setYear(next.year);
      setMonth(next.month);
      setDay(next.day);
      setManualInputMode(false);
      setManualError('');
    }
  }, [isOpen, initialValue]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  const yearItems = useMemo(() => {
    const arr: { value: number; label: string }[] = [];
    for (let y = MIN_YEAR; y <= today.year; y += 1) {
      arr.push({ value: y, label: String(y) });
    }
    return arr;
  }, [today.year]);

  const maxMonthForYear = year === today.year ? today.month : 12;
  const monthItems = useMemo(() => {
    return SHORT_MONTHS.slice(0, maxMonthForYear).map((label, idx) => ({
      value: idx + 1,
      label,
    }));
  }, [maxMonthForYear]);

  const clampedMonth = Math.min(month, maxMonthForYear);
  const maxDayForMonth =
    year === today.year && clampedMonth === today.month
      ? Math.min(getDaysInMonth(year, clampedMonth), today.day)
      : getDaysInMonth(year, clampedMonth);

  const dayItems = useMemo(() => {
    const arr: { value: number; label: string }[] = [];
    for (let d = 1; d <= maxDayForMonth; d += 1) {
      arr.push({ value: d, label: String(d).padStart(2, '0') });
    }
    return arr;
  }, [maxDayForMonth]);

  const clampedDay = Math.min(day, maxDayForMonth);

  useEffect(() => {
    if (month !== clampedMonth) setMonth(clampedMonth);
  }, [month, clampedMonth]);

  useEffect(() => {
    if (day !== clampedDay) setDay(clampedDay);
  }, [day, clampedDay]);

  const currentIso = toIsoDob(year, clampedMonth, clampedDay);
  const todayIso = toIsoDob(today.year, today.month, today.day);
  const displayFormatted = formatBirthdayDisplay(currentIso);

  const handleManualDateChange = useCallback(
    (val: string) => {
      setManualError('');
      if (!val) return;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        setManualError('Enter a valid date.');
        return;
      }
      if (val > todayIso) {
        setManualError('Date of birth cannot be in the future.');
        return;
      }
      const [y, m, d] = val.split('-').map(Number);
      if (y < MIN_YEAR) {
        setManualError(`Year must be ${MIN_YEAR} or later.`);
        return;
      }
      setYear(y);
      setMonth(m);
      setDay(d);
    },
    [todayIso]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[190] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="w-full max-w-[360px] rounded-[28px] bg-[#111318] border border-white/15 shadow-[0_25px_70px_rgba(0,0,0,0.85)] overflow-hidden text-white relative animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle top accent glow */}
        <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-cyan-500/10 to-transparent pointer-events-none" />

        {/* Header */}
        <div className="relative px-6 pt-5 pb-3 flex items-center justify-between border-b border-white/[0.06]">
          <div className="w-7" />
          <h3 className="text-xs sm:text-[13px] font-bold tracking-[0.18em] uppercase text-slate-200 text-center">
            {title}
          </h3>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close birthday picker"
            className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4 pb-6 space-y-4">
          {subtitle && (
            <p className="text-xs text-slate-400 text-center leading-relaxed px-1">
              {subtitle}
            </p>
          )}

          {/* Selected Date Pill */}
          <div className="flex items-center justify-center gap-2">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/[0.05] border border-white/10 text-xs font-mono">
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
              <span className="font-bold text-white tracking-wide">{displayFormatted}</span>
            </div>
          </div>

          {/* Interactive 3-Column Wheel Picker OR Direct Date Input */}
          {!manualInputMode ? (
            <div className="relative rounded-2xl bg-[#0a0c10] border border-white/[0.07] overflow-hidden">
              {/* Center Highlight Strip (matches SET BIRTHDAY reference UI) */}
              <div
                style={{ height: `${ITEM_HEIGHT}px`, top: `${WHEEL_PADDING}px` }}
                className="absolute inset-x-2 rounded-xl bg-white/[0.08] border border-white/[0.09] pointer-events-none z-0"
              />

              {/* Top & Bottom Fade Masks */}
              <div className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-[#0a0c10] via-[#0a0c10]/80 to-transparent pointer-events-none z-20" />
              <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0a0c10] via-[#0a0c10]/80 to-transparent pointer-events-none z-20" />

              <div className="flex items-center px-3">
                <WheelColumn
                  items={yearItems}
                  selectedValue={year}
                  onSelect={setYear}
                  ariaLabel="Birth Year"
                />
                <WheelColumn
                  items={monthItems}
                  selectedValue={clampedMonth}
                  onSelect={setMonth}
                  ariaLabel="Birth Month"
                />
                <WheelColumn
                  items={dayItems}
                  selectedValue={clampedDay}
                  onSelect={setDay}
                  ariaLabel="Birth Day"
                />
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-[#0a0c10] border border-white/10 space-y-2.5">
              <label className="block text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                Enter Exact Date of Birth
              </label>
              <input
                type="date"
                value={currentIso}
                min={`${MIN_YEAR}-01-01`}
                max={todayIso}
                onChange={(e) => handleManualDateChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/80 border border-white/20 text-white font-mono text-sm focus:outline-none focus:border-cyan-400 [color-scheme:dark]"
              />
              {manualError && <p className="text-[11px] text-rose-400 font-mono">{manualError}</p>}
            </div>
          )}

          {/* Mode Switcher */}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                setManualError('');
                setManualInputMode((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>{manualInputMode ? 'Use scroll wheel picker' : 'Or type date directly'}</span>
            </button>
          </div>

          {errorMessage && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs text-center font-mono">
              {errorMessage}
            </div>
          )}

          {/* Submit CTA (matching clean bold pill button) */}
          <button
            type="button"
            disabled={isSubmitting || Boolean(manualError)}
            onClick={() => onSubmit(currentIso)}
            className="w-full py-3.5 rounded-full bg-white hover:bg-cyan-300 text-black font-extrabold text-xs sm:text-[13px] tracking-[0.14em] uppercase transition-all shadow-lg active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>{submitLabel}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

interface BirthdayFieldTriggerProps {
  id?: string;
  value?: string | null;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  isHighlighted?: boolean;
  compact?: boolean;
  modalTitle?: string;
}

export const BirthdayFieldTrigger: React.FC<BirthdayFieldTriggerProps> = ({
  id,
  value,
  onChange,
  placeholder = 'Select Date of Birth',
  isHighlighted = false,
  compact = false,
  modalTitle = 'SET BIRTHDAY',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const formatted = formatBirthdayDisplay(value);
  const age = calculateAgeFromDob(value);

  return (
    <>
      <button
        id={id}
        type="button"
        onClick={() => setIsOpen(true)}
        className={`w-full ${
          compact ? 'px-3.5 py-2' : 'px-4 py-3'
        } rounded-xl bg-black/70 border text-left flex items-center justify-between gap-2 transition-all cursor-pointer focus:outline-none ${
          isHighlighted
            ? 'border-red-500 ring-2 ring-red-500/40 bg-red-950/20'
            : 'border-white/15 hover:border-cyan-400/60 focus:border-cyan-400'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Calendar className={`w-4 h-4 shrink-0 ${formatted ? 'text-cyan-400' : 'text-slate-500'}`} />
          {formatted ? (
            <span className="text-white font-semibold truncate text-xs">
              {formatted}
              {age !== null && (
                <span className="text-slate-400 font-normal ml-1.5">({age} yrs)</span>
              )}
            </span>
          ) : (
            <span className="text-slate-500 truncate text-xs">{placeholder}</span>
          )}
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-cyan-400 shrink-0">
          <span>{formatted ? 'Change' : 'Pick'}</span>
          <ChevronRight className="w-3 h-3" />
        </span>
      </button>

      <BirthdayWheelModal
        isOpen={isOpen}
        initialValue={value}
        title={modalTitle}
        submitLabel="CONFIRM BIRTHDAY"
        onClose={() => setIsOpen(false)}
        onSubmit={(isoDate) => {
          onChange(isoDate);
          setIsOpen(false);
        }}
      />
    </>
  );
};

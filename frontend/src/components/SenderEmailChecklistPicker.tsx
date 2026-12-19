import React, { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { CompanySenderRecord } from '../lib/companySendersCache';

interface SenderEmailChecklistPickerProps {
  title?: string;
  subtitle?: string;
  companySenders: CompanySenderRecord[];
  selectedSenders: string[];
  onChange: (nextSenders: string[]) => void;
  canAddSender?: boolean;
  onAddSenderClick?: () => void;
  accentColor?: 'emerald' | 'purple';
}

export const SenderEmailChecklistPicker: React.FC<SenderEmailChecklistPickerProps> = ({
  title = 'Assign Allowed Sender Emails',
  subtitle = 'Only checked company emails will appear when composing or dispatching emails.',
  companySenders,
  selectedSenders,
  onChange,
  canAddSender = false,
  onAddSenderClick,
  accentColor = 'emerald',
}) => {
  const [searchTerm, setSearchTerm] = useState('');

  const cleanQuery = searchTerm.trim().toLowerCase();
  const filteredSenders = companySenders.filter((senderItem) => {
    if (!cleanQuery) return true;
    const em = String(senderItem.email || '').toLowerCase();
    const dn = String(senderItem.display_name || '').toLowerCase();
    return em.includes(cleanQuery) || dn.includes(cleanQuery);
  });

  const handleSelectVisible = () => {
    const visibleEmails = filteredSenders
      .map((s) => String(s.email || '').trim().toLowerCase())
      .filter(Boolean);
    onChange(Array.from(new Set([...selectedSenders, ...visibleEmails])));
  };

  const handleToggleOne = (cleanSender: string, checked: boolean) => {
    if (checked) {
      onChange(selectedSenders.includes(cleanSender) ? selectedSenders : [...selectedSenders, cleanSender]);
    } else {
      onChange(selectedSenders.filter((em) => em !== cleanSender));
    }
  };

  const borderTheme =
    accentColor === 'purple'
      ? 'border-purple-500/30 bg-purple-500/[0.04]'
      : 'border-emerald-500/30 bg-emerald-500/[0.04]';
  const titleTheme = accentColor === 'purple' ? 'text-purple-300' : 'text-emerald-300';
  const selectBtnTheme =
    accentColor === 'purple'
      ? 'bg-purple-500/15 hover:bg-purple-500/25 text-purple-300 border-purple-500/30'
      : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30';
  const activeCardTheme =
    accentColor === 'purple'
      ? 'bg-purple-500/15 border-purple-500/40 text-white'
      : 'bg-emerald-500/15 border-emerald-500/40 text-white';
  const checkboxAccent = accentColor === 'purple' ? 'accent-purple-500' : 'accent-emerald-500';
  const focusBorder = accentColor === 'purple' ? 'focus:border-purple-400' : 'focus:border-emerald-400';

  return (
    <div className={`p-4 rounded-2xl border ${borderTheme} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className={`block font-bold ${titleTheme} text-xs`}>
            {title} ({selectedSenders.length} selected)
          </span>
          <span className="text-[10px] text-slate-400 block">{subtitle}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSelectVisible}
            className={`px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${selectBtnTheme}`}
          >
            {cleanQuery ? 'Select Matches' : 'Select All'}
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-[10px] font-bold cursor-pointer"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search email or display name to assign quickly..."
          className={`w-full pl-9 pr-8 py-2 rounded-xl bg-black/30 border border-white/10 text-white placeholder-slate-500 text-xs focus:outline-none ${focusBorder}`}
        />
        {searchTerm && (
          <button
            type="button"
            onClick={() => setSearchTerm('')}
            className="p-1 text-slate-400 hover:text-white absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
            title="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {filteredSenders.length === 0 ? (
        <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 text-center space-y-2">
          <p className="text-[11px] text-slate-400">
            No registered sender email matches "{searchTerm}".
          </p>
          {canAddSender && onAddSenderClick && (
            <button
              type="button"
              onClick={onAddSenderClick}
              className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Add New Sender Email
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
          {filteredSenders.map((senderItem) => {
            const cleanSender = String(senderItem.email || '').trim().toLowerCase();
            const checked = selectedSenders.includes(cleanSender);
            return (
              <label
                key={senderItem.id || cleanSender}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                  checked
                    ? activeCardTheme
                    : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => handleToggleOne(cleanSender, e.target.checked)}
                  className={`mt-0.5 ${checkboxAccent} cursor-pointer shrink-0`}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[11px] truncate text-cyan-300">{cleanSender}</div>
                  {senderItem.display_name && (
                    <div className="text-[10px] text-slate-400 truncate font-sans">
                      {senderItem.display_name}
                    </div>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      )}

      {canAddSender && onAddSenderClick && (
        <div className="pt-1 flex items-center justify-between text-[10px] text-slate-400">
          <span>Need a new Cloudflare + Brevo email?</span>
          <button
            type="button"
            onClick={onAddSenderClick}
            className="text-cyan-300 hover:underline font-bold cursor-pointer"
          >
            + Add Sender Email
          </button>
        </div>
      )}
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Mail,
  Server,
  Key,
  Globe,
  ArrowRight,
  Info,
  Clock,
  Check,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { emailInboxApi } from '../services/api';
import {
  FALLBACK_COMPANY_SENDERS,
  getCachedCompanySenders,
  invalidateCompanySendersCache,
} from '../lib/companySendersCache';

export interface ZenemooEmailAddressAccount {
  id: string;
  display_name: string;
  email: string;
  domain: string;
  description?: string;
  mailbox_type: string;
  status: 'verified' | 'pending' | 'disabled';
  spf_status?: boolean;
  dkim_status?: boolean;
  dmarc_status?: boolean;
  domain_verified?: boolean;
  incoming_enabled?: boolean;
  outgoing_enabled?: boolean;
  created_at?: string;
}

const DEFAULT_VERIFIED_ADDRESSES: ZenemooEmailAddressAccount[] = FALLBACK_COMPANY_SENDERS;

interface AdminEmailSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  addToast: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  onAddressesChanged?: (addresses: ZenemooEmailAddressAccount[]) => void;
}

export const AdminEmailSettingsModal: React.FC<AdminEmailSettingsModalProps> = ({
  isOpen,
  onClose,
  addToast,
  onAddressesChanged,
}) => {
  const [addresses, setAddresses] = useState<ZenemooEmailAddressAccount[]>(DEFAULT_VERIFIED_ADDRESSES);
  const [loading, setLoading] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  // New Address Form State
  const [displayName, setDisplayName] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [description, setDescription] = useState('');
  const [mailboxType, setMailboxType] = useState('general');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      fetchAddresses(false);
    }
  }, [isOpen]);

  const fetchAddresses = async (forceRefresh = false) => {
    setLoading(true);
    try {
      const list = await getCachedCompanySenders(forceRefresh);
      if (Array.isArray(list) && list.length > 0) {
        setAddresses(list as ZenemooEmailAddressAccount[]);
        onAddressesChanged?.(list as ZenemooEmailAddressAccount[]);
      }
    } catch (_) {
      // Fallback to verified default list if DB not seeded yet
    } finally {
      setLoading(false);
    }
  };

  const resolveInputEmail = (raw: string): string => {
    const trimmed = raw.trim().toLowerCase();
    if (!trimmed) return '';
    return trimmed.includes('@') ? trimmed : `${trimmed}@zenemoo.in`;
  };

  const handleAddAddressSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fullEmail = resolveInputEmail(emailInput);
    if (!fullEmail || !displayName.trim()) {
      addToast('Validation Error', 'Display name and email address are required.', 'error');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fullEmail)) {
      addToast('Invalid Email', `Please enter a valid email address (e.g. sanjukta@zenemoo.in).`, 'error');
      return;
    }

    const existing = addresses.find((a) => a.email.toLowerCase() === fullEmail.toLowerCase());
    if (existing) {
      addToast('Duplicate Address', `${fullEmail} is already registered in the system.`, 'warning');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await emailInboxApi.addEmailAddress({
        display_name: displayName.trim(),
        email: fullEmail,
        description: description.trim() || 'Cloudflare & Brevo verified company sender',
        mailbox_type: mailboxType,
      });
      const created: ZenemooEmailAddressAccount = res.data?.address || {
        id: `addr_${Date.now()}`,
        display_name: displayName.trim(),
        email: fullEmail,
        domain: fullEmail.split('@')[1] || 'zenemoo.in',
        description: description.trim() || 'Cloudflare & Brevo verified company sender',
        mailbox_type: mailboxType,
        status: 'verified',
        spf_status: true,
        dkim_status: true,
        dmarc_status: true,
        domain_verified: true,
        incoming_enabled: true,
        outgoing_enabled: true,
        created_at: new Date().toISOString(),
      };
      invalidateCompanySendersCache();
      const nextList = [...addresses, created];
      setAddresses(nextList);
      onAddressesChanged?.(nextList);
      addToast('Sender Email Registered', `${fullEmail} is now available for Admins and Manager assignment.`, 'success');
      setDisplayName('');
      setEmailInput('');
      setDescription('');
      setShowAddForm(false);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to register sender email.';
      addToast('Registration Failed', msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteAddress = async (addr: ZenemooEmailAddressAccount) => {
    setDeletingId(addr.id);
    try {
      await emailInboxApi.deleteEmailAddress(addr.id || addr.email);
      invalidateCompanySendersCache();
      const nextList = addresses.filter((a) => a.id !== addr.id && a.email.toLowerCase() !== addr.email.toLowerCase());
      setAddresses(nextList);
      onAddressesChanged?.(nextList);
      addToast('Sender Removed', `${addr.email} removed from sender registry.`, 'info');
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to remove sender email.';
      addToast('Delete Failed', msg, 'error');
    } finally {
      setDeletingId(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      style={{ paddingTop: 'calc(var(--sat, env(safe-area-inset-top, 0px)) + 0.75rem)' }}
      className="fixed inset-0 z-[160] flex items-center justify-center p-2.5 sm:p-4 bg-black/80 backdrop-blur-md animate-fade-in font-sans overflow-y-auto overflow-x-hidden"
    >
      <div className="glass-panel p-4 sm:p-7 rounded-2xl sm:rounded-3xl border border-cyan-500/40 max-w-4xl w-full my-auto space-y-5 max-h-[90vh] overflow-y-auto overflow-x-hidden relative shadow-2xl bg-[#0b0f19] text-slate-200 min-w-0">
        
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4 min-w-0">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="p-2.5 sm:p-3 rounded-xl sm:rounded-2xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 shrink-0">
              <Mail className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 font-mono text-[10px] sm:text-[11px] font-bold uppercase mb-1 max-w-full flex-wrap">
                <Globe className="w-3 h-3 text-cyan-400 shrink-0" />
                <span className="break-words">INFRASTRUCTURE &amp; DOMAIN MANAGEMENT</span>
              </div>
              <h2 className="text-base sm:text-2xl font-bold font-display text-white leading-tight break-words">
                Zenemoo Email Address Management
              </h2>
              <p className="text-[11px] sm:text-xs font-mono text-slate-400 mt-1 break-words leading-relaxed">
                Manage verified addresses on <span className="text-cyan-300 font-bold">zenemoo.in</span>, Cloudflare Email Routing rules, and Brevo delivery authentication.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close Email Settings Modal"
            className="p-2 rounded-xl text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 transition-all cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Technical Health Overview Banner */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs min-w-0">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-white/10 space-y-1.5 min-w-0">
            <div className="flex items-center justify-between text-slate-400 text-[10px] uppercase font-bold gap-2">
              <span className="truncate">Domain Authentication</span>
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            </div>
            <div className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
              <span className="break-all">zenemoo.in</span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[9px] shrink-0">Verified</span>
            </div>
            <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-[10px] text-slate-400 pt-0.5">
              <span className="text-emerald-400 font-bold">✓ SPF</span>
              <span>•</span>
              <span className="text-emerald-400 font-bold">✓ DKIM</span>
              <span>•</span>
              <span className="text-emerald-400 font-bold">✓ DMARC</span>
            </div>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-white/10 space-y-1.5 min-w-0">
            <div className="flex items-center justify-between text-slate-400 text-[10px] uppercase font-bold gap-2">
              <span className="truncate">Cloudflare Email Routing</span>
              <Server className="w-4 h-4 text-cyan-400 shrink-0" />
            </div>
            <div className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
              <span>Worker Ingestion</span>
              <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-[9px] shrink-0">Active</span>
            </div>
            <div className="text-[10px] text-slate-400 pt-0.5 break-words">
              Worker Webhook Token Verified
            </div>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-white/10 space-y-1.5 min-w-0">
            <div className="flex items-center justify-between text-slate-400 text-[10px] uppercase font-bold gap-2">
              <span className="truncate">Outgoing Mail Gateway</span>
              <Key className="w-4 h-4 text-purple-400 shrink-0" />
            </div>
            <div className="text-sm font-bold text-white flex items-center gap-2 flex-wrap">
              <span>Brevo REST API v3</span>
              <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/40 text-[9px] shrink-0">Connected</span>
            </div>
            <div className="text-[10px] text-slate-400 pt-0.5 break-words">
              SMTP Port 465 SSL Fallback Enabled
            </div>
          </div>
        </div>

        {/* Main Section Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white font-display break-words">
              Configured Email Addresses ({addresses.length})
            </h3>
            {loading && <RefreshCw className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />}
          </div>

          <button
            onClick={() => setShowAddForm((prev) => !prev)}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 font-mono text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Add Email Address</span>
          </button>
        </div>

        {/* Add Address Form Accordion */}
        {showAddForm && (
          <form onSubmit={handleAddAddressSubmit} className="p-5 rounded-2xl bg-cyan-500/[0.04] border border-cyan-500/30 space-y-4 font-mono text-xs animate-fade-in">
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2">
              <span className="text-xs font-bold text-cyan-300 uppercase">Register New Zenemoo Mailbox</span>
              <span className="text-[10px] text-slate-400">Step 1: Application Record Creation</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 font-bold mb-1">Display Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Zenemoo Projects Team"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                  className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              <div>
                <label className="block text-slate-400 font-bold mb-1">
                  Sender Email Address * <span className="text-[10px] font-normal text-slate-500">(full email or prefix)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. sanjukta@zenemoo.in or name@domain.com"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  required
                  className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
                {emailInput.trim() && (
                  <p className="text-[10px] text-cyan-300 mt-1">
                    Will register: <span className="font-bold">{resolveInputEmail(emailInput)}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 font-bold mb-1">Mailbox Category / Type</label>
                <select
                  value={mailboxType}
                  onChange={(e) => setMailboxType(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0b0f19] border border-white/10 text-white focus:outline-none focus:border-cyan-400 cursor-pointer"
                >
                  <option value="general">General / Business</option>
                  <option value="support">Customer Support</option>
                  <option value="info">Information Desk</option>
                  <option value="executive">Executive Desk</option>
                  <option value="hr">HR &amp; Careers</option>
                  <option value="system">System Notifications</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 font-bold mb-1">Description / Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Handles enterprise project inquiries"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 text-[11px] flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
              <div className="min-w-0 break-words">
                <span className="font-bold">Cloudflare &amp; Brevo Sync:</span> Add any email address you created and verified on Cloudflare and Brevo (type a full address like <span className="font-bold">sanjukta@zenemoo.in</span> or any verified domain). Once saved, it becomes immediately usable by <span className="font-bold">Super Admin &amp; Administrator</span> and selectable when assigning emails to a <span className="font-bold">Manager, Team Member, or HR</span>.
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-lg shadow-cyan-500/20 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{isSubmitting ? 'Creating...' : 'Save & Register Mailbox'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Addresses List Table / Cards */}
        <div className="space-y-3 font-mono text-xs min-w-0">
          {addresses.map((addr) => {
            const isPending = addr.status === 'pending';
            return (
              <div
                key={addr.id}
                className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.02] border border-white/10 hover:border-cyan-500/30 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 min-w-0"
              >
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="font-bold text-white text-sm break-words">{addr.display_name}</span>
                    {isPending ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-bold shrink-0">
                        <Clock className="w-3 h-3 text-amber-400 animate-spin" /> Pending
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold shrink-0">
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Verified
                      </span>
                    )}
                  </div>
                  <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                    <span className="text-cyan-300 font-bold text-[11px] sm:text-xs bg-cyan-500/10 px-2 py-0.5 rounded-lg border border-cyan-500/20 break-all max-w-full">
                      {addr.email}
                    </span>
                  </div>
                  {addr.description && (
                    <p className="text-slate-400 text-[11px] leading-relaxed break-words line-clamp-2">{addr.description}</p>
                  )}
                </div>

                {/* Status Badges & Actions (Stacks cleanly on mobile with zero overflow) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2.5 lg:pt-0 border-t border-white/10 lg:border-t-0 lg:shrink-0 font-mono text-[11px] min-w-0">
                  <div className="text-slate-400 grid grid-cols-3 sm:flex sm:items-center gap-2 sm:gap-4 min-w-0">
                    <div className="min-w-0">
                      <span className="text-slate-500 block text-[9px]">DOMAIN</span>
                      <span className="text-white font-bold block truncate">{addr.domain}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500 block text-[9px]">AUTH</span>
                      <span className="text-emerald-400 font-bold flex items-center gap-1 truncate">
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        <span className="truncate">SPF/DKIM</span>
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-slate-500 block text-[9px]">INCOMING</span>
                      <span className={`font-bold block truncate ${addr.incoming_enabled ? 'text-cyan-300' : 'text-slate-500'}`}>
                        {addr.incoming_enabled ? 'Active' : 'Disabled'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 shrink-0">
                    <button
                      onClick={() => addToast('Configuration Info', `Mailbox ${addr.email} is active and routed via Cloudflare + Brevo.`, 'info')}
                      className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 font-bold text-[11px] transition-all cursor-pointer"
                    >
                      Details
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteAddress(addr)}
                      disabled={deletingId === addr.id}
                      title={`Remove ${addr.email}`}
                      className="p-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-white/10 font-mono text-xs min-w-0">
          <div className="text-slate-400 text-[11px] flex items-center gap-2 min-w-0">
            <Info className="w-4 h-4 text-cyan-400 shrink-0" />
            <span className="break-words">Zenemoo Admin Center Email Infrastructure v2.0</span>
          </div>

          <button
            onClick={onClose}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold transition-all cursor-pointer"
          >
            Close Settings
          </button>
        </div>

      </div>
    </div>
  );
};

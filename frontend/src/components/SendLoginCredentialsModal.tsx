import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { adminEmailApi, userManagementApi } from '../services/api';

export interface CredentialShareTarget {
  mode: 'admin' | 'rbac';
  id?: string;
  name: string;
  email: string;
  role: string;
  employeeId?: string;
  temporaryPassword?: string;
  allowedSenders?: string;
  isFreshlyCreated?: boolean;
}

interface SendLoginCredentialsModalProps {
  target: CredentialShareTarget | null;
  onClose: () => void;
  addToast: (title: string, message?: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const SendLoginCredentialsModal: React.FC<SendLoginCredentialsModalProps> = ({
  target,
  onClose,
  addToast,
}) => {
  const [recipientEmail, setRecipientEmail] = useState('');
  const [tempPassword, setTempPassword] = useState('Team@123');
  const [customNote, setCustomNote] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewSubject, setPreviewSubject] = useState('');
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const adminRoute = ((import.meta as any).env?.VITE_ADMIN_ROUTE || '/portal/9KqvA2Nz8').replace(/^\//, '');
  const cleanRole = String(target?.role || '').toLowerCase().trim();
  const isAdminMode = target?.mode === 'admin';
  const isHrRole = !isAdminMode && cleanRole === 'hr';

  const loginUrl = isAdminMode
    ? `https://www.zenemoo.in/${adminRoute}`
    : isHrRole
    ? 'https://www.zenemoo.in/hr-login'
    : 'https://www.zenemoo.in/team-login';

  useEffect(() => {
    if (!target) return;
    setRecipientEmail(target.email || '');
    setTempPassword(target.temporaryPassword || 'Team@123');
    setCustomNote('');
    setShowPreview(false);
    setPreviewHtml('');
    setPreviewSubject('');
  }, [target]);

  if (!target) return null;

  const loadPreview = async () => {
    const cleanEmail = recipientEmail.trim().toLowerCase();
    if (!cleanEmail) {
      addToast('Missing Email', 'Please enter a valid recipient email address.', 'warning');
      return;
    }
    setIsLoadingPreview(true);
    try {
      let res: any;
      if (isAdminMode) {
        res = await adminEmailApi.sendWelcomeEmail({
          email: target.email,
          recipientEmail: cleanEmail,
          name: target.name,
          role: target.role,
          allowed_senders: target.allowedSenders,
          customNote,
          previewOnly: true,
        });
      } else if (target.id) {
        res = await userManagementApi.sendCredentialsEmail(target.id, {
          recipientEmail: cleanEmail,
          temporaryPassword: tempPassword,
          customNote,
          previewOnly: true,
        });
      }
      if (res?.data?.success && res.data.preview) {
        setPreviewHtml(res.data.preview.html || '');
        setPreviewSubject(res.data.preview.subject || '');
        setShowPreview(true);
      }
    } catch (err: any) {
      addToast(
        'Preview Error',
        err?.response?.data?.message || err?.message || 'Unable to generate email preview.',
        'error'
      );
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = recipientEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      addToast('Invalid Email', 'Please provide a valid recipient email address.', 'error');
      return;
    }

    setIsSending(true);
    try {
      let res: any;
      if (isAdminMode) {
        res = await adminEmailApi.sendWelcomeEmail({
          email: target.email,
          recipientEmail: cleanEmail,
          name: target.name,
          role: target.role,
          allowed_senders: target.allowedSenders,
          customNote,
        });
      } else if (target.id) {
        res = await userManagementApi.sendCredentialsEmail(target.id, {
          recipientEmail: cleanEmail,
          temporaryPassword: tempPassword,
          customNote,
        });
      } else {
        throw new Error('User record ID is missing. Please refresh the list and try again.');
      }

      if (res?.data?.success) {
        addToast(
          'Login Email Dispatched',
          res.data.message || `Sent welcome & login details to ${cleanEmail} from noreply@zenemoo.in`,
          'success'
        );
        onClose();
      } else {
        throw new Error(res?.data?.message || 'Failed to send login email.');
      }
    } catch (err: any) {
      addToast(
        'Email Failed',
        err?.response?.data?.message || err?.message || 'Unable to send welcome credentials email.',
        'error'
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(loginUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  return (
    <div
      onClick={onClose}
      style={{ paddingTop: 'calc(var(--sat, env(safe-area-inset-top, 0px)) + 0.75rem)' }}
      className="fixed inset-0 z-[270] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto overflow-x-hidden font-mono text-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#0a0d16] border border-cyan-500/40 rounded-2xl sm:rounded-3xl p-4 sm:p-6 space-y-4 shadow-2xl my-auto max-h-[92vh] overflow-y-auto overflow-x-hidden min-w-0"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
              {target.isFreshlyCreated ? <CheckCircle2 className="w-5 h-5" /> : <Mail className="w-5 h-5" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold font-display text-white break-words">
                {target.isFreshlyCreated ? 'Account Ready — Send Login Details' : 'Send Portal Login Credentials'}
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 break-words">
                Dispatches a branded welcome email from <span className="text-cyan-300 font-bold">noreply@zenemoo.in</span> to <strong className="text-white">{target.name}</strong>.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSend} className="space-y-4">
          {/* Summary Pills */}
          <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold">
                From: noreply@zenemoo.in
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-purple-500/15 border border-purple-500/30 text-purple-300 text-[10px] font-bold uppercase">
                Role: {target.role.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-white/5">
              <div className="min-w-0">
                <span className="text-[10px] text-slate-500 uppercase block">Portal Login URL Included</span>
                <span className="text-cyan-300 font-bold text-[11px] break-all">{loginUrl}</span>
              </div>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-[10px] font-bold flex items-center gap-1 shrink-0 cursor-pointer self-start sm:self-center"
              >
                {copiedLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>

            {!isAdminMode && target.employeeId && (
              <div className="pt-1 border-t border-white/5 flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Employee ID:</span>
                <strong className="text-emerald-300">{target.employeeId}</strong>
              </div>
            )}
          </div>

          {/* Recipient & Optional Password */}
          <div className={`grid gap-3 ${!isAdminMode ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            <div>
              <label className="block text-slate-300 font-bold mb-1">Recipient Email *</label>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="recipient@company.com"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-white focus:outline-none focus:border-cyan-400"
              />
            </div>

            {!isAdminMode && (
              <div>
                <label className="block text-slate-300 font-bold mb-1">Password Shown in Email</label>
                <input
                  type="text"
                  value={tempPassword}
                  onChange={(e) => setTempPassword(e.target.value)}
                  placeholder="Team@123"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/[0.04] border border-white/10 text-cyan-300 font-bold focus:outline-none focus:border-cyan-400"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-slate-300 font-bold mb-1">
              Optional Welcome Note <span className="text-slate-500 font-normal">(appears inside the email)</span>
            </label>
            <textarea
              rows={2}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder={
                isAdminMode
                  ? 'e.g. Welcome to the Zenemoo Admin team! Click Forgot Password to set your password or use Google Sign-In.'
                  : 'e.g. Welcome aboard! Please log in and update your temporary password.'
              }
              className="w-full px-3.5 py-2 rounded-xl bg-white/[0.04] border border-white/10 text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
            />
          </div>

          {isAdminMode && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-200 text-[11px] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                Admin welcome emails never expose raw passwords — they provide the direct Admin Portal URL plus Google Sign-In &amp; <strong>Forgot Password (Email/Telegram OTP)</strong> setup instructions.
              </span>
            </div>
          )}

          {/* Toggle Live Email Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => (showPreview ? setShowPreview(false) : loadPreview())}
                disabled={isLoadingPreview}
                className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-cyan-300 border border-white/10 text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isLoadingPreview ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : showPreview ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                <span>{showPreview ? 'Hide Email Preview' : 'Preview Formatted Email UI'}</span>
              </button>
              {previewSubject && showPreview && (
                <span className="text-[10px] text-slate-400 truncate max-w-[260px]" title={previewSubject}>
                  Subj: {previewSubject}
                </span>
              )}
            </div>

            {showPreview && previewHtml && (
              <div className="rounded-2xl border border-white/15 overflow-hidden bg-[#060b17]">
                <iframe
                  title="Welcome Email Preview"
                  srcDoc={previewHtml}
                  sandbox=""
                  className="w-full h-[360px] border-0 bg-[#060b17]"
                />
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2.5 pt-3 border-t border-white/10">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 font-bold cursor-pointer disabled:opacity-50"
            >
              {target.isFreshlyCreated ? 'Skip for Now' : 'Close'}
            </button>
            <button
              type="submit"
              disabled={isSending}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-black font-bold flex items-center justify-center gap-2 shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-50"
            >
              {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{isSending ? 'Sending via noreply@zenemoo.in...' : 'Send Welcome & Login Email'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Search,
  Users,
  UserCheck,
  ShieldCheck,
  RefreshCw,
  Check,
  AlertCircle,
  Briefcase,
} from 'lucide-react';
import { OpportunityProgram } from '../lib/opportunityStore';
import { opportunityApi, userManagementApi } from '../services/api';

interface PortalUserOption {
  id: string;
  team_member_id?: string;
  name: string;
  email: string;
  employee_id?: string;
  designation?: string;
  department?: string;
  role: string;
  status: string;
  image_url?: string;
}

interface AssignProjectMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  opportunity: OpportunityProgram | null;
  onSaved?: (opportunityId: string, assignedUserIds: string[]) => void;
  showToast?: (title: string, message?: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const AssignProjectMembersModal: React.FC<AssignProjectMembersModalProps> = ({
  isOpen,
  onClose,
  opportunity,
  onSaved,
  showToast,
}) => {
  const [users, setUsers] = useState<PortalUserOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'hr' | 'team'>('all');
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !opportunity?.id) return;

    let cancelled = false;
    const loadData = async () => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const [usersRes, assignRes] = await Promise.all([
          userManagementApi.getUsers(),
          opportunityApi.getAssignments(opportunity.id),
        ]);

        if (cancelled) return;

        const rawUsers = Array.isArray(usersRes.data?.data) ? usersRes.data.data : [];
        const normalizedUsers: PortalUserOption[] = rawUsers
          .filter((u: any) => u && u.id)
          .map((u: any) => ({
            id: String(u.id),
            team_member_id: u.team_member_id ? String(u.team_member_id) : undefined,
            name: String(u.name || u.email || 'Team Member').trim(),
            email: String(u.email || '').trim(),
            employee_id: u.employee_id ? String(u.employee_id) : undefined,
            designation: u.designation ? String(u.designation) : undefined,
            department: u.department ? String(u.department) : undefined,
            role: String(u.role || 'team_member').toLowerCase(),
            status: String(u.status || 'active').toLowerCase(),
            image_url: u.image_url,
          }));

        setUsers(normalizedUsers);

        const assignedList = Array.isArray(assignRes.data?.assigned_user_ids)
          ? assignRes.data.assigned_user_ids.map(String)
          : Array.isArray(opportunity.assigned_user_ids)
          ? opportunity.assigned_user_ids.map(String)
          : [];
        setSelectedIds(assignedList);
      } catch (err: any) {
        if (!cancelled) {
          setLoadError(err?.response?.data?.error || err?.message || 'Failed to load team & HR accounts');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [isOpen, opportunity?.id]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return users.filter((u) => {
      const isHr = u.role === 'hr';
      if (roleFilter === 'hr' && !isHr) return false;
      if (roleFilter === 'team' && isHr) return false;

      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.employee_id || '').toLowerCase().includes(q) ||
        (u.designation || '').toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, searchQuery, roleFilter]);

  const toggleUser = (userId: string) => {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAllVisible = () => {
    const visibleIds = filteredUsers.map((u) => u.id);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  const handleClearAll = () => {
    setSelectedIds([]);
  };

  const handleSave = async () => {
    if (!opportunity?.id) return;
    setIsSaving(true);
    setLoadError(null);
    try {
      const res = await opportunityApi.updateAssignments(opportunity.id, selectedIds);
      const savedIds = Array.isArray(res.data?.assigned_user_ids)
        ? res.data.assigned_user_ids.map(String)
        : selectedIds;

      if (onSaved) onSaved(opportunity.id, savedIds);
      if (showToast) {
        showToast(
          'Project Access Updated',
          `${savedIds.length} member${savedIds.length === 1 ? '' : 's'} assigned to "${opportunity.title}" (Opportunities & Talent Referrals).`,
          'success'
        );
      }
      onClose();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Failed to save project assignments.';
      setLoadError(msg);
      if (showToast) showToast('Assignment Failed', msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen || !opportunity || typeof document === 'undefined') return null;

  const formatRoleLabel = (role: string) => {
    const r = role.toLowerCase();
    if (r === 'hr') return 'HR Portal';
    if (r === 'team_member' || r === 'team') return 'Team Member';
    return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#0b101d] border border-cyan-500/30 rounded-3xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 sm:px-6 sm:py-5 border-b border-white/10 bg-gradient-to-r from-cyan-950/50 via-[#0d1323] to-purple-950/50 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-[11px] font-mono font-bold text-cyan-400 uppercase tracking-wider">
              <Users className="w-3.5 h-3.5" />
              <span>Assign Project Management &amp; Referrals</span>
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white truncate flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="truncate">{opportunity.title}</span>
            </h3>
            <p className="text-[11px] font-mono text-slate-400">
              {opportunity.partner_name}
              {(opportunity.project_code || opportunity.public_id) && (
                <span className="ml-2 px-1.5 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
                  {opportunity.project_code || opportunity.public_id}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Info Banner */}
        <div className="px-5 pt-4 sm:px-6 shrink-0 space-y-3">
          <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-[11px] sm:text-xs text-cyan-200 flex items-start gap-2.5 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <span>
              Selected Team Members &amp; HR users will manage <strong>only their assigned project(s)</strong> across both{' '}
              <strong>Program Opportunities</strong> (applications, edits, exports, sheet sync) and{' '}
              <strong>Talent Referrals</strong> inside their portal. Unassigned projects stay completely hidden.
            </span>
          </div>

          {loadError && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span className="break-words">{loadError}</span>
            </div>
          )}

          {/* Search & Role Filters */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, ID, role, email..."
                className="w-full bg-[#060913] border border-white/10 focus:border-cyan-400 rounded-xl pl-10 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#060913] border border-white/10 shrink-0">
              {(['all', 'hr', 'team'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setRoleFilter(tab)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer ${
                    roleFilter === tab
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab === 'hr' ? 'HR' : 'Team'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>
              Selected: <strong className="text-cyan-300">{selectedIds.length}</strong> of {users.length} portal user(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllVisible}
                disabled={filteredUsers.length === 0}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-cyan-500/20 text-cyan-300 border border-white/10 cursor-pointer disabled:opacity-40"
              >
                Select All
              </button>
              <button
                type="button"
                onClick={handleClearAll}
                disabled={selectedIds.length === 0}
                className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-red-500/20 text-slate-300 hover:text-red-300 border border-white/10 cursor-pointer disabled:opacity-40"
              >
                Clear
              </button>
            </div>
          </div>
        </div>

        {/* User List */}
        <div className="p-5 sm:px-6 overflow-y-auto flex-1 space-y-2">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400 text-xs font-mono">
              <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
              <span>Loading Team &amp; HR portal accounts...</span>
            </div>
          ) : users.length === 0 ? (
            <div className="py-10 text-center rounded-2xl border border-white/10 bg-white/[0.02] px-4 space-y-2">
              <Users className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm font-bold text-white">No Portal Login Accounts Found</p>
              <p className="text-xs font-mono text-slate-400">
                Create Team or HR login credentials in User Access &amp; RBAC first so they can log in and manage assigned projects.
              </p>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-slate-400">
              No portal members match "{searchQuery}".
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredUsers.map((u) => {
                const isSelected = selectedIds.includes(u.id);
                const isInactive = u.status !== 'active';
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleUser(u.id)}
                    className={`p-3 rounded-2xl border text-left transition-all flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'bg-cyan-500/15 border-cyan-400/60 shadow-lg shadow-cyan-500/10'
                        : 'bg-[#070b14] border-white/10 hover:border-white/25 hover:bg-white/[0.03]'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                        isSelected
                          ? 'bg-cyan-500 border-cyan-400 text-slate-950'
                          : 'bg-white/5 border-white/20 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-white truncate">{u.name}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase shrink-0 ${
                            u.role === 'hr'
                              ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                              : 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                          }`}
                        >
                          {formatRoleLabel(u.role)}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-slate-400 truncate" title={u.email}>
                        {u.email}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap text-[10px] font-mono">
                        {u.employee_id && (
                          <span className="text-slate-400">{u.employee_id}</span>
                        )}
                        {u.designation && (
                          <span className="text-slate-500 truncate">• {u.designation}</span>
                        )}
                        {isInactive && (
                          <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30">
                            {u.status}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 sm:px-6 border-t border-white/10 bg-[#080c17] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>One project can be assigned to multiple members; one member can manage multiple projects.</span>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-xs font-mono font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isLoading || isSaving}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-purple-500 hover:from-cyan-400 hover:to-purple-400 text-white text-xs font-mono font-bold shadow-lg shadow-cyan-500/20 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Assignment ({selectedIds.length})</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

import bcrypt from 'bcryptjs';
import { supabaseService } from '../services/supabaseService.js';
import { supabase } from '../config/supabase.js';
import { invalidateUserRoleCache } from '../middleware/rbacMiddleware.js';
import { sendMailViaBrevo, validateEmail } from '../services/emailService.js';
import {
  generateWelcomeCredentialsEmailHtml,
  formatPortalRoleLabel,
} from '../services/welcomeCredentialsEmailTemplate.js';
import { parseAllowedSendersList, resolveCallerSenderPermissions } from '../utils/senderAccessHelper.js';

// Fallback in-memory user account cache if DB table is pending creation
export const memoryUserAccounts = [];

/**
 * 1. GET /api/users/search-roster
 * Search existing Team Roster by name, employee_id, or email
 */
export const searchRosterForAccess = async (req, res, next) => {
  try {
    const query = (req.query.q || '').trim().toLowerCase();
    
    let roster = await supabaseService.selectAll('team', 'name', true);
    if (!Array.isArray(roster)) roster = [];

    // Fetch existing user accounts to mark unlinked status
    let userAccounts = [];
    try {
      userAccounts = await supabaseService.selectAll('user_accounts');
    } catch (e) {
      userAccounts = memoryUserAccounts;
    }
    if (!Array.isArray(userAccounts)) userAccounts = memoryUserAccounts;

    const existingTeamMemberIds = new Set(userAccounts.map((u) => u.team_member_id).filter(Boolean));

    // Filter matching team members
    const filtered = roster.filter((m) => {
      if (!query) return true;
      const name = (m.name || '').toLowerCase();
      const empId = (m.employee_id || m.id || '').toLowerCase();
      const email = (m.email || '').toLowerCase();
      const desig = (m.designation || '').toLowerCase();
      return name.includes(query) || empId.includes(query) || email.includes(query) || desig.includes(query);
    });

    const formatted = filtered.map((member) => ({
      id: member.id,
      position: member.position,
      name: member.name || 'Team Member',
      employee_id: member.employee_id || (member.id ? `ZNM-${member.id.substring(0, 5).toUpperCase()}` : `EMP-${String(member.position).padStart(3, '0')}`),
      email: member.email || '',
      designation: member.designation || 'Specialist',
      department: member.department || 'Engineering',
      badge: member.badge || 'Specialist',
      image_url: member.image_url || '/assets/executive.png',
      joining_date: member.joining_date || '',
      has_access: existingTeamMemberIds.has(member.id),
    }));

    res.json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 2. POST /api/users/grant-access
 * Grant portal access to an existing Team Roster member
 */
export const grantUserAccess = async (req, res, next) => {
  try {
    const {
      team_member_id,
      role = 'team_member',
      password = 'Team@123',
      status = 'active',
      email_access = false,
      notification_access = true,
      allowed_senders = '',
    } = req.body;

    if (!team_member_id) {
      return res.status(400).json({
        success: false,
        message: 'Please select an existing employee from the Team Roster.',
      });
    }

    // Verify Team Roster record exists
    const teamMember = await supabaseService.selectById('team', team_member_id);
    if (!teamMember) {
      return res.status(404).json({
        success: false,
        message: 'Selected team member record not found in Team Roster.',
      });
    }

    const empId = teamMember.employee_id || (teamMember.id ? `ZNM-${teamMember.id.substring(0, 5).toUpperCase()}` : `EMP-${String(teamMember.position).padStart(3, '0')}`);
    const email = (teamMember.email || req.body.email || `${teamMember.name.toLowerCase().replace(/\s+/g, '.')}@zenemoo.in`).trim().toLowerCase();
    const passwordHash = await bcrypt.hash(password || 'Team@123', 10);

    const allowedSendersStr = email_access
      ? Array.isArray(allowed_senders)
        ? allowed_senders.join(',')
        : String(allowed_senders || '')
      : '';

    const payload = {
      team_member_id: teamMember.id,
      email,
      password_hash: passwordHash,
      role: role.toLowerCase(),
      status: status.toLowerCase(),
      email_access: Boolean(email_access),
      notification_access: Boolean(notification_access),
      allowed_senders: allowedSendersStr,
      password_changed: false,
      temporary_password: true,
      updated_at: new Date().toISOString(),
    };

    let userRecord = null;
    let existingAccount = null;

    try {
      const allAccounts = await supabaseService.selectAll('user_accounts');
      if (Array.isArray(allAccounts)) {
        // Strict Single-Source matching: Each team member ID gets exactly one user account
        existingAccount = allAccounts.find((u) => u.team_member_id === teamMember.id);
      }
    } catch (e) {}

    if (existingAccount) {
      // Update existing access for THIS team member
      try {
        userRecord = await supabaseService.update('user_accounts', existingAccount.id, payload);
      } catch (dbErr) {
        if (dbErr.message?.includes('temporary_password') || dbErr.message?.includes('allowed_senders') || dbErr.message?.includes('PGRST204')) {
          delete payload.temporary_password;
          if (dbErr.message?.includes('allowed_senders')) delete payload.allowed_senders;
          try {
            userRecord = await supabaseService.update('user_accounts', existingAccount.id, payload);
          } catch (_) {
            userRecord = { ...existingAccount, ...payload };
          }
        } else {
          userRecord = { ...existingAccount, ...payload };
        }
      }
    } else {
      // Create new access account for THIS team member
      payload.created_at = new Date().toISOString();
      try {
        userRecord = await supabaseService.insert('user_accounts', payload);
      } catch (dbErr) {
        if (dbErr.message?.includes('temporary_password') || dbErr.message?.includes('allowed_senders') || dbErr.message?.includes('PGRST204')) {
          delete payload.temporary_password;
          if (dbErr.message?.includes('allowed_senders')) delete payload.allowed_senders;
          try {
            userRecord = await supabaseService.insert('user_accounts', payload);
          } catch (retryErr) {
            console.warn('Supabase user_accounts insert note:', retryErr.message);
            payload.id = `user_${Date.now()}`;
            payload.email = email;
            memoryUserAccounts.push(payload);
            userRecord = payload;
          }
        } else {
          console.warn('Supabase user_accounts insert note:', dbErr.message);
          payload.id = `user_${Date.now()}`;
          payload.email = email;
          memoryUserAccounts.push(payload);
          userRecord = payload;
        }
      }
    }

    res.status(201).json({
      success: true,
      message: `Portal access successfully granted for ${teamMember.name} (${role.toUpperCase()}).`,
      user: {
        id: userRecord?.id || `user_${Date.now()}`,
        team_member_id: teamMember.id,
        name: teamMember.name,
        email,
        employee_id: teamMember.employee_id || (teamMember.id ? `ZNM-${teamMember.id.substring(0, 5).toUpperCase()}` : `EMP-${String(teamMember.position).padStart(3, '0')}`),
        designation: teamMember.designation,
        department: teamMember.department,
        image_url: teamMember.image_url,
        role,
        status,
        email_access,
        notification_access,
        allowed_senders: userRecord?.allowed_senders ?? allowedSendersStr,
        password_changed: false,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 3. GET /api/users
 * Admin list all user accounts merged with Team Roster data
 */
export const getUsers = async (req, res, next) => {
  try {
    let dbAccounts = [];
    try {
      dbAccounts = await supabaseService.selectAll('user_accounts', 'created_at', false);
    } catch (e) {
      dbAccounts = memoryUserAccounts;
    }
    if (!Array.isArray(dbAccounts)) dbAccounts = memoryUserAccounts;

    // Combine DB accounts and memory accounts deduplicated strictly by team_member_id
    const combinedAccounts = [...dbAccounts, ...memoryUserAccounts];
    const seenTeamIds = new Set();
    const uniqueAccounts = [];
    for (const acc of combinedAccounts) {
      const key = acc.team_member_id || acc.id;
      if (key && !seenTeamIds.has(key)) {
        seenTeamIds.add(key);
        uniqueAccounts.push(acc);
      }
    }

    let roster = await supabaseService.selectAll('team', 'position', true);
    if (!Array.isArray(roster)) roster = [];

    const rosterMap = new Map(roster.map((m) => [m.id, m]));

    const merged = uniqueAccounts.map((account) => {
      const member = rosterMap.get(account.team_member_id) || {};
      const realEmail = member.email || account.email || '';
      return {
        id: account.id,
        team_member_id: account.team_member_id,
        email: realEmail, // Always exact real email from Team Roster
        role: account.role || 'team_member',
        status: account.status || 'active',
        email_access: Boolean(account.email_access),
        notification_access: Boolean(account.notification_access),
        allowed_senders: account.allowed_senders || '',
        last_login: account.last_login,
        password_changed: Boolean(account.password_changed),
        created_at: account.created_at,
        // Single Source of Truth fields from Team Roster
        name: member.name || 'Admin User',
        employee_id: member.employee_id || (member.id ? `ZNM-${member.id.substring(0, 5).toUpperCase()}` : `EMP-${String(member.position || 1).padStart(3, '0')}`),
        designation: member.designation || 'Specialist',
        department: member.department || 'Engineering',
        badge: member.badge || 'Specialist',
        skills: member.skills || [],
        bio: member.bio || '',
        image_url: member.image_url || '/assets/executive.png',
        joining_date: member.joining_date || '',
      };
    });

    res.json({
      success: true,
      count: merged.length,
      data: merged,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 4. PUT /api/users/:id
 * Admin updates role, status, email_access, notification_access, allowed_senders
 */
export const updateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role, status, email_access, notification_access, allowed_senders } = req.body;

    const payload = {
      updated_at: new Date().toISOString(),
    };
    if (role !== undefined) payload.role = role.toLowerCase();
    if (status !== undefined) payload.status = status.toLowerCase();
    if (email_access !== undefined) payload.email_access = Boolean(email_access);
    if (notification_access !== undefined) payload.notification_access = Boolean(notification_access);
    if (allowed_senders !== undefined) payload.allowed_senders = Array.isArray(allowed_senders) ? allowed_senders.join(', ') : String(allowed_senders);

    let updatedRecord = null;
    try {
      updatedRecord = await supabaseService.update('user_accounts', id, payload);
    } catch (e) {
      if (e.message?.includes('PGRST204') || e.message?.includes('column')) {
        delete payload.allowed_senders;
        try {
          updatedRecord = await supabaseService.update('user_accounts', id, payload);
        } catch (_) {}
      }
      const idx = memoryUserAccounts.findIndex((u) => u.id === id);
      if (idx !== -1) {
        memoryUserAccounts[idx] = { ...memoryUserAccounts[idx], ...payload };
        updatedRecord = memoryUserAccounts[idx];
      }
    }

    // Invalidate in-memory RBAC role cache for instant permission synchronization
    invalidateUserRoleCache(id);

    res.json({
      success: true,
      message: 'User account permissions updated successfully.',
      data: updatedRecord || payload,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 5. POST /api/users/:id/reset-password
 * Admin resets user's password to default Team@123 (or custom password)
 */
export const resetUserPassword = async (req, res, next) => {
  try {
    const { id } = req.params;
    const newPassword = req.body.newPassword || 'Team@123';

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const payload = {
      password_hash: passwordHash,
      password_changed: false,
      temporary_password: true,
      updated_at: new Date().toISOString(),
    };

    try {
      await supabaseService.update('user_accounts', id, payload);
    } catch (e) {
      if (e.message?.includes('temporary_password') || e.message?.includes('PGRST204')) {
        delete payload.temporary_password;
        try {
          await supabaseService.update('user_accounts', id, payload);
        } catch (_) {}
      }
      const idx = memoryUserAccounts.findIndex((u) => u.id === id);
      if (idx !== -1) {
        memoryUserAccounts[idx] = { ...memoryUserAccounts[idx], ...payload };
      }
    }

    res.json({
      success: true,
      message: `Password reset successfully. Default password is '${newPassword}'. User will be prompted to change password on next login.`,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 6. DELETE /api/users/:id
 * Admin revokes portal access (Removes login account ONLY, leaves Team Roster intact!)
 */
export const deleteUserAccess = async (req, res, next) => {
  try {
    const { id } = req.params;

    try {
      await supabaseService.delete('user_accounts', id);
    } catch (e) {
      const idx = memoryUserAccounts.findIndex((u) => u.id === id);
      if (idx !== -1) memoryUserAccounts.splice(idx, 1);
    }

    // Invalidate in-memory RBAC role cache immediately upon revocation
    invalidateUserRoleCache(id);

    res.json({
      success: true,
      message: 'Portal access revoked successfully. The employee record remains in the Team Roster.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 7. POST /api/users/:id/send-credentials-email
 * Send (or preview) a professional Welcome & Login Credentials email from noreply@zenemoo.in for Team/HR portal users
 */
export const sendUserCredentialsEmail = async (req, res, next) => {
  try {
    const permissions = await resolveCallerSenderPermissions(req);
    if (!permissions.isFullAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Access Denied: Only Super Admin or Administrator can send login credential emails.',
      });
    }

    const { id } = req.params;
    const {
      temporaryPassword = '',
      recipientEmail = '',
      customNote = '',
      previewOnly = false,
    } = req.body || {};

    let account = null;
    if (supabase) {
      try {
        const { data } = await supabase.from('user_accounts').select('*').eq('id', id).maybeSingle();
        if (data) account = data;
      } catch (_) {}
    }
    if (!account) {
      account = memoryUserAccounts.find((u) => String(u.id) === String(id)) || null;
    }

    if (!account) {
      return res.status(404).json({
        success: false,
        message: 'User access account not found.',
      });
    }

    let member = null;
    if (account.team_member_id) {
      try {
        member = await supabaseService.selectById('team', account.team_member_id);
      } catch (_) {}
    }

    const targetEmail = String(recipientEmail || member?.email || account.email || '').trim().toLowerCase();
    if (!targetEmail || !validateEmail(targetEmail)) {
      return res.status(400).json({
        success: false,
        message: 'A valid recipient email address is required to send login details.',
      });
    }

    const cleanRole = String(account.role || 'team_member').toLowerCase().trim();
    const isHr = cleanRole === 'hr';
    const portalType = isHr ? 'hr' : 'team';
    const loginUrl = isHr ? 'https://www.zenemoo.in/hr-login' : 'https://www.zenemoo.in/team-login';
    const roleLabel = formatPortalRoleLabel(cleanRole);
    const displayName = member?.name || targetEmail.split('@')[0];
    const employeeId =
      member?.employee_id ||
      (member?.id
        ? `ZNM-${member.id.substring(0, 5).toUpperCase()}`
        : account.team_member_id
        ? `ZNM-${String(account.team_member_id).substring(0, 5).toUpperCase()}`
        : `EMP-${String(member?.position || 1).padStart(3, '0')}`);

    const assignedSenders = account.email_access ? parseAllowedSendersList(account.allowed_senders) : [];
    const subject = `Welcome to Zenemoo — Your ${isHr ? 'HR Portal' : 'Team Portal'} Login Details (${employeeId})`;

    const html = generateWelcomeCredentialsEmailHtml({
      portalType,
      name: displayName,
      email: targetEmail,
      roleLabel,
      loginUrl,
      employeeId,
      temporaryPassword: String(temporaryPassword || '').trim() || 'Use your current password (or contact Admin to reset)',
      assignedSenders,
      customNote,
    });

    if (previewOnly) {
      return res.json({
        success: true,
        preview: {
          from: 'noreply@zenemoo.in',
          to: targetEmail,
          subject,
          html,
          loginUrl,
          employeeId,
          roleLabel,
          portalType,
          name: displayName,
        },
      });
    }

    const sendResult = await sendMailViaBrevo({
      sender: 'Zenemoo Security & Onboarding <noreply@zenemoo.in>',
      recipients: [targetEmail],
      subject,
      html,
    });

    return res.json({
      success: true,
      message: `Welcome & login credentials sent to ${targetEmail} from noreply@zenemoo.in.`,
      messageId: sendResult?.messageId || null,
      sentTo: targetEmail,
    });
  } catch (err) {
    next(err);
  }
};

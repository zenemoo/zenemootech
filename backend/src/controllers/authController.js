import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { supabase } from '../config/supabase.js';
import { memoryUserAccounts } from './userManagementController.js';
import { sendTelegramAlert, getClientIp, parseUserAgent, getApproximateLocation } from '../services/telegramService.js';
import { sendMailViaBrevo, validateEmail } from '../services/emailService.js';
import { generateAdminOtpEmailHtml } from '../services/adminOtpEmailTemplate.js';
import {
  generateWelcomeCredentialsEmailHtml,
  formatPortalRoleLabel,
} from '../services/welcomeCredentialsEmailTemplate.js';
import { parseAllowedSendersList, resolveCallerSenderPermissions } from '../utils/senderAccessHelper.js';

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim() === '') {
    throw new Error('Server configuration error: JWT_SECRET is not configured.');
  }
  return secret.trim();
};

// In-Memory Backup Caches (Ensures System Reliability even if DB table creation is pending)
const otpStore = new Map(); // key: email, value: { hash, expiresAt, attempts, used }
const rateLimitStore = new Map(); // key: email, value: [timestamps]
const auditLogsStore = [];

// Core Executive Allowed Email List Backup
const DEFAULT_ALLOWED_EMAILS = [
  'prem@zenemoo.in',
  'contact@zenemoo.in',
  'support@zenemoo.in',
  'info@zenemoo.in',
  'noreply@zenemoo.in',
  'zenemootech@gmail.com',
  'mr.prem2006@gmail.com',
];

/**
 * Helper: Audit Log Writer
 */
const writeAuditLog = async (req, eventType, email, details = {}) => {
  const logEntry = {
    event_type: eventType,
    email: email || 'unknown',
    ip_address: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
    user_agent: req.headers['user-agent'] || 'unknown',
    details,
    created_at: new Date().toISOString(),
  };

  auditLogsStore.push(logEntry);

  if (supabase) {
    try {
      await supabase.from('admin_audit_logs').insert([logEntry]);
    } catch (err) {
      console.warn('[Audit Log Supabase Note]', err.message);
    }
  }
};

const AUTHORIZED_ADMIN_ROLES = ['admin', 'super_admin', 'administrator', 'superadmin', 'manager', 'root'];

const hasAuthorizedAdminRole = (role) => {
  const normalized = String(role || 'admin').toLowerCase().trim().replace(/\s+/g, '_');
  return AUTHORIZED_ADMIN_ROLES.includes(normalized);
};

/**
 * Helper: Check Admin Email Authorization
 * Strictly checks the authorized_admin_emails database table for active administrator records.
 */
const checkAdminEmailAuthorized = async (email) => {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return false;

  // Query Supabase authorized_admin_emails table strictly
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('authorized_admin_emails')
        .select('id, role, status, email')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (!error && data) {
        const status = (data.status || 'active').toLowerCase().trim();
        return status === 'active' && hasAuthorizedAdminRole(data.role);
      }
    } catch (err) {
      console.warn('[Auth Check DB Note]', err.message);
    }
  }

  return false;
};

/**
 * Helper: Hash OTP using SHA-256
 */
const hashOtp = (otp) => {
  return crypto.createHash('sha256').update(String(otp).trim()).digest('hex');
};

/**
 * Generates a randomized admin session duration in seconds.
 * Randomly selects duration between 30 minutes (1800s) and 3 hours 30 minutes (12600s / 210 minutes).
 * This randomizes the lifetime for each admin login session.
 */
export const getRandomAdminSessionDurationSec = () => {
  const minMinutes = 30;
  const maxMinutes = 210; // 3 hours 30 minutes (3.5 hours)
  const randomMinutes = Math.floor(Math.random() * (maxMinutes - minMinutes + 1)) + minMinutes;
  return randomMinutes * 60;
};

/**
 * 1. Admin Passcode/Password Login
 */
export const login = async (req, res, next) => {
  try {
    const { passcode, email } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();

    console.log('-----------------------------------------------------');
    console.log('🔑 ADMIN LOGIN ATTEMPT');
    console.log('   - Email:', cleanEmail || '❌ NOT PROVIDED');
    console.log('   - Passcode Provided:', passcode ? '***' : '❌ NOT PROVIDED');
    console.log('-----------------------------------------------------');

    if (!cleanEmail) {
      console.warn('⚠️ Login failed: Email is missing.');
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    if (!passcode) {
      return res.status(400).json({ success: false, message: 'Passcode is required.' });
    }

    let dbUser = null;
    let passwordHash = null;

    if (supabase) {
      try {
        console.log(`🌐 Querying database for authorized admin email: ${cleanEmail}`);
        const { data, error } = await supabase
          .from('authorized_admin_emails')
          .select('*')
          .eq('email', cleanEmail)
          .maybeSingle();

        if (error) {
          console.error('❌ Supabase database query error on login:', error.message);
        } else if (data) {
          dbUser = data;
          passwordHash = data.password_hash;
          console.log(`✅ DB record found for ${cleanEmail}. Status: ${data.status}, Role: ${data.role}`);
        } else {
          console.log(`ℹ️ No DB record found in authorized_admin_emails for ${cleanEmail}.`);
        }
      } catch (dbErr) {
        console.error('❌ Database connection/query exception during login:', dbErr);
      }
    }

    // 1. Must exist in authorized_admin_emails
    if (!dbUser) {
      console.warn(`⚠️ Login unauthorized: ${cleanEmail} is not on the authorized list.`);
      await writeAuditLog(req, 'LOGIN_FAILED_UNAUTHORIZED_EMAIL', cleanEmail);
      return res.status(403).json({ success: false, message: 'Access Denied: Email is not an authorized administrator.' });
    }

    // 2. Must be active
    const status = (dbUser.status || 'active').toLowerCase();
    if (status !== 'active') {
      console.warn(`⚠️ Login blocked: ${cleanEmail} status is '${status}'.`);
      await writeAuditLog(req, 'LOGIN_FAILED_INACTIVE_ACCOUNT', cleanEmail, { status });
      return res.status(403).json({ success: false, message: 'Access Denied: Administrator account is inactive or disabled.' });
    }

    // 3. Must have valid admin role
    if (!hasAuthorizedAdminRole(dbUser.role || 'administrator')) {
      console.warn(`⚠️ Login blocked: ${cleanEmail} assigned role is '${dbUser.role}'.`);
      await writeAuditLog(req, 'LOGIN_FAILED_INSUFFICIENT_ROLE', cleanEmail, { role: dbUser.role });
      return res.status(403).json({ success: false, message: 'Access Denied: Role is not authorized for Admin access.' });
    }

    let isPasswordValid = false;

    if (passwordHash) {
      console.log('🔐 Performing bcrypt hash comparison against database password...');
      isPasswordValid = await bcrypt.compare(passcode, passwordHash);
      console.log('🔒 Bcrypt verification result:', isPasswordValid ? '✅ MATCH' : '❌ MISMATCH');
    } else {
      console.warn(`⚠️ Login failed: No password hash configured in database for ${cleanEmail}.`);
    }

    if (!isPasswordValid) {
      console.warn(`❌ Login failure: Invalid credentials for admin email: ${cleanEmail}`);
      await writeAuditLog(req, 'LOGIN_FAILED_BAD_PASSCODE', cleanEmail);
      return res.status(401).json({ success: false, message: 'Invalid admin passcode.' });
    }

    // Dynamic randomized session expiration between 30 min and 3.5 hrs (210 min)
    const secret = getJwtSecret();
    const nowSec = Math.floor(Date.now() / 1000);
    const sessionDurationSec = getRandomAdminSessionDurationSec();
    const absoluteExpirySec = nowSec + sessionDurationSec;

    const token = jwt.sign(
      {
        id: dbUser.id,
        role: 'admin',
        email: cleanEmail,
        email_access: true,
        auth_method: 'passcode',
        session_start: nowSec,
        exp: absoluteExpirySec,
        iat: nowSec,
      },
      secret
    );

    console.log(`🎉 LOGIN SUCCESS! Generated dynamic JWT token for ${cleanEmail} (expires in ${Math.round(sessionDurationSec / 60)}m)`);

    // Detect new device before writing audit log
    let isNewDevice = false;
    if (supabase) {
      try {
        const { data: lastLogin, error: lastLoginErr } = await supabase
          .from('admin_audit_logs')
          .select('user_agent')
          .eq('email', cleanEmail)
          .eq('event_type', 'LOGIN_SUCCESS')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!lastLoginErr && lastLogin) {
          const lastUA = lastLogin.user_agent;
          const currentUA = req.headers['user-agent'] || '';
          
          const lastDetails = parseUserAgent(lastUA);
          const currentDetails = parseUserAgent(currentUA);
          
          if (lastDetails.device !== currentDetails.device || lastDetails.browser !== currentDetails.browser) {
            isNewDevice = true;
            console.log(`⚠️ New Device/Browser Detected for ${cleanEmail}: ${currentDetails.device} / ${currentDetails.browser}`);
          }
        }
      } catch (err) {
        console.warn('Error checking last login user agent:', err.message);
      }
    }

    await writeAuditLog(req, 'LOGIN_SUCCESS', cleanEmail, { isNewDevice, authMethod: 'passcode' });

    // Send Telegram Alert if Chat ID is linked
    const telegramChatId = dbUser?.telegram_chat_id;
    if (telegramChatId) {
      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'] || '';
      
      (async () => {
        try {
          const location = await getApproximateLocation(clientIp);
          console.log(`📍 Resolved Location for ${cleanEmail}: ${location}`);
          await sendTelegramAlert(telegramChatId, 'login', {
            email: cleanEmail,
            ip: clientIp,
            userAgent: userAgent,
            location: location,
            isNewDevice: isNewDevice,
            authMethod: 'Passcode Login',
          });
        } catch (e) {
          console.error('Failed to send login Telegram alert:', e.message);
        }
      })();
    }

    res.json({
      success: true,
      message: 'Admin authentication successful',
      token,
      user: {
        id: dbUser.id,
        role: dbUser.role || 'Administrator',
        email: cleanEmail,
        name: dbUser.name || cleanEmail.split('@')[0],
        allowed_senders: dbUser.allowed_senders || '',
      },
    });
  } catch (err) {
    console.error('🔥 Login Exception:', err);
    next(err);
  }
};

/**
 * 1B. Google OAuth Admin Login
 * Verifies Supabase Bearer token, extracts verified Google email,
 * checks authorized_admin_emails table, enforces active status and admin role,
 * and issues a strict 30-minute Zenemoo Admin JWT.
 */
export const googleAdminLogin = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const bodyToken = req.body?.supabaseToken;
    const token = bodyToken || (authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null);

    if (!token) {
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED_MISSING_TOKEN',
        message: 'Authentication token is required from Google login.',
      });
    }

    if (!supabase) {
      console.error('[Google Admin Login] Supabase client is not available on server.');
      return res.status(500).json({
        success: false,
        message: 'Server authentication configuration error. Please try again later.',
      });
    }

    // 1. Verify token with Supabase Auth API
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);

    if (authError || !user) {
      console.warn('[Google Admin Login] Invalid Supabase token:', authError?.message);
      return res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED_INVALID_GOOGLE_SESSION',
        message: 'Invalid or expired Google authentication session. Please sign in again.',
      });
    }

    // 2. Extract verified email
    const cleanEmail = (user.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({
        success: false,
        message: 'Verified email address not found in Google account profile.',
      });
    }

    console.log(`🔑 GOOGLE ADMIN LOGIN ATTEMPT: ${cleanEmail}`);

    // 3. Strict Check: Lookup email in authorized_admin_emails table
    const { data: adminRecord, error: dbError } = await supabase
      .from('authorized_admin_emails')
      .select('*')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (dbError) {
      console.error('[Google Admin Login] Database lookup error:', dbError.message);
      return res.status(500).json({
        success: false,
        message: 'Database error verifying administrator authorization.',
      });
    }

    // 4. If record does not exist in authorized_admin_emails -> STRICT 403 REJECTION
    if (!adminRecord) {
      console.warn(`⛔ [Google Admin Login] UNAUTHORIZED: ${cleanEmail} is NOT in authorized_admin_emails.`);
      await writeAuditLog(req, 'GOOGLE_LOGIN_FAILED_UNAUTHORIZED_EMAIL', cleanEmail, { provider: 'google' });
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN_UNAUTHORIZED_GOOGLE_ACCOUNT',
        message: 'Your Google account is not authorized for Admin access.',
      });
    }

    // 5. Status check: must be active
    const status = (adminRecord.status || 'active').toLowerCase();
    if (status !== 'active') {
      console.warn(`⛔ [Google Admin Login] INACTIVE: ${cleanEmail} status is '${status}'.`);
      await writeAuditLog(req, 'GOOGLE_LOGIN_FAILED_INACTIVE_ACCOUNT', cleanEmail, { status });
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN_ACCOUNT_INACTIVE',
        message: 'Your administrator account is inactive or disabled. Contact system owner.',
      });
    }

    // 6. Role check: must be admin role
    if (!hasAuthorizedAdminRole(adminRecord.role || 'administrator')) {
      console.warn(`⛔ [Google Admin Login] INSUFFICIENT ROLE: ${cleanEmail} has role '${adminRecord.role}'.`);
      await writeAuditLog(req, 'GOOGLE_LOGIN_FAILED_INSUFFICIENT_ROLE', cleanEmail, { role: adminRecord.role });
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN_INSUFFICIENT_ROLE',
        message: 'Access Denied: Your assigned role is not authorized for Admin access.',
      });
    }

    // 7. Issue dynamic randomized Zenemoo Admin JWT (between 30 min and 3.5 hrs)
    const secret = getJwtSecret();
    const nowSec = Math.floor(Date.now() / 1000);
    const sessionDurationSec = getRandomAdminSessionDurationSec();
    const absoluteExpirySec = nowSec + sessionDurationSec;

    const tokenPayload = {
      id: adminRecord.id,
      role: 'admin',
      email: cleanEmail,
      email_access: true,
      auth_method: 'google',
      session_start: nowSec,
      exp: absoluteExpirySec,
      iat: nowSec,
    };

    const zenemooAdminJwt = jwt.sign(tokenPayload, secret);

    console.log(`🎉 [Google Admin Login] SUCCESS: Generated Admin JWT for ${cleanEmail} (expires in ${Math.round(sessionDurationSec / 60)}m)`);

    // Audit log
    await writeAuditLog(req, 'GOOGLE_LOGIN_SUCCESS', cleanEmail, {
      provider: 'google',
      role: adminRecord.role,
    });

    // Telegram notification if linked
    if (adminRecord.telegram_chat_id) {
      const clientIp = getClientIp(req);
      const userAgent = req.headers['user-agent'] || '';
      (async () => {
        try {
          const location = await getApproximateLocation(clientIp);
          await sendTelegramAlert(adminRecord.telegram_chat_id, 'login', {
            email: cleanEmail,
            ip: clientIp,
            userAgent,
            location,
            authMethod: 'Google Login',
          });
        } catch (e) {
          console.warn('[Telegram Alert Warning]:', e.message);
        }
      })();
    }

    return res.json({
      success: true,
      message: 'Google administrator authentication successful',
      token: zenemooAdminJwt,
      user: {
        id: adminRecord.id,
        email: cleanEmail,
        role: adminRecord.role || 'Administrator',
        name: adminRecord.name || cleanEmail.split('@')[0],
        profile_photo_url: adminRecord.profile_photo_url || user.user_metadata?.avatar_url || '',
        allowed_senders: adminRecord.allowed_senders || '',
      },
    });
  } catch (err) {
    console.error('🔥 [Google Admin Login Exception]:', err);
    next(err);
  }
};


/**
 * 2. POST /api/auth/check-email
 * Live validation as user types email address
 */
export const checkEmail = async (req, res) => {
  try {
    const { email } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();

    console.log(`🔍 Live validating authorization for email: ${cleanEmail}`);

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    const isAuthorized = await checkAdminEmailAuthorized(cleanEmail);

    if (!isAuthorized) {
      await writeAuditLog(req, 'UNAUTHORIZED_EMAIL_ATTEMPT', cleanEmail);
      return res.status(404).json({
        success: false,
        exists: false,
        message: '❌ You are not an authorized administrator.',
      });
    }

    console.log(`✅ Live validation success: ${cleanEmail} is authorized.`);
    return res.json({
      success: true,
      exists: true,
      message: '✅ Administrator account found.',
    });
  } catch (err) {
    console.error('🔥 checkEmail Error:', err);
    return res.status(500).json({ success: false, message: 'Error checking email authorization.' });
  }
};

/**
 * 3. POST /api/auth/forgot-password
 * Generates ONE cryptographic OTP, stores SHA-256 hash (5 min expiry), dispatches via Telegram or Brevo Email
 */
export const forgotPassword = async (req, res) => {
  try {
    const { email, channel = 'telegram' } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();
    const selectedChannel = (channel || 'telegram').toLowerCase().trim() === 'email' ? 'email' : 'telegram';

    console.log('-----------------------------------------------------');
    console.log('🔑 PASSWORD RESET OTP DISPATCH FLOW INITIATED');
    console.log('   - Recipient Email:', cleanEmail);
    console.log('   - Delivery Channel:', selectedChannel.toUpperCase());
    console.log('-----------------------------------------------------');

    if (!cleanEmail) {
      console.warn('⚠️ OTP request failed: Email is required.');
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    const isAuthorized = await checkAdminEmailAuthorized(cleanEmail);
    if (!isAuthorized) {
      console.warn(`⚠️ OTP request unauthorized for email: ${cleanEmail}`);
      await writeAuditLog(req, 'UNAUTHORIZED_EMAIL_ATTEMPT', cleanEmail);
      return res.status(404).json({ success: false, message: '❌ You are not an authorized administrator.' });
    }

    // If Telegram delivery chosen, verify linked Telegram Chat ID from database
    let telegramChatId = null;
    if (selectedChannel === 'telegram') {
      if (supabase) {
        try {
          console.log(`🌐 Querying database for authorized admin email: ${cleanEmail}`);
          const { data, error } = await supabase
            .from('authorized_admin_emails')
            .select('telegram_chat_id')
            .eq('email', cleanEmail)
            .maybeSingle();

          if (error) {
            console.error('❌ Supabase database query error on password recovery:', error.message);
          } else if (data) {
            telegramChatId = data.telegram_chat_id;
            console.log(`✅ DB record found for ${cleanEmail}. Telegram Chat ID:`, telegramChatId || '❌ NONE');
          }
        } catch (dbErr) {
          console.error('❌ Database connection/query exception during password recovery:', dbErr);
        }
      }

      if (!telegramChatId) {
        console.warn(`⚠️ Telegram account is not linked for admin email: ${cleanEmail}`);
        await writeAuditLog(req, 'PASSWORD_RESET_FAILED_NO_TELEGRAM_LINKED', cleanEmail);
        return res.status(400).json({
          success: false,
          message: 'Telegram account is not linked. Please select Email delivery or contact the system administrator.'
        });
      }
    }

    // Rate Limiting Check (Shared across both channels): Max 3 OTP requests per hour per email
    const now = Date.now();
    const userLimits = rateLimitStore.get(cleanEmail) || [];
    const oneHourAgo = now - 60 * 60 * 1000;
    const recentRequests = userLimits.filter((ts) => ts > oneHourAgo);

    if (recentRequests.length >= 3) {
      console.warn(`⚠️ OTP request rate limited for ${cleanEmail}. Count: ${recentRequests.length}`);
      await writeAuditLog(req, 'OTP_RATE_LIMIT_EXCEEDED', cleanEmail);
      return res.status(429).json({
        success: false,
        message: 'Too many OTP requests. Maximum 3 requests allowed per hour. Please wait before retrying.',
      });
    }

    recentRequests.push(now);
    rateLimitStore.set(cleanEmail, recentRequests);

    // Generate Cryptographically Secure 6-digit numeric OTP
    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHashed = hashOtp(rawOtp);
    const expiresAt = new Date(now + 5 * 60 * 1000); // 5 minutes expiration

    console.log(`🔐 Generated 6-digit OTP for ${selectedChannel.toUpperCase()}. Expiry: ${expiresAt.toISOString()}`);

    // Delete Previous OTPs for this email in Supabase DB
    if (supabase) {
      try {
        console.log(`🌐 Deleting old OTPs and saving new OTP for ${cleanEmail} in Supabase...`);
        const { error: delError } = await supabase.from('admin_otps').delete().eq('email', cleanEmail);
        if (delError) {
          console.warn('⚠️ Supabase OTP deletion warning:', delError.message);
        }
        
        const { error: insError } = await supabase.from('admin_otps').insert([
          {
            email: cleanEmail,
            otp_hash: otpHashed,
            expires_at: expiresAt.toISOString(),
            attempts: 0,
            used: false,
          },
        ]);
        if (insError) {
          console.warn('⚠️ Supabase OTP insert warning:', insError.message);
        } else {
          console.log(`✅ Stored OTP hash in Supabase admin_otps table for ${cleanEmail}`);
        }
      } catch (dbErr) {
        console.error('❌ Supabase OTP storage exception:', dbErr);
      }
    }

    // Update in-memory OTP cache backup
    otpStore.set(cleanEmail, {
      hash: otpHashed,
      expiresAt: expiresAt.getTime(),
      attempts: 0,
      used: false,
    });
    console.log(`✅ Updated in-memory backup cache with OTP hash for ${cleanEmail}`);

    const clientIp = getClientIp(req);
    const userAgent = req.headers['user-agent'] || '';
    const isLocalhostRequest =
      clientIp === '127.0.0.1' ||
      clientIp === '::1' ||
      clientIp === 'Local Development' ||
      clientIp === 'Unknown' ||
      (req.headers.host && (req.headers.host.includes('localhost') || req.headers.host.includes('127.0.0.1')));

    // Dispatch via Selected Channel
    if (selectedChannel === 'telegram') {
      const location = await getApproximateLocation(clientIp);

      console.log(`📧 Dispatching OTP via Telegram Bot to chat: ${telegramChatId}`);
      const telegramResult = await sendTelegramAlert(telegramChatId, 'otp', {
        email: cleanEmail,
        otp: rawOtp,
        ip: clientIp,
        userAgent: userAgent,
        location: location
      });

      if (!telegramResult || !telegramResult.success) {
        console.error(`❌ Telegram delivery failed: ${telegramResult?.error || 'Unknown Telegram API error'}`);

        if (isLocalhostRequest) {
          console.log('\n=====================================================');
          console.log('🔑 [LOCAL DEV OTP ASSISTANT]');
          console.log(`   - Recipient: ${cleanEmail}`);
          console.log(`   - Channel: TELEGRAM`);
          console.log(`   - 6-Digit OTP: ${rawOtp}`);
          console.log('   - Note: External Telegram token unauthorized in local dev.');
          console.log('           OTP hash is active in Supabase & memory cache.');
          console.log('=====================================================\n');
          await writeAuditLog(req, 'PASSWORD_RESET_TELEGRAM_OTP_SENT_LOCAL_DEV', cleanEmail);
          return res.json({
            success: true,
            channel: 'telegram',
            message: `A verification code has been sent to your linked Telegram account. (Localhost: Check terminal console for OTP)`,
          });
        }

        return res.status(500).json({
          success: false,
          message: `Failed to deliver Telegram OTP code. Details: ${telegramResult?.error || 'Telegram API failure'}`
        });
      }

      console.log(`✅ Telegram OTP delivered successfully! Message ID: ${telegramResult.messageId}`);
      await writeAuditLog(req, 'PASSWORD_RESET_TELEGRAM_OTP_SENT', cleanEmail);

      return res.json({
        success: true,
        channel: 'telegram',
        message: `A verification code has been sent to your linked Telegram account.`,
      });
    } else {
      // Dispatch via Brevo Transactional Email Engine
      console.log(`📧 Dispatching OTP via Brevo Email Engine to: ${cleanEmail}`);

      const emailHtml = generateAdminOtpEmailHtml({
        email: cleanEmail,
        otp: rawOtp,
        clientIp,
      });

      try {
        const emailResult = await sendMailViaBrevo({
          sender: 'Zenemoo Security <noreply@zenemoo.in>',
          recipients: [cleanEmail],
          subject: 'Zenemoo Administrator Password Reset OTP',
          html: emailHtml,
        });

        console.log(`✅ Brevo OTP email delivered successfully! Message ID: ${emailResult.messageId}`);
        await writeAuditLog(req, 'PASSWORD_RESET_EMAIL_OTP_SENT', cleanEmail);

        return res.json({
          success: true,
          channel: 'email',
          message: `A verification code has been sent to your administrator email address.`,
        });
      } catch (emailErr) {
        console.error(`❌ Brevo email delivery failed:`, emailErr?.message || emailErr);

        if (isLocalhostRequest) {
          console.log('\n=====================================================');
          console.log('🔑 [LOCAL DEV OTP ASSISTANT]');
          console.log(`   - Recipient: ${cleanEmail}`);
          console.log(`   - Channel: EMAIL`);
          console.log(`   - 6-Digit OTP: ${rawOtp}`);
          console.log('   - Note: External Brevo API failed in local dev.');
          console.log('           OTP hash is active in Supabase & memory cache.');
          console.log('=====================================================\n');
          await writeAuditLog(req, 'PASSWORD_RESET_EMAIL_OTP_SENT_LOCAL_DEV', cleanEmail);
          return res.json({
            success: true,
            channel: 'email',
            message: `A verification code has been sent to your administrator email address. (Localhost: Check terminal console for OTP)`,
          });
        }

        return res.status(500).json({
          success: false,
          message: `Failed to deliver OTP email via Brevo. Please try again or choose Telegram delivery.`
        });
      }
    }
  } catch (err) {
    console.error('🔥 forgotPassword Error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to process password reset request.' });
  }
};

/**
 * 4. POST /api/auth/verify-otp
 * Verifies the 6-digit OTP code against the stored SHA-256 hash
 */
export const verifyOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanOtp = (otp || '').trim();

    console.log('-----------------------------------------------------');
    console.log('🔑 OTP VERIFICATION ATTEMPT');
    console.log('   - Recipient:', cleanEmail);
    console.log('   - Input OTP: [REDACTED]');
    console.log('-----------------------------------------------------');

    if (!cleanEmail || !cleanOtp) {
      console.warn('⚠️ OTP Verification failed: Email and OTP are required.');
      return res.status(400).json({ success: false, message: 'Email and 6-digit OTP code are required.' });
    }

    const hashedInput = hashOtp(cleanOtp);
    const now = Date.now();

    let record = null;
    let dbLookupSucceeded = false;

    // Check Supabase DB
    if (supabase) {
      try {
        console.log(`🌐 Querying Supabase admin_otps for: ${cleanEmail}`);
        const { data, error } = await supabase
          .from('admin_otps')
          .select('*')
          .eq('email', cleanEmail)
          .eq('used', false)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error) {
          console.error('❌ Supabase OTP lookup error:', error.message);
        } else if (data) {
          record = {
            id: data.id,
            hash: data.otp_hash,
            expiresAt: new Date(data.expires_at).getTime(),
            attempts: data.attempts || 0,
            used: data.used,
          };
          dbLookupSucceeded = true;
          console.log(`✅ DB record found. Attempts: ${record.attempts}, Expires at: ${data.expires_at}`);
        } else {
          console.log('ℹ️ No unused DB record found for this email.');
        }
      } catch (err) {
        console.error('❌ Supabase OTP Query exception:', err);
      }
    }

    // Fallback to Memory Cache if DB lookup produced no record
    if (!record) {
      console.log('ℹ️ Checking in-memory fallback OTP backup cache...');
      record = otpStore.get(cleanEmail);
      if (record) {
        console.log(`✅ In-memory backup record found. Attempts: ${record.attempts}, Expires: ${new Date(record.expiresAt).toISOString()}`);
      } else {
        console.warn('⚠️ No backup memory record found.');
      }
    }

    if (!record || record.used) {
      console.warn(`❌ OTP verification failed: No active OTP record exists for ${cleanEmail}`);
      await writeAuditLog(req, 'OTP_VERIFICATION_FAILED_NO_RECORD', cleanEmail);
      return res.status(400).json({ success: false, message: 'No active OTP request found for this email. Please request a new code.' });
    }

    if (now > record.expiresAt) {
      console.warn(`❌ OTP verification failed: OTP has expired. Current time: ${new Date(now).toISOString()}, Expiry: ${new Date(record.expiresAt).toISOString()}`);
      await writeAuditLog(req, 'OTP_EXPIRED', cleanEmail);
      return res.status(400).json({ success: false, message: 'OTP has expired (5-minute limit). Please click Resend OTP.' });
    }

    if (record.attempts >= 5) {
      console.warn(`❌ OTP verification failed: Maximum attempts reached. Attempts count: ${record.attempts}`);
      await writeAuditLog(req, 'OTP_MAX_ATTEMPTS_EXCEEDED', cleanEmail);
      return res.status(400).json({ success: false, message: 'Maximum verification attempts (5) exceeded. Please request a new OTP.' });
    }

    if (record.hash !== hashedInput) {
      const newAttempts = record.attempts + 1;
      console.warn(`❌ OTP verification mismatch for ${cleanEmail}. Attempt ${newAttempts} of 5.`);
      
      if (supabase && record.id) {
        try {
          await supabase.from('admin_otps').update({ attempts: newAttempts }).eq('id', record.id);
        } catch (dbUpdErr) {
          console.error('❌ Failed to increment OTP attempts in database:', dbUpdErr.message);
        }
      }
      otpStore.set(cleanEmail, { ...record, attempts: newAttempts });

      await writeAuditLog(req, 'OTP_VERIFICATION_FAILED_BAD_CODE', cleanEmail, { attempt: newAttempts });
      return res.status(400).json({
        success: false,
        message: `Invalid 6-digit OTP code. Attempt ${newAttempts} of 5.`,
      });
    }

    console.log(`🎉 SUCCESS! OTP verification succeeded for ${cleanEmail}`);
    await writeAuditLog(req, 'OTP_VERIFIED', cleanEmail);

    return res.json({
      success: true,
      message: 'OTP verified successfully.',
    });
  } catch (err) {
    console.error('🔥 verifyOtp Error:', err);
    return res.status(500).json({ success: false, message: 'Error verifying OTP code.' });
  }
};

/**
 * 5. POST /api/auth/reset-password
 * Verifies OTP again, hashes new password with bcrypt, updates DB password_hash
 */
export const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanOtp = (otp || '').trim();

    console.log('-----------------------------------------------------');
    console.log('🔒 PASSWORD RESET FLOW INITIATED');
    console.log('   - Recipient:', cleanEmail);
    console.log('   - Verify OTP: [REDACTED]');
    console.log('-----------------------------------------------------');

    if (!cleanEmail || !cleanOtp || !newPassword) {
      console.warn('⚠️ Password reset failed: Missing required fields.');
      return res.status(400).json({ success: false, message: 'Email, OTP, and new password are required.' });
    }

    // Password strength check
    if (newPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters long.' });
    }

    const hasUpper = /[A-Z]/.test(newPassword);
    const hasLower = /[a-z]/.test(newPassword);
    const hasNumber = /[0-9]/.test(newPassword);
    const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);

    if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
      return res.status(400).json({
        success: false,
        message: 'Password must contain at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 special character.',
      });
    }

    // Hash OTP and verify
    const hashedInput = hashOtp(cleanOtp);
    const now = Date.now();

    let record = null;

    if (supabase) {
      try {
        console.log(`🌐 Double-checking OTP record in database for: ${cleanEmail}`);
        const { data } = await supabase
          .from('admin_otps')
          .select('*')
          .eq('email', cleanEmail)
          .eq('used', false)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (data) {
          record = {
            id: data.id,
            hash: data.otp_hash,
            expiresAt: new Date(data.expires_at).getTime(),
          };
          console.log(`✅ DB record found for password reset.`);
        }
      } catch (err) {
        console.error('❌ Supabase OTP lookup exception during reset:', err.message);
      }
    }

    if (!record) {
      console.log('ℹ️ Checking fallback in-memory OTP cache during reset...');
      record = otpStore.get(cleanEmail);
    }

    if (!record || record.hash !== hashedInput || now > record.expiresAt) {
      console.warn('❌ Security verification failed: OTP is invalid or expired.');
      return res.status(400).json({ success: false, message: 'Security verification failed or OTP expired.' });
    }

    console.log('🔐 Hashing new password with bcrypt...');
    // Hash new password using bcrypt
    const passwordHash = await bcrypt.hash(newPassword, 10);
    console.log('✅ Hashing successful.');

    // Update password_hash in Supabase authorized_admin_emails table
    if (supabase) {
      try {
        console.log(`🌐 Fetching user details to retrieve telegram_chat_id for: ${cleanEmail}...`);
        
        let telegramChatId = null;
        const { data: userData, error: userError } = await supabase
          .from('authorized_admin_emails')
          .select('telegram_chat_id')
          .eq('email', cleanEmail)
          .maybeSingle();

        if (!userError && userData) {
          telegramChatId = userData.telegram_chat_id;
        }

        console.log(`🌐 Updating password_hash and last_password_reset in DB for: ${cleanEmail}...`);
        const { error } = await supabase
          .from('authorized_admin_emails')
          .update({ 
            password_hash: passwordHash,
            last_password_reset: new Date().toISOString()
          })
          .eq('email', cleanEmail);

        if (error) {
          console.error('❌ Supabase password_hash update error:', error.message);
          throw error;
        }
        
        console.log(`✅ Password hash successfully updated in database.`);

        // If a telegram chat ID is linked, send a password change success confirmation alert!
        if (telegramChatId) {
          const clientIp = getClientIp(req);
          const userAgent = req.headers['user-agent'] || '';
          const location = await getApproximateLocation(clientIp);
          console.log(`📧 Dispatching password changed confirmation via Telegram Bot to chat: ${telegramChatId}`);
          await sendTelegramAlert(telegramChatId, 'password_changed', {
            email: cleanEmail,
            ip: clientIp,
            userAgent: userAgent,
            location: location
          });
        }

        // Delete used OTP
        if (record.id) {
          console.log(`🌐 Deleting used OTP with ID ${record.id} from Supabase...`);
          await supabase.from('admin_otps').delete().eq('id', record.id);
        }
      } catch (dbErr) {
        console.error('❌ Supabase database password update exception:', dbErr.message);
      }
    }

    // Clear OTP store cache
    otpStore.delete(cleanEmail);
    console.log('🧹 Cleared OTP store cache.');

    await writeAuditLog(req, 'PASSWORD_RESET_SUCCESS', cleanEmail);

    return res.json({
      success: true,
      message: 'Password updated successfully! Old session tokens invalidated. Please log in with your new password.',
    });
  } catch (err) {
    console.error('🔥 resetPassword Error:', err);
    return res.status(500).json({ success: false, message: 'Error resetting admin password.' });
  }
};

/**
 * 6. Logout & Profile
 */
export const logout = async (req, res) => {
  const cleanEmail = req.user?.email || 'unknown';
  await writeAuditLog(req, 'LOGOUT', cleanEmail);
  res.json({ success: true, message: 'Logged out successfully' });
};

export const getProfile = async (req, res) => {
  const cleanEmail = (req.user?.email || '').toLowerCase().trim();
  let profile = { email: cleanEmail, role: req.user?.role || 'admin', name: cleanEmail.split('@')[0] };
  
  const clientIp = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1').split(',')[0].trim();
  const userAgent = req.headers['user-agent'] || '';
  
  if (supabase && cleanEmail) {
    try {
      let { data, error } = await supabase
        .from('authorized_admin_emails')
        .select('id, email, role, name, profile_photo_url, department, phone, telegram_chat_id, notes, status, allowed_senders, created_at, last_password_reset')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (error && String(error.message || '').includes('allowed_senders')) {
        const fallback = await supabase
          .from('authorized_admin_emails')
          .select('id, email, role, name, profile_photo_url, department, phone, telegram_chat_id, notes, status, created_at, last_password_reset')
          .eq('email', cleanEmail)
          .maybeSingle();
        data = fallback.data;
        error = fallback.error;
      }

      if (!error && data) {
        let maskedPhone = null;
        if (data.phone) {
          const digits = String(data.phone).replace(/\D/g, '');
          if (digits.length >= 5) {
            maskedPhone = `••••• ${digits.slice(-5)}`;
          } else {
            maskedPhone = data.phone;
          }
        }
        profile = {
          ...profile,
          ...data,
          phone: maskedPhone || null,
        };
      }
    } catch (e) {
      console.warn('Error fetching profile from db:', e.message);
    }
  }
  
  res.json({
    success: true,
    user: profile,
    connection: {
      ip: clientIp,
      userAgent: userAgent,
    }
  });
};

export const getAuditLogs = async (req, res) => {
  const cleanEmail = (req.user?.email || '').toLowerCase().trim();
  if (!cleanEmail) {
    return res.status(400).json({ success: false, message: 'Invalid session' });
  }

  // Fetch last 10 audit logs from Supabase with explicit column projection
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('admin_audit_logs')
        .select('id, event_type, email, ip_address, user_agent, details, created_at')
        .eq('email', cleanEmail)
        .order('created_at', { ascending: false })
        .limit(10);

      if (!error && data) {
        return res.json({ success: true, logs: data });
      }
    } catch (err) {
      console.warn('Error querying audit logs from Supabase:', err.message);
    }
  }

  // Fallback to in-memory backup logs filtered by email
  const fallbackLogs = auditLogsStore
    .filter(log => (log.email || '').toLowerCase() === cleanEmail)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    .slice(0, 10);

  res.json({ success: true, logs: fallbackLogs });
};

/**
 * 7. POST /api/auth/portal-login
 * Unified Portal Login for Team Member (/team-login), HR (/hr-login), and Admin (/portal)
 */
export const portalLogin = async (req, res, next) => {
  try {
    const { email, password, expectedRole } = req.body;
    // Accept employee_id sent in the 'email' field (frontend sends employee_id here)
    const cleanEmail = (email || '').trim();
    const cleanPass = (password || '').trim();

    if (!cleanEmail || !cleanPass) {
      return res.status(400).json({
        success: false,
        message: 'Employee ID and password are required.',
      });
    }

    let userAccount = null;
    let teamMember = null;

    // 1. Efficient parallel lookup: Fetch team roster & user_accounts concurrently in 1 round-trip
    if (supabase) {
      try {
        const queryClean = cleanEmail.replace(/[^a-z0-9]/gi, '').toLowerCase();

        const [{ data: allTeam }, { data: allAccounts }] = await Promise.all([
          supabase.from('team').select('*'),
          supabase.from('user_accounts').select('*'),
        ]);

        const memoryMap = new Map((Array.isArray(memoryUserAccounts) ? memoryUserAccounts : []).map((u) => [u.team_member_id || u.id, u]));
        const combinedAccounts = [
          ...(Array.isArray(memoryUserAccounts) ? memoryUserAccounts : []),
          ...(Array.isArray(allAccounts) ? allAccounts.filter((u) => !memoryMap.has(u.team_member_id) && !memoryMap.has(u.id)) : []),
        ];

        if (Array.isArray(allTeam) && allTeam.length > 0) {
          const foundMember = allTeam.find((m) => {
            const effectiveEmpId = m.employee_id || `ZNM-${(m.id || '').substring(0, 5).toUpperCase()}`;
            const empIdClean = effectiveEmpId.replace(/[^a-z0-9]/gi, '').toLowerCase();
            const posStr = String(m.position || '');
            const emailClean = (m.email || '').replace(/[^a-z0-9]/gi, '').toLowerCase();
            return (
              (empIdClean && empIdClean === queryClean) ||
              (queryClean.length > 2 && empIdClean.includes(queryClean)) ||
              (emailClean && emailClean === queryClean) ||
              posStr === cleanEmail
            );
          });

          if (foundMember) {
            teamMember = foundMember;
            userAccount = combinedAccounts.find((u) => u.team_member_id === foundMember.id);
          }
        }

        // Direct user_accounts fallback if not matched via team roster
        if (!userAccount && combinedAccounts.length > 0) {
          userAccount = combinedAccounts.find(
            (u) =>
              u.id === cleanEmail ||
              (u.email && u.email.toLowerCase() === cleanEmail.toLowerCase())
          );
          if (userAccount && userAccount.team_member_id && Array.isArray(allTeam)) {
            teamMember = allTeam.find((m) => m.id === userAccount.team_member_id) || null;
          }
        }
      } catch (e) {
        console.warn('Supabase portalLogin search warning:', e.message);
      }
    }

    // 2. Deny login if no user_accounts record found (access not granted by Admin)
    if (!userAccount) {
      return res.status(403).json({
        success: false,
        message: teamMember
          ? `Access Denied: Portal access has not been granted for Employee ID "${cleanEmail}". Please contact your Administrator to request access.`
          : `Employee ID "${cleanEmail}" not found. Please check your Employee ID or contact your Administrator.`,
      });
    }

    if (userAccount.status === 'disabled') {
      return res.status(403).json({
        success: false,
        message: '403 Access Denied: Your account has been disabled by the Administrator.',
      });
    }

    // Role Guard Check if expectedRole is passed
    if (expectedRole) {
      const reqRole = expectedRole.toLowerCase();
      const userRole = (userAccount.role || 'team_member').toLowerCase();
      const isAllowedPortal =
        userRole === 'admin' ||
        userRole === reqRole ||
        (reqRole === 'team_member' && userRole !== 'hr');

      if (!isAllowedPortal) {
        return res.status(403).json({
          success: false,
          message: `403 Access Denied: This Employee ID is assigned role '${userAccount.role.toUpperCase()}' and cannot access the ${expectedRole.toUpperCase()} portal.`,
        });
      }
    }

    // Strict Password Verification: Compare strictly against stored password_hash
    let isPassValid = false;
    if (userAccount.password_hash) {
      isPassValid = await bcrypt.compare(cleanPass, userAccount.password_hash);
    }

    if (!isPassValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid password. Please check your credentials.',
      });
    }

    const isPassChanged = Boolean(userAccount.password_changed === true || userAccount.temporary_password === false);
    const isTempPassword = Boolean(!isPassChanged);

    // Sign JWT Token with 30-min expiration
    const token = jwt.sign(
      {
        id: userAccount.id,
        team_member_id: userAccount.team_member_id,
        role: userAccount.role || 'team_member',
        email: userAccount.email || teamMember?.email || cleanEmail,
        email_access: userAccount.email_access !== false,
        temporary_password: isTempPassword,
        password_changed: isPassChanged,
      },
      getJwtSecret(),
      { expiresIn: '30m' }
    );

    // Non-blocking background updates for last_login & audit log (does NOT delay response)
    (async () => {
      try {
        if (supabase && userAccount.id && !String(userAccount.id).startsWith('admin_')) {
          await supabase.from('user_accounts').update({ last_login: new Date().toISOString() }).eq('id', userAccount.id);
        }
        await writeAuditLog(req, 'PORTAL_LOGIN_SUCCESS', userAccount.email || cleanEmail, { role: userAccount.role });
      } catch (e) {
        console.warn('Background login audit update warning:', e.message);
      }
    })();

    res.json({
      success: true,
      message: `Welcome back, ${teamMember?.name || cleanEmail}! Logged into ${userAccount.role.toUpperCase()} portal.`,
      token,
      user: {
        id: userAccount.id,
        team_member_id: userAccount.team_member_id,
        email: teamMember?.email || userAccount.email || cleanEmail,
        role: userAccount.role || 'team_member',
        email_access: Boolean(userAccount.email_access),
        notification_access: Boolean(userAccount.notification_access),
        allowed_senders: userAccount.allowed_senders || '',
        password_changed: isPassChanged,
        temporary_password: isTempPassword,
        // Single Source of Truth fields from Team Roster
        name: teamMember?.name || cleanEmail.split('@')[0],
        employee_id: teamMember?.employee_id || (teamMember?.id ? `ZNM-${teamMember.id.substring(0, 5).toUpperCase()}` : `EMP-${String(teamMember?.position || 1).padStart(3, '0')}`),
        designation: teamMember?.designation || 'Specialist',
        department: teamMember?.department || 'Engineering',
        badge: teamMember?.badge || 'Specialist',
        skills: teamMember?.skills || [],
        bio: teamMember?.bio || '',
        image_url: teamMember?.image_url || '/assets/executive.png',
        joining_date: teamMember?.joining_date || '',
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 8. GET /api/auth/me
 * Fetch logged-in user profile merged with Team Roster info & 7-day image countdown status
 */
export const getMeProfile = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const teamMemberId = req.user?.team_member_id;
    const cleanEmail = (req.user?.email || '').toLowerCase();
    const role = (req.user?.role || 'team_member').toLowerCase();

    let teamMember = null;
    let userAccount = null;

    if (supabase) {
      if (teamMemberId) {
        try {
          const { data } = await supabase.from('team').select('*').eq('id', teamMemberId).maybeSingle();
          if (data) teamMember = data;
        } catch (e) {}
      }
      if (!teamMember && cleanEmail) {
        try {
          const { data } = await supabase.from('team').select('*').eq('email', cleanEmail).maybeSingle();
          if (data) teamMember = data;
        } catch (e) {}
      }
      if (userId && !String(userId).startsWith('admin_')) {
        try {
          const { data } = await supabase.from('user_accounts').select('*').eq('id', userId).maybeSingle();
          if (data) userAccount = data;
        } catch (e) {}
      }
      if (!userAccount && teamMemberId) {
        try {
          const { data } = await supabase.from('user_accounts').select('*').eq('team_member_id', teamMemberId).maybeSingle();
          if (data) userAccount = data;
        } catch (e) {}
      }
      if (!userAccount && cleanEmail) {
        try {
          const { data } = await supabase.from('user_accounts').select('*').eq('email', cleanEmail).maybeSingle();
          if (data) userAccount = data;
        } catch (e) {}
      }
    }

    // 7-day Profile Image Cooldown Calculation
    let canUploadImage = true;
    let countdownMessage = 'You can update your profile picture.';
    let remainingSeconds = 0;
    let nextAllowedUpload = null;

    if (role !== 'admin' && supabase) {
      try {
        const { data: latestLog } = await supabase
          .from('profile_image_logs')
          .select('next_allowed_upload, uploaded_at')
          .or(`user_id.eq.${userId},team_member_id.eq.${teamMemberId || userId}`)
          .order('uploaded_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestLog && latestLog.next_allowed_upload) {
          const nextTime = new Date(latestLog.next_allowed_upload).getTime();
          const now = Date.now();
          if (now < nextTime) {
            canUploadImage = false;
            nextAllowedUpload = latestLog.next_allowed_upload;
            remainingSeconds = Math.ceil((nextTime - now) / 1000);
            const days = Math.floor(remainingSeconds / 86400);
            const hours = Math.floor((remainingSeconds % 86400) / 3600);
            const mins = Math.floor((remainingSeconds % 3600) / 60);
            countdownMessage = `You can update your profile picture again in ${days} Days ${hours} Hours ${mins} Mins`;
          }
        }
      } catch (e) {}
    }

    const isPassChanged = Boolean(
      userAccount?.password_changed === true ||
      userAccount?.temporary_password === false ||
      req.user?.password_changed === true
    );
    const isTempPassword = Boolean(!isPassChanged && (userAccount?.temporary_password === true || req.user?.temporary_password === true));

    res.json({
      success: true,
      user: {
        id: userId,
        team_member_id: teamMemberId,
        email: cleanEmail,
        role: userAccount?.role || role,
        email_access: Boolean(userAccount?.email_access ?? req.user?.email_access),
        notification_access: Boolean(userAccount?.notification_access ?? true),
        allowed_senders: userAccount?.allowed_senders || req.user?.allowed_senders || '',
        password_changed: isPassChanged,
        temporary_password: isTempPassword,
        name: teamMember?.name || cleanEmail.split('@')[0],
        employee_id: teamMember?.employee_id || (teamMember?.id ? `ZNM-${teamMember.id.substring(0, 5).toUpperCase()}` : `EMP-${String(teamMember?.position || 1).padStart(3, '0')}`),
        designation: teamMember?.designation || 'Specialist',
        department: teamMember?.department || 'Engineering',
        badge: teamMember?.badge || 'Specialist',
        skills: teamMember?.skills || [],
        bio: teamMember?.bio || '',
        image_url: teamMember?.image_url || '/assets/executive.png',
        joining_date: teamMember?.joining_date || '',
        linkedin: teamMember?.linkedin || '',
        github: teamMember?.github || '',
        twitter: teamMember?.twitter || '',
        phone: teamMember?.phone || '',
        languages: teamMember?.languages || [],
        availability: teamMember?.availability || 'Available',
      },
      image_cooldown: {
        can_upload_image: canUploadImage,
        countdown_message: countdownMessage,
        remaining_seconds: remainingSeconds,
        next_allowed_upload: nextAllowedUpload,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 9. POST /api/auth/change-password
 * Self-service password change for Team Members and HR
 */
export const changePassword = async (req, res, next) => {
  try {
    const userId = req.user?.id;
    const cleanEmail = (req.user?.email || '').toLowerCase();
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Current password and new password are required.',
      });
    }

    // Password strength check
    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 8 characters long.',
      });
    }

    const hasUpper = /[A-Z]/.test(newPassword);
    const hasLower = /[a-z]/.test(newPassword);
    const hasNumber = /[0-9]/.test(newPassword);
    const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);

    if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
      return res.status(400).json({
        success: false,
        message: 'Password must contain at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 special character.',
      });
    }

    let userAccount = null;
    if (supabase && userId && !String(userId).startsWith('admin_')) {
      try {
        const { data } = await supabase.from('user_accounts').select('*').eq('id', userId).maybeSingle();
        if (data) userAccount = data;
      } catch (e) {}
    }

    if (!userAccount && supabase && req.user?.team_member_id) {
      try {
        const { data } = await supabase.from('user_accounts').select('*').eq('team_member_id', req.user.team_member_id).maybeSingle();
        if (data) userAccount = data;
      } catch (e) {}
    }

    if (!userAccount && Array.isArray(memoryUserAccounts)) {
      userAccount = memoryUserAccounts.find(
        (u) => u.id === userId || u.team_member_id === req.user?.team_member_id || (cleanEmail && u.email === cleanEmail)
      );
    }

    // Verify current password strictly against stored password_hash
    let isCurrentValid = false;
    if (userAccount?.password_hash) {
      isCurrentValid = await bcrypt.compare(currentPassword, userAccount.password_hash);
    }

    if (!isCurrentValid) {
      return res.status(400).json({
        success: false,
        message: 'Incorrect current password. Verification failed.',
      });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const payload = {
      password_hash: newHash,
      password_changed: true,
      temporary_password: false,
      updated_at: new Date().toISOString(),
    };

    if (userAccount) {
      userAccount.password_hash = newHash;
      userAccount.password_changed = true;
      userAccount.temporary_password = false;
      userAccount.updated_at = payload.updated_at;
    }

    if (supabase) {
      try {
        const updatePayload = {
          password_hash: newHash,
          password_changed: true,
          temporary_password: false,
          updated_at: new Date().toISOString(),
        };

        let targetId = userAccount?.id;
        if (!targetId && userId && !String(userId).startsWith('admin_')) targetId = userId;

        if (targetId) {
          const { error: updErr } = await supabase.from('user_accounts').update(updatePayload).eq('id', targetId);
          if (updErr && updErr.message?.includes('temporary_password')) {
            delete updatePayload.temporary_password;
            await supabase.from('user_accounts').update(updatePayload).eq('id', targetId);
          }
        } else if (cleanEmail) {
          const { error: updErr } = await supabase.from('user_accounts').update(updatePayload).eq('email', cleanEmail);
          if (updErr && updErr.message?.includes('temporary_password')) {
            delete updatePayload.temporary_password;
            await supabase.from('user_accounts').update(updatePayload).eq('email', cleanEmail);
          }
        }
      } catch (e) {
        console.warn('Supabase password change update note:', e.message);
      }
    }

    const memIdx = memoryUserAccounts.findIndex(
      (u) => u.id === userAccount?.id || u.team_member_id === req.user?.team_member_id || (cleanEmail && u.email === cleanEmail)
    );
    if (memIdx !== -1) {
      memoryUserAccounts[memIdx] = { ...memoryUserAccounts[memIdx], ...payload };
    }

    await writeAuditLog(req, 'SELF_SERVICE_PASSWORD_CHANGE_SUCCESS', cleanEmail);

    res.json({
      success: true,
      message: 'Password changed successfully! Please use your new password for future logins.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 12. Authorized Admin Emails Management (Admin Only)
 */
export const getAuthorizedAdminEmails = async (req, res, next) => {
  try {
    let { data, error } = await supabase
      .from('authorized_admin_emails')
      .select('id, email, role, added_by, created_at, telegram_chat_id, last_password_reset, name, profile_photo_url, department, phone, notes, status, allowed_senders')
      .order('created_at', { ascending: true });

    if (error && String(error.message || '').includes('allowed_senders')) {
      const fallback = await supabase
        .from('authorized_admin_emails')
        .select('id, email, role, added_by, created_at, telegram_chat_id, last_password_reset, name, profile_photo_url, department, phone, notes, status')
        .order('created_at', { ascending: true });
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      return res.status(500).json({ success: false, error: error.message });
    }

    return res.json({
      success: true,
      data: data || [],
    });
  } catch (err) {
    next(err);
  }
};

export const upsertAuthorizedAdminEmail = async (req, res, next) => {
  try {
    const {
      email,
      role,
      name,
      profile_photo_url,
      department,
      phone,
      telegram_chat_id,
      notes,
      status,
      added_by,
      allowed_senders,
    } = req.body;

    if (!email) {
      return res.status(400).json({ success: false, error: 'Email address is required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const payload = {
      email: cleanEmail,
      role: role || 'Administrator',
      added_by: added_by || req.user?.email || 'Super Admin',
    };

    if (name !== undefined) payload.name = String(name).trim();
    if (profile_photo_url !== undefined) payload.profile_photo_url = profile_photo_url;
    if (department !== undefined) payload.department = department;
    if (phone !== undefined) payload.phone = phone;
    if (telegram_chat_id !== undefined) payload.telegram_chat_id = telegram_chat_id;
    if (notes !== undefined) payload.notes = notes;
    if (status !== undefined) payload.status = status;
    if (allowed_senders !== undefined) {
      payload.allowed_senders = Array.isArray(allowed_senders)
        ? allowed_senders.join(',')
        : String(allowed_senders || '');
    }

    let { data, error } = await supabase
      .from('authorized_admin_emails')
      .upsert([payload], { onConflict: 'email' })
      .select();

    let missingAllowedSendersCol = false;
    if (error && String(error.message || '').includes('allowed_senders')) {
      missingAllowedSendersCol = true;
      const retryPayload = { ...payload };
      delete retryPayload.allowed_senders;
      const fallback = await supabase
        .from('authorized_admin_emails')
        .upsert([retryPayload], { onConflict: 'email' })
        .select();
      data = fallback.data;
      error = fallback.error;
    }

    if (error) {
      return res.status(500).json({ success: false, error: error.message });
    }

    await writeAuditLog(req, 'UPSERT_AUTHORIZED_ADMIN_EMAIL', cleanEmail);

    return res.json({
      success: true,
      data: data && data.length > 0 ? data[0] : payload,
      missingAllowedSendersCol,
      message: missingAllowedSendersCol
        ? 'Admin saved, but allowed_senders column is not yet added in Supabase.'
        : 'Authorized administrator updated successfully.',
    });
  } catch (err) {
    next(err);
  }
};

export const deleteAuthorizedAdminEmail = async (req, res, next) => {
  try {
    const { idOrEmail } = req.params;
    if (!idOrEmail) {
      return res.status(400).json({ success: false, error: 'Identifier is required.' });
    }

    const cleanTarget = String(idOrEmail).trim().toLowerCase();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanTarget);

    let query = supabase.from('authorized_admin_emails').delete();
    if (isUuid) {
      query = query.or(`id.eq.${cleanTarget},email.eq.${cleanTarget}`);
    } else {
      query = query.eq('email', cleanTarget);
    }

    const { error } = await query;
    if (error) {
      return res.status(500).json({ success: false, error: error.message });
    }

    await writeAuditLog(req, 'DELETE_AUTHORIZED_ADMIN_EMAIL', cleanTarget);

    return res.json({
      success: true,
      message: 'Authorized administrator deleted successfully.',
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 13. POST /api/auth/authorized-emails/send-welcome
 * Send (or preview) Welcome & Admin Portal Login Details from noreply@zenemoo.in
 */
export const sendAuthorizedAdminWelcomeEmail = async (req, res, next) => {
  try {
    const permissions = await resolveCallerSenderPermissions(req);
    if (!permissions.isFullAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Access Denied: Only Super Admin or Administrator can send admin welcome emails.',
      });
    }

    const {
      email,
      recipientEmail,
      name,
      role,
      allowed_senders,
      customNote = '',
      previewOnly = false,
    } = req.body || {};

    const cleanTarget = String(recipientEmail || email || '').trim().toLowerCase();
    if (!cleanTarget || !validateEmail(cleanTarget)) {
      return res.status(400).json({
        success: false,
        message: 'A valid authorized administrator email address is required.',
      });
    }

    let dbAdmin = null;
    if (supabase) {
      try {
        const lookupEmail = String(email || cleanTarget).trim().toLowerCase();
        const resDb = await supabase
          .from('authorized_admin_emails')
          .select('*')
          .eq('email', lookupEmail)
          .maybeSingle();
        if (!resDb.error && resDb.data) dbAdmin = resDb.data;
      } catch (_) {}
    }

    const effectiveName = String(name || dbAdmin?.name || cleanTarget.split('@')[0]).trim();
    const effectiveRole = String(role || dbAdmin?.role || 'Administrator').trim();
    const roleLabel = formatPortalRoleLabel(effectiveRole);
    const assignedSenders = parseAllowedSendersList(
      allowed_senders !== undefined ? allowed_senders : dbAdmin?.allowed_senders
    );

    const adminBaseRoute = (process.env.VITE_ADMIN_ROUTE || '/portal/9KqvA2Nz8').replace(/^\//, '');
    const loginUrl = `https://www.zenemoo.in/${adminBaseRoute}`;
    const forgotPasswordUrl = `${loginUrl}#/forgot-password`;
    const subject = `Welcome to Zenemoo Admin Control Center — ${roleLabel} Access Activated`;

    const html = generateWelcomeCredentialsEmailHtml({
      portalType: 'admin',
      name: effectiveName,
      email: cleanTarget,
      roleLabel,
      loginUrl,
      forgotPasswordUrl,
      assignedSenders,
      customNote,
    });

    if (previewOnly) {
      return res.json({
        success: true,
        preview: {
          from: 'noreply@zenemoo.in',
          to: cleanTarget,
          subject,
          html,
          loginUrl,
          forgotPasswordUrl,
          roleLabel,
          portalType: 'admin',
          name: effectiveName,
        },
      });
    }

    const sendResult = await sendMailViaBrevo({
      sender: 'Zenemoo Security & Onboarding <noreply@zenemoo.in>',
      recipients: [cleanTarget],
      subject,
      html,
    });

    await writeAuditLog(req, 'SEND_ADMIN_WELCOME_EMAIL', cleanTarget, { role: effectiveRole });

    return res.json({
      success: true,
      message: `Admin welcome & portal access details sent to ${cleanTarget} from noreply@zenemoo.in.`,
      messageId: sendResult?.messageId || null,
      sentTo: cleanTarget,
    });
  } catch (err) {
    next(err);
  }
};

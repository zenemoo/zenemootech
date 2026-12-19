import {
  ZENEMOO_LOGO_URL,
  ZENEMOO_LOGO_FALLBACK_URL,
  escapeHtml,
} from './adminOtpEmailTemplate.js';
import { OFFICIAL_ZENEMOO_SOCIAL_LINKS } from './birthdayEmailService.js';

const PORTAL_DISPLAY_NAMES = {
  team_member: 'Team Member',
  hr: 'HR Manager',
  project_manager: 'Project Manager',
  marketing_lead: 'Marketing Lead',
  marketing: 'Marketing Lead',
  tech_lead: 'Tech Lead',
  ai_specialist: 'Data & AI Specialist',
  qa_lead: 'QA Lead',
  manager: 'Manager',
  administrator: 'Administrator',
  super_admin: 'Super Admin',
};

export const formatPortalRoleLabel = (role = '') => {
  const clean = String(role || '').trim();
  const key = clean.toLowerCase().replace(/\s+/g, '_');
  if (PORTAL_DISPLAY_NAMES[key]) return PORTAL_DISPLAY_NAMES[key];
  if (!clean) return 'Authorized User';
  return clean.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

/**
 * Generate a responsive, Gmail/Outlook-compatible Welcome & Login Credentials HTML Email.
 * Dispatched from noreply@zenemoo.in for Admin, HR, and Team/Lead onboarding.
 */
export const generateWelcomeCredentialsEmailHtml = ({
  portalType = 'team', // 'admin' | 'hr' | 'team'
  name = '',
  email = '',
  roleLabel = '',
  loginUrl = 'https://www.zenemoo.in/team-login',
  forgotPasswordUrl = 'https://www.zenemoo.in/portal/9KqvA2Nz8#/forgot-password',
  employeeId = '',
  temporaryPassword = '',
  assignedSenders = [],
  customNote = '',
}) => {
  const isAdmin = portalType === 'admin';
  const isHr = portalType === 'hr';

  const safeName = escapeHtml(name || (email ? email.split('@')[0] : 'Team Member'));
  const safeEmail = escapeHtml(email);
  const safeRole = escapeHtml(roleLabel || (isAdmin ? 'Administrator' : isHr ? 'HR Manager' : 'Team Member'));
  const safeLoginUrl = escapeHtml(loginUrl);
  const safeForgotUrl = escapeHtml(forgotPasswordUrl);
  const safeEmpId = escapeHtml(employeeId);
  const safePass = escapeHtml(temporaryPassword);
  const safeCustomNote = escapeHtml(customNote);
  const currentYear = new Date().getFullYear();

  const portalTitle = isAdmin
    ? 'Admin Control Center'
    : isHr
    ? 'HR Operations Portal'
    : 'Team Member Portal';

  const accentGradient = isAdmin
    ? 'linear-gradient(135deg, #06b6d4 0%, #7c3aed 100%)'
    : isHr
    ? 'linear-gradient(135deg, #8b5cf6 0%, #06b6d4 100%)'
    : 'linear-gradient(135deg, #0284c7 0%, #10b981 100%)';

  const badgeBg = isAdmin ? '#ecfeff' : isHr ? '#f5f3ff' : '#ecfdf5';
  const badgeBorder = isAdmin ? '#a5f3fc' : isHr ? '#ddd6fe' : '#a7f3d0';
  const badgeColor = isAdmin ? '#0e7490' : isHr ? '#6d28d9' : '#047857';

  const sendersList = Array.isArray(assignedSenders)
    ? assignedSenders.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  const senderBadgeText =
    isAdmin && String(roleLabel).toLowerCase() !== 'manager'
      ? 'All Company Sender Addresses Enabled'
      : sendersList.length > 0
      ? sendersList.map((s) => escapeHtml(s)).join(', ')
      : '';

  const socialButtonsHtml = OFFICIAL_ZENEMOO_SOCIAL_LINKS.map(
    (s) =>
      `<a href="${escapeHtml(s.url)}" target="_blank" title="${escapeHtml(s.title)}" style="display:inline-block;width:28px;height:28px;line-height:28px;border-radius:50%;background-color:${s.bgColor};color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:${s.fontSize};font-weight:800;text-align:center;text-decoration:none;margin-left:5px;">${escapeHtml(s.label)}</a>`
  ).join('');

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="x-apple-disable-message-reformatting">
  <title>Welcome to Zenemoo — Your ${escapeHtml(portalTitle)} Access</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:AllowPNG/>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; display: block; }
    body { margin: 0; padding: 0; width: 100% !important; background-color: #060b17; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; }
    @media screen and (max-width: 640px) {
      .email-wrapper { padding: 12px 6px !important; }
      .main-card { width: 100% !important; max-width: 100% !important; border-radius: 16px !important; }
      .card-content { padding: 24px 18px !important; }
      .header-table td { display: block !important; width: 100% !important; text-align: center !important; }
      .header-tagline { text-align: center !important; margin-top: 10px !important; }
      .cred-label, .cred-val { display: block !important; width: 100% !important; text-align: left !important; padding: 3px 0 !important; }
      .signature-table td { display: block !important; width: 100% !important; text-align: center !important; }
      .social-cell { text-align: center !important; margin-top: 14px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100% !important; background-color: #060b17; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="email-wrapper" style="background-color: #060b17; padding: 34px 14px;">
    <tr>
      <td align="center" valign="top">
        <table role="presentation" class="main-card" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 640px; background-color: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 20px 45px rgba(0,0,0,0.35); border: 1px solid #e2e8f0; margin: 0 auto;">
          <!-- Top Accent Strip -->
          <tr>
            <td style="height: 6px; background: ${accentGradient}; font-size: 0; line-height: 0;">&nbsp;</td>
          </tr>

          <tr>
            <td class="card-content" style="padding: 32px 34px 26px 34px;">
              <!-- 1. Brand Header -->
              <table role="presentation" class="header-table" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 24px;">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" border="0" cellspacing="0" cellpadding="0">
                      <tr>
                        <td valign="middle" style="padding-right: 10px;">
                          <a href="https://www.zenemoo.in/" target="_blank" style="text-decoration: none;">
                            <img src="${ZENEMOO_LOGO_URL}" srcset="${ZENEMOO_LOGO_FALLBACK_URL} 1x, ${ZENEMOO_LOGO_URL} 2x" alt="Zenemoo" width="38" height="38" style="width: 38px; height: 38px; border-radius: 10px; display: block;" />
                          </a>
                        </td>
                        <td valign="middle">
                          <div style="font-size: 20px; font-weight: 800; letter-spacing: 1.5px; color: #0f172a; line-height: 1;">ZENEMOO</div>
                          <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 8px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; color: #64748b; margin-top: 3px;">CONNECT &bull; OPPORTUNITY &bull; GROWTH</div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle" class="header-tagline">
                    <span style="display: inline-block; padding: 5px 11px; border-radius: 999px; background-color: ${badgeBg}; border: 1px solid ${badgeBorder}; color: ${badgeColor}; font-size: 11px; font-weight: 700;">
                      ${escapeHtml(portalTitle)}
                    </span>
                  </td>
                </tr>
              </table>

              <!-- 2. Welcome Greeting -->
              <div style="font-size: 24px; font-weight: 800; color: #0f172a; line-height: 1.25; margin-bottom: 10px;">
                Welcome aboard, ${safeName}! 👋
              </div>
              <p style="margin: 0 0 18px 0; font-size: 14px; color: #475569; line-height: 1.65;">
                Your <strong style="color: #0f172a;">${safeRole}</strong> access on the <strong style="color: #0f172a;">Zenemoo ${escapeHtml(portalTitle)}</strong> has been activated. Below are your official sign-in details and direct portal link.
              </p>

              ${
                safeCustomNote
                  ? `<div style="margin: 0 0 18px 0; padding: 12px 15px; border-radius: 12px; background-color: #f0f9ff; border-left: 4px solid #0284c7; font-size: 13px; color: #0c4a6e; line-height: 1.55;">
                      <strong>Message from Admin:</strong> ${safeCustomNote}
                    </div>`
                  : ''
              }

              <!-- 3. Credentials Box -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 16px; margin: 18px 0 22px 0;">
                <tr>
                  <td style="padding: 20px 22px;">
                    <div style="font-family: 'SFMono-Regular', Consolas, monospace; font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: #0284c7; margin-bottom: 12px;">
                      Account Access &amp; Credentials
                    </div>
                    <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                      ${
                        !isAdmin && safeEmpId
                          ? `<tr>
                              <td class="cred-label" width="38%" style="padding: 7px 0; font-size: 12px; font-weight: 700; color: #64748b; border-bottom: 1px solid #e2e8f0;">Employee / User ID</td>
                              <td class="cred-val" style="padding: 7px 0; font-size: 13px; font-weight: 800; color: #0f172a; font-family: 'SFMono-Regular', Consolas, monospace; border-bottom: 1px solid #e2e8f0;">${safeEmpId}</td>
                            </tr>`
                          : ''
                      }
                      ${
                        !isAdmin && safePass
                          ? `<tr>
                              <td class="cred-label" width="38%" style="padding: 7px 0; font-size: 12px; font-weight: 700; color: #64748b; border-bottom: 1px solid #e2e8f0;">Temporary Password</td>
                              <td class="cred-val" style="padding: 7px 0; font-size: 13px; font-weight: 800; color: #0f172a; font-family: 'SFMono-Regular', Consolas, monospace; border-bottom: 1px solid #e2e8f0;">
                                <span style="background-color: #e0f2fe; color: #0369a1; padding: 3px 9px; border-radius: 6px; border: 1px solid #bae6fd;">${safePass}</span>
                              </td>
                            </tr>`
                          : ''
                      }
                      ${
                        safeEmail
                          ? `<tr>
                              <td class="cred-label" width="38%" style="padding: 7px 0; font-size: 12px; font-weight: 700; color: #64748b; border-bottom: 1px solid #e2e8f0;">Authorized Email</td>
                              <td class="cred-val" style="padding: 7px 0; font-size: 13px; font-weight: 700; color: #0284c7; word-break: break-all; border-bottom: 1px solid #e2e8f0;">${safeEmail}</td>
                            </tr>`
                          : ''
                      }
                      <tr>
                        <td class="cred-label" width="38%" style="padding: 7px 0; font-size: 12px; font-weight: 700; color: #64748b; ${senderBadgeText ? 'border-bottom: 1px solid #e2e8f0;' : ''}">Assigned Role</td>
                        <td class="cred-val" style="padding: 7px 0; font-size: 13px; font-weight: 700; color: #0f172a; ${senderBadgeText ? 'border-bottom: 1px solid #e2e8f0;' : ''}">${safeRole}</td>
                      </tr>
                      ${
                        senderBadgeText
                          ? `<tr>
                              <td class="cred-label" width="38%" style="padding: 7px 0; font-size: 12px; font-weight: 700; color: #64748b;">Company Email Access</td>
                              <td class="cred-val" style="padding: 7px 0; font-size: 12px; font-weight: 700; color: #047857; word-break: break-word;">${senderBadgeText}</td>
                            </tr>`
                          : ''
                      }
                    </table>
                  </td>
                </tr>
              </table>

              <!-- 4. Primary CTA Button -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 22px 0;">
                <tr>
                  <td align="center">
                    <a href="${safeLoginUrl}" target="_blank" style="display: inline-block; padding: 14px 32px; border-radius: 12px; background: ${accentGradient}; color: #ffffff; font-size: 14px; font-weight: 800; text-decoration: none; box-shadow: 0 8px 20px rgba(2,132,199,0.28);">
                      Open ${escapeHtml(portalTitle)} &rarr;
                    </a>
                    <div style="margin-top: 10px; font-size: 11px; color: #64748b; font-family: 'SFMono-Regular', Consolas, monospace; word-break: break-all;">
                      Direct Link: <a href="${safeLoginUrl}" target="_blank" style="color: #0284c7; text-decoration: underline;">${safeLoginUrl}</a>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- 5. Role-Specific First Login Instructions -->
              ${
                isAdmin
                  ? `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 14px; margin: 18px 0;">
                      <tr>
                        <td style="padding: 16px 20px;">
                          <div style="font-size: 13px; font-weight: 800; color: #166534; margin-bottom: 6px;">How to Sign In (2 Ways)</div>
                          <ul style="margin: 0; padding: 0 0 0 18px; font-size: 12.5px; color: #14532d; line-height: 1.65;">
                            <li style="margin-bottom: 4px;"><strong>Option 1 — Google Sign-In:</strong> Open the Admin Portal link and click <em>Continue with Google</em> using <strong>${safeEmail}</strong>.</li>
                            <li><strong>Option 2 — Email &amp; Password Setup:</strong> To set or reset your admin password anytime, open <a href="${safeForgotUrl}" target="_blank" style="color: #0284c7; font-weight: 700; text-decoration: underline;">Forgot Password</a>, select <strong>Email</strong> (or Telegram), and verify the 6-digit OTP.</li>
                          </ul>
                        </td>
                      </tr>
                    </table>`
                  : `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #fffbeb; border: 1px solid #fde68a; border-radius: 14px; margin: 18px 0;">
                      <tr>
                        <td style="padding: 16px 20px;">
                          <div style="font-size: 13px; font-weight: 800; color: #92400e; margin-bottom: 6px;">Important First-Login Steps</div>
                          <ul style="margin: 0; padding: 0 0 0 18px; font-size: 12.5px; color: #78350f; line-height: 1.65;">
                            <li style="margin-bottom: 4px;">Open <a href="${safeLoginUrl}" target="_blank" style="color: #0284c7; font-weight: 700; text-decoration: underline;">${safeLoginUrl}</a> and sign in using your <strong>Employee ID (${safeEmpId || 'shown above'})</strong> and temporary password.</li>
                            <li>For security, please change your temporary password from <strong>Account Security</strong> right after logging in, and never share your credentials with anyone.</li>
                          </ul>
                        </td>
                      </tr>
                    </table>`
              }

              <!-- 6. Support Banner -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 18px 0 22px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px;">
                <tr>
                  <td style="padding: 13px 18px; font-size: 12px; color: #475569; line-height: 1.55;">
                    <strong style="color: #0f172a;">Need help?</strong> Contact Zenemoo Support at <a href="mailto:support@zenemoo.in" style="color: #0284c7; font-weight: 700; text-decoration: underline;">support@zenemoo.in</a>. Please do not reply directly to this automated address (<strong>noreply@zenemoo.in</strong>).
                  </td>
                </tr>
              </table>

              <div style="height: 1px; background-color: #e2e8f0; margin: 20px 0;"></div>

              <!-- 7. Signature & Social Links -->
              <table role="presentation" class="signature-table" width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="top">
                    <div style="font-size: 12px; color: #64748b; line-height: 1.5;">
                      Warm regards,<br>
                      <strong style="font-size: 14px; color: #0f172a; font-weight: 700;">Zenemoo Onboarding &amp; Security Team</strong><br>
                      <span style="font-size: 11px; color: #64748b;">Zenemoo Technologies Private Limited</span>
                    </div>
                  </td>
                  <td align="right" valign="middle" class="social-cell">
                    <div style="margin-bottom: 6px;">${socialButtonsHtml}</div>
                    <div style="font-size: 10px; color: #64748b; font-weight: 600;">From Talent to Global Opportunities</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- 8. Footer -->
          <tr>
            <td style="padding: 15px 34px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
              <div style="font-size: 11px; font-family: 'SFMono-Regular', Consolas, monospace; color: #64748b;">
                &copy; ${currentYear} <strong>Zenemoo</strong> &bull; Automated Onboarding Credentials
              </div>
              <div style="font-size: 10px; color: #94a3b8; margin-top: 4px;">
                <a href="https://www.zenemoo.in/" target="_blank" style="color: #0284c7; text-decoration: none;">www.zenemoo.in</a> &bull; Dispatched via noreply@zenemoo.in
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

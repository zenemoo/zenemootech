import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { supabase } from '../config/supabase.js';
import { supabaseService, queryAllBatched } from '../services/supabaseService.js';
import { sendMailViaBrevo } from '../services/emailService.js';
import { normalizeLanguageKey, formatLanguageDisplayName, isSameLanguage } from '../utils/languageUtils.js';
import { sanitizePostgrestFilter, sanitizePostgrestExact } from '../utils/postgrestSanitizer.js';
import { normalizeValidDateOfBirth, isMissingDateOfBirthColumnError } from '../utils/dateOfBirthUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERSISTENT_FILE_PATH = path.join(__dirname, '../database/talent_registrations.json');

const formatIstDateTime = (isoDateString) => {
  try {
    const d = isoDateString ? new Date(isoDateString) : new Date();
    const options = {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    };
    return new Intl.DateTimeFormat('en-IN', options).format(d);
  } catch (_) {
    return isoDateString;
  }
};

const ANALYTICS_CACHE_TTL_MS = 2 * 60 * 1000;
let networkAnalyticsCache = {
  data: null,
  timestamp: 0,
};

export const invalidateNetworkAnalyticsCache = () => {
  networkAnalyticsCache = { data: null, timestamp: 0 };
};

// Local disk fallback helpers
export const getDiskRegistrations = () => {
  try {
    if (fs.existsSync(PERSISTENT_FILE_PATH)) {
      const data = fs.readFileSync(PERSISTENT_FILE_PATH, 'utf-8');
      return JSON.parse(data || '[]');
    }
  } catch (e) {
    console.warn('Error reading talent_registrations.json:', e.message);
  }
  return [];
};

export const loadDiskRegistrations = getDiskRegistrations;

export const saveDiskRegistrations = (list) => {
  try {
    const dir = path.dirname(PERSISTENT_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(PERSISTENT_FILE_PATH, JSON.stringify(list, null, 2), 'utf-8');
  } catch (e) {
    console.warn('Error writing talent_registrations.json:', e.message);
  }
};

const generateRandomAlphanumericSegment = (length = 4) => {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(crypto.randomInt(0, chars.length));
  }
  return result;
};

const generateUniqueRegistrationCode = (existingCodes = new Set()) => {
  let attempts = 0;
  while (attempts < 100) {
    const part1 = generateRandomAlphanumericSegment(4);
    const part2 = generateRandomAlphanumericSegment(4);
    const code = `ZEN-${part1}-${part2}`;
    if (!existingCodes.has(code)) {
      return code;
    }
    attempts++;
  }
  return `ZEN-${Date.now().toString(36).toUpperCase().substring(0, 4)}-${generateRandomAlphanumericSegment(4)}`;
};

/**
 * PUBLIC API: POST /api/talent-registration/register
 * Submit new candidate/partner registration
 */
export const registerTalent = async (req, res) => {
  try {
    const {
      fullName,
      gender = 'Male',
      dateOfBirth,
      date_of_birth,
      email,
      phone,
      country = 'India',
      countryCode = '+91',
      state,
      cityDistrict,
      preferredContact = 'WhatsApp',
      primaryRole,
      roleDetails = {},
      hasPreviousExperience = false,
      workCapabilities = [],
      availability = 'Immediately',
      workingPreference = 'Project Basis',
      equipmentResources = {},
      additionalInfo = {},
      consents = {},
      languages = [],
      experiences = [],
    } = req.body;

    const normalizedCountry = (country || 'India').trim();
    const isIndia = normalizedCountry.toLowerCase() === 'india';

    // Required Field Validations
    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ success: false, message: 'Full name is required.' });
    }
    if (!gender || !['Male', 'Female', 'Other'].includes(gender)) {
      return res.status(400).json({ success: false, message: 'Please select a valid gender selection (Male, Female, or Other).' });
    }
    const dobResult = normalizeValidDateOfBirth(dateOfBirth ?? date_of_birth);
    if (dobResult.empty) {
      return res.status(400).json({ success: false, message: 'Date of birth is required.' });
    }
    if (dobResult.error) {
      return res.status(400).json({ success: false, message: dobResult.error });
    }
    const normalizedDob = dobResult.value;
    if (!email || !email.includes('@')) {
      return res.status(400).json({ success: false, message: 'A valid email address is required.' });
    }
    if (!phone || !phone.trim()) {
      return res.status(400).json({ success: false, message: 'WhatsApp / Phone number is required.' });
    }
    if (isIndia && (!state || !state.trim())) {
      return res.status(400).json({ success: false, message: 'State selection is required for India.' });
    }
    if (!cityDistrict || !cityDistrict.trim()) {
      return res.status(400).json({ success: false, message: 'City / District / Locality is required.' });
    }
    if (!primaryRole || !primaryRole.trim()) {
      return res.status(400).json({ success: false, message: 'Primary role selection is required.' });
    }
    if (!Array.isArray(languages) || languages.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one language must be selected.' });
    }
    if (!consents?.termsAccepted || !consents?.privacyAccepted) {
      return res.status(400).json({ success: false, message: 'Terms and Privacy Policy agreement is required.' });
    }

    const normalizedEmail = email.trim().toLowerCase();

    // ── SECURITY CHECK: DUPLICATE EMAIL VERIFICATION (Targeted Index Lookup - Zero full-table scan) ──
    if (supabase) {
      try {
        const { data: duplicateDb } = await supabase
          .from('talent_registrations')
          .select('id, email')
          .ilike('email', normalizedEmail)
          .limit(1)
          .maybeSingle();

        if (duplicateDb) {
          return res.status(400).json({
            success: false,
            isDuplicate: true,
            message: `The email address "${normalizedEmail}" is already registered in our Zenemoo AI Data Talent & Partner Network. If you need to update your details or availability, please contact contact@zenemoo.in.`,
          });
        }
      } catch (err) {
        console.warn('Targeted Supabase duplicate email check warn:', err.message);
      }
    }

    const diskList = loadDiskRegistrations();
    const existingCodes = new Set();
    diskList.forEach((r) => {
      if (r.registration_code) existingCodes.add(r.registration_code);
      if (r.id) existingCodes.add(r.id);
    });

    const duplicateDisk = diskList.find((r) => (r.email || '').toLowerCase() === normalizedEmail);
    if (duplicateDisk) {
      return res.status(400).json({
        success: false,
        isDuplicate: true,
        message: `The email address "${normalizedEmail}" is already registered in our Zenemoo AI Data Talent & Partner Network. If you need to update your details or availability, please contact contact@zenemoo.in.`,
      });
    }

    const timestamp = new Date().toISOString();
    // ── GENERATE STRICTLY UNIQUE ALPHANUMERIC REGISTRATION CODE (ZEN-XXXX-XXXX) ──
    const registrationCode = generateUniqueRegistrationCode(existingCodes);
    const generatedId = `reg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const registrationRecord = {
      id: generatedId,
      registration_code: registrationCode,
      full_name: fullName.trim(),
      gender: gender.trim(),
      date_of_birth: normalizedDob,
      email: normalizedEmail,
      phone: phone.trim(),
      country: normalizedCountry,
      country_code: countryCode ? countryCode.trim() : '+91',
      state: state ? state.trim() : '',
      city_district: cityDistrict.trim(),
      preferred_contact: preferredContact,
      primary_role: primaryRole,
      role_details: roleDetails,
      has_previous_experience: Boolean(hasPreviousExperience),
      work_capabilities: Array.isArray(workCapabilities) ? workCapabilities : [],
      availability: availability,
      working_preference: workingPreference,
      equipment_resources: equipmentResources,
      additional_info: additionalInfo,
      consents: {
        ...consents,
        submittedAt: timestamp,
        ipAddress: req.ip || req.headers['x-forwarded-for'] || '',
      },
      status: 'pending',
      internal_notes: '',
      internal_scoring: 0,
      is_archived: false,
      created_at: timestamp,
      updated_at: timestamp,
      languages: languages.map((lang) => ({
        language: lang.language,
        proficiency: lang.proficiency || 'Native',
        speaker_availability: lang.speakerAvailability || 'I am a native speaker',
        capacity: Number(lang.capacity) || 1,
      })),
      experiences: Array.isArray(experiences) ? experiences : [],
    };

    // Attempt Supabase Insert
    let savedSupabaseId = null;
    try {
      const dbPayload = {
        registration_code: registrationRecord.registration_code,
        full_name: registrationRecord.full_name,
        gender: registrationRecord.gender,
        date_of_birth: registrationRecord.date_of_birth,
        email: registrationRecord.email,
        phone: registrationRecord.phone,
        country: registrationRecord.country,
        country_code: registrationRecord.country_code,
        state: registrationRecord.state,
        city_district: registrationRecord.city_district,
        preferred_contact: registrationRecord.preferred_contact,
        primary_role: registrationRecord.primary_role,
        role_details: registrationRecord.role_details,
        has_previous_experience: registrationRecord.has_previous_experience,
        work_capabilities: registrationRecord.work_capabilities,
        availability: registrationRecord.availability,
        working_preference: registrationRecord.working_preference,
        equipment_resources: registrationRecord.equipment_resources,
        additional_info: registrationRecord.additional_info,
        consents: registrationRecord.consents,
        status: 'pending',
        internal_notes: '',
        internal_scoring: 0,
        is_archived: false,
        created_at: timestamp,
        updated_at: timestamp,
      };

      let inserted = null;
      try {
        inserted = await supabaseService.insert('talent_registrations', dbPayload);
      } catch (insertErr) {
        if (isMissingDateOfBirthColumnError(insertErr)) {
          console.warn('Supabase talent_registrations missing date_of_birth column; retrying insert without date_of_birth:', insertErr.message);
          const { date_of_birth: _omittedDob, ...fallbackDbPayload } = dbPayload;
          inserted = await supabaseService.insert('talent_registrations', fallbackDbPayload);
        } else {
          throw insertErr;
        }
      }
      if (inserted && inserted.id) {
        savedSupabaseId = inserted.id;
        registrationRecord.id = savedSupabaseId;

        // Insert Languages
        for (const langItem of registrationRecord.languages) {
          await supabaseService.insert('talent_languages', {
            registration_id: savedSupabaseId,
            language: langItem.language,
            proficiency: langItem.proficiency,
            speaker_availability: langItem.speaker_availability,
            capacity: langItem.capacity,
            created_at: timestamp,
          });
        }

        // Insert Experiences if available
        if (registrationRecord.has_previous_experience && Array.isArray(experiences)) {
          for (const expItem of experiences) {
            await supabaseService.insert('talent_experiences', {
              registration_id: savedSupabaseId,
              project_company_name: expItem.projectName || expItem.companyName || '',
              type_of_work: expItem.typeOfWork || '',
              languages_used: expItem.languagesUsed || '',
              work_volume: expItem.workVolume || '',
              duration: expItem.duration || '',
              description: expItem.description || '',
              created_at: timestamp,
            });
          }
        }
      }
    } catch (dbErr) {
      console.warn('Supabase talent registration insert warning (falling back to disk):', dbErr.message);
    }

    // Save to local disk backup
    diskList.unshift(registrationRecord);
    saveDiskRegistrations(diskList);
    invalidateAdminRegistrationsCache();

    // ── DISPATCH CONFIRMATION EMAIL TO APPLICANT ONLY (NO ADMIN EMAILS SENT) ──
    try {
      const langSummary = languages.map((l) => `${l.language} (${l.proficiency})`).join(', ');

      const applicantHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>Zenemoo AI Data Network Registration — Confirmation [ID: ${registrationCode}]</title>
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; }
    body { margin: 0; padding: 0; width: 100% !important; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; }
    
    @media screen and (max-width: 620px) {
      .email-wrapper { padding: 10px 8px !important; }
      .container-table { width: 100% !important; max-width: 100% !important; border-radius: 12px !important; }
      .content-padding { padding: 20px 16px !important; }
      .header-title { font-size: 20px !important; line-height: 1.3 !important; }
      .app-id-text { font-size: 18px !important; }
    }
  </style>
</head>
<body style="margin:0; padding:0; background-color:#f1f5f9; -webkit-font-smoothing:antialiased;">
  <!-- Outer Corporate Wrapper Table -->
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" class="email-wrapper" style="background-color:#f1f5f9; padding: 30px 12px;">
    <tr>
      <td align="center">
        <!-- Main Container Card (Centered 620px Max Width) -->
        <table role="presentation" class="container-table" width="620" border="0" cellspacing="0" cellpadding="0" style="width:620px; max-width:620px; background-color:#ffffff; border-radius:16px; overflow:hidden; box-shadow: 0 10px 30px rgba(15,23,42,0.08); border: 1px solid #cbd5e1; margin:0 auto;">
          
          <!-- 1. ZENEMOO BRAND HEADER -->
          <tr>
            <td style="background-color:#090d16; background-image: linear-gradient(135deg, #090d16 0%, #0f172a 100%); padding: 32px 24px; text-align: center; border-bottom: 3px solid #06b6d4;">
              <a href="https://www.zenemoo.in" target="_blank" style="text-decoration:none; display:inline-block;">
                <img src="https://raw.githubusercontent.com/zenemoo/zenemootech/main/frontend/public/assets/logo-email.png"
                     srcset="https://www.zenemoo.in/assets/logo-email.png 1x, https://www.zenemoo.in/assets/logo.png 2x"
                     width="56"
                     height="56"
                     alt="Zenemoo"
                     style="display:block; margin:0 auto; width:56px; height:56px; max-width:56px; border-radius:50%; background:#ffffff; padding:2px; border:2px solid #06b6d4; object-fit:cover;">
              </a>
              <div style="font-family:'Segoe UI', Arial, sans-serif; font-size:22px; font-weight:800; color:#ffffff; letter-spacing:2px; margin-top:10px;">
                ZENEMOO
              </div>
              <div style="font-family: monospace; font-size:10px; color:#38bdf8; letter-spacing:2.5px; text-transform:uppercase; margin-top:3px;">
                AI DATA TALENT &amp; PARTNER NETWORK
              </div>
            </td>
          </tr>

          <!-- 2. ACKNOWLEDGMENT HEADING -->
          <tr>
            <td class="content-padding" style="padding: 32px 32px 20px 32px; background-color:#ffffff;">
              <h1 class="header-title" style="margin:0 0 10px 0; font-size:24px; font-weight:800; color:#0f172a; line-height:1.3;">
                Registration Confirmed ✓
              </h1>
              <p style="margin:0 0 8px 0; font-size:15px; font-weight:600; color:#0284c7;">
                Dear ${fullName.trim()},
              </p>
              <p style="margin:0 0 10px 0; font-size:14px; color:#475569; line-height:1.6;">
                Thank you for registering with the <strong style="color:#0f172a;">Zenemoo AI Data Talent &amp; Partner Network</strong>. Your profile details and technical capabilities have been recorded into our internal project matching system.
              </p>
              <p style="margin:0; font-size:13px; color:#64748b; line-height:1.5;">
                Please save your unique tracking code below for any future profile updates or correspondence with our team.
              </p>
            </td>
          </tr>

          <!-- 3. UNIQUE TRACKING ID CARD -->
          <tr>
            <td class="content-padding" style="padding: 0 32px 20px 32px;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#f0f9ff; border:1px solid #bae6fd; border-radius:12px; margin-bottom:12px;">
                <tr>
                  <td style="padding:20px; text-align:center;">
                    <div style="font-size:11px; font-family:monospace; font-weight:bold; color:#0284c7; text-transform:uppercase; letter-spacing:1px; margin-bottom:6px;">
                      YOUR UNIQUE REGISTRATION TRACKING ID
                    </div>
                    <div class="app-id-text" style="font-size:24px; font-weight:900; font-family:monospace; color:#0369a1; letter-spacing:3px; background:#ffffff; padding:10px 16px; border-radius:8px; border:1px solid #93c5fd; display:inline-block;">
                      ${registrationCode}
                    </div>
                    <div style="font-size:11px; color:#64748b; margin-top:8px;">
                      Recorded on: <strong style="color:#334155;">${formatIstDateTime(timestamp)}</strong>
                    </div>
                  </td>
                </tr>
              </table>

              <!-- CANDIDATE PROFILE SUMMARY CARD -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:12px;">
                <tr>
                  <td style="padding:20px;">
                    <div style="font-size:13px; font-weight:800; color:#0f172a; border-bottom:1px solid #e2e8f0; padding-bottom:10px; margin-bottom:12px; text-transform:uppercase; letter-spacing:0.5px;">
                      Registration Details Summary
                    </div>
                    <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size:13px; color:#475569;">
                      <tr>
                        <td width="38%" style="padding:6px 0; color:#64748b; font-weight:600;">Full Name:</td>
                        <td style="padding:6px 0; color:#0f172a; font-weight:700;">${fullName.trim()}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0; color:#64748b; font-weight:600;">Gender:</td>
                        <td style="padding:6px 0; color:#0f172a; font-weight:700;">${gender}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0; color:#64748b; font-weight:600;">Date of Birth:</td>
                        <td style="padding:6px 0; color:#0f172a; font-weight:700;">${normalizedDob}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0; color:#64748b; font-weight:600;">Primary Role:</td>
                        <td style="padding:6px 0; color:#0284c7; font-weight:700;">${primaryRole}</td>
                      </tr>
                      <tr>
                        <td width="38%" style="padding:6px 0; color:#64748b; font-weight:600;">Location:</td>
                        <td style="padding:6px 0; color:#0f172a; font-weight:700;">${[cityDistrict.trim(), state ? state.trim() : '', normalizedCountry].filter(Boolean).join(', ')}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0; color:#64748b; font-weight:600;">Languages:</td>
                        <td style="padding:6px 0; color:#0369a1; font-weight:700;">${langSummary}</td>
                      </tr>
                      <tr>
                        <td style="padding:6px 0; color:#64748b; font-weight:600;">Availability:</td>
                        <td style="padding:6px 0; color:#16a34a; font-weight:700;">${availability} (${workingPreference})</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- 4. CONFIDENTIALITY & PRIVACY NOTICE CARD -->
          <tr>
            <td class="content-padding" style="padding: 0 32px 24px 32px;">
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#f5f3ff; border:1px solid #ddd6fe; border-radius:12px; padding:16px;">
                <tr>
                  <td>
                    <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0">
                      <tr>
                        <td width="30" valign="top" style="padding-right:10px;">
                          <div style="font-size:20px;">🔒</div>
                        </td>
                        <td valign="top">
                          <div style="font-size:11px; font-family:monospace; font-weight:bold; color:#6d28d9; text-transform:uppercase; letter-spacing:0.5px;">
                            STRICT PRIVACY PROTECTION GUARANTEE
                          </div>
                          <div style="font-size:12px; color:#5b21b6; margin-top:4px; line-height:1.5;">
                            Your profile is confidential and used ONLY by authorized Zenemoo administrators for project matching and recruitment coordination. Profiles are never displayed publicly anywhere.
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- 5. WHAT HAPPENS NEXT & NEED HELP CARDS -->
          <tr>
            <td class="content-padding" style="padding: 0 32px 28px 32px;">
              
              <!-- WHAT HAPPENS NEXT -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; margin-bottom:12px;">
                <tr>
                  <td style="padding:16px;">
                    <div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:10px;">What Happens Next?</div>
                    <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size:12px; color:#475569;">
                      <tr>
                        <td width="20" valign="top" style="padding-bottom:8px; color:#10b981; font-weight:bold;">✓</td>
                        <td style="padding-bottom:8px; line-height:1.4;">Our team indexes your profile by language, role, and location.</td>
                      </tr>
                      <tr>
                        <td width="20" valign="top" style="padding-bottom:8px; color:#3b82f6; font-weight:bold;">✓</td>
                        <td style="padding-bottom:8px; line-height:1.4;">When a relevant AI data or annotation project matches your skillset, our team contacts you directly via WhatsApp or Email.</td>
                      </tr>
                      <tr>
                        <td width="20" valign="top" style="color:#8b5cf6; font-weight:bold;">✓</td>
                        <td style="line-height:1.4;">If you need to update your contact or availability details, contact <a href="mailto:contact@zenemoo.in" style="color:#0284c7; text-decoration:none; font-weight:600;">contact@zenemoo.in</a> with your tracking ID.</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- NEED HELP -->
              <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="width:100%; background-color:#f8fafc; border:1px solid #e2e8f0; border-radius:12px;">
                <tr>
                  <td style="padding:16px;">
                    <div style="font-size:13px; font-weight:800; color:#0f172a; margin-bottom:4px;">Need Help?</div>
                    <div style="font-size:11px; color:#64748b; margin-bottom:8px;">If you have any questions, feel free to reach us:</div>
                    <div style="font-size:11px; font-family:monospace; line-height:1.8; color:#0f172a;">
                      &bull; Contact: <a href="mailto:contact@zenemoo.in" style="color:#0284c7; text-decoration:none;">contact@zenemoo.in</a><br>
                      &bull; Support: <a href="mailto:support@zenemoo.in" style="color:#0284c7; text-decoration:none;">support@zenemoo.in</a><br>
                      &bull; Website: <a href="https://www.zenemoo.in" target="_blank" style="color:#0284c7; text-decoration:none; font-weight:bold;">www.zenemoo.in</a>
                    </div>
                  </td>
                </tr>
              </table>

            </td>
          </tr>

          <!-- 6. OFFICIAL FOOTER BANNER WITH SOCIAL MEDIA ICONS -->
          <tr>
            <td style="background-color:#f8fafc; padding: 24px 32px; text-align: center; border-top: 1px solid #e2e8f0;">
              <div style="font-size:13px; font-weight:700; color:#0f172a; margin-bottom:3px;">
                Building the future with <span style="color:#0284c7;">AI and People</span>.
              </div>

              <!-- Official Real Social Media Icons -->
              <div style="margin:12px 0;">
                <a href="https://www.linkedin.com/company/zenemoo/" target="_blank" style="display:inline-block; margin:0 6px; text-decoration:none;" title="Zenemoo LinkedIn">
                  <img src="https://img.icons8.com/color/36/000000/linkedin.png" width="22" height="22" alt="LinkedIn" style="width:22px; height:22px; vertical-align:middle;">
                </a>
                <a href="https://x.com/zenemooofficial" target="_blank" style="display:inline-block; margin:0 6px; text-decoration:none;" title="Zenemoo X">
                  <img src="https://img.icons8.com/color/36/000000/twitter--v1.png" width="22" height="22" alt="X (Twitter)" style="width:22px; height:22px; vertical-align:middle;">
                </a>
                <a href="https://www.instagram.com/zenemooofficial" target="_blank" style="display:inline-block; margin:0 6px; text-decoration:none;" title="Zenemoo Instagram">
                  <img src="https://img.icons8.com/color/36/000000/instagram-new.png" width="22" height="22" alt="Instagram" style="width:22px; height:22px; vertical-align:middle;">
                </a>
                <a href="https://www.youtube.com/channel/UCj8ryPiPOeM_HrWqkNsFkTg" target="_blank" style="display:inline-block; margin:0 6px; text-decoration:none;" title="Zenemoo YouTube">
                  <img src="https://img.icons8.com/color/36/000000/youtube-play.png" width="22" height="22" alt="YouTube" style="width:22px; height:22px; vertical-align:middle;">
                </a>
                <a href="https://whatsapp.com/channel/0029Vb8VOTHGOj9eWQiiPs08" target="_blank" style="display:inline-block; margin:0 6px; text-decoration:none;" title="Zenemoo WhatsApp">
                  <img src="https://img.icons8.com/color/36/000000/whatsapp.png" width="22" height="22" alt="WhatsApp" style="width:22px; height:22px; vertical-align:middle;">
                </a>
              </div>

              <!-- Links -->
              <div style="font-size:11px; font-family:monospace; color:#64748b; margin-bottom:10px;">
                <a href="https://www.zenemoo.in/privacy" target="_blank" style="color:#0284c7; text-decoration:none;">Privacy Policy</a> &bull; 
                <a href="https://www.zenemoo.in/terms" target="_blank" style="color:#0284c7; text-decoration:none;">Terms &amp; Conditions</a> &bull; 
                <a href="https://www.zenemoo.in" target="_blank" style="color:#0284c7; text-decoration:none;">Official Site</a>
              </div>

              <div style="font-size:10px; font-family:monospace; color:#94a3b8; line-height:1.4;">
                This is an automated confirmation email from Zenemoo regarding your registration.<br>
                Please do not reply directly to this automated email.<br>
                &copy; 2026 Zenemoo Enterprise AI Data Solutions. All rights reserved.
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `;

      const sender = process.env.EMAIL_FROM || 'Zenemoo AI Network <contact@zenemoo.in>';
      await sendMailViaBrevo({
        sender,
        recipients: normalizedEmail,
        subject: `Zenemoo AI Data Network — Registration Confirmation [ID: ${registrationCode}]`,
        html: applicantHtml,
      });
    } catch (mailErr) {
      console.error('Applicant confirmation email dispatch error:', mailErr.message);
    }

    return res.status(201).json({
      success: true,
      message: 'Registration Submitted Successfully. Information securely recorded for internal project matching.',
      registrationId: registrationRecord.id,
      registrationCode: registrationCode,
    });
  } catch (err) {
    console.error('registerTalent Server Error:', err);
    return res.status(500).json({
      success: false,
      message: 'Registration submission failed. Please check details and try again.',
    });
  }
};

// In-memory cache for Admin Registrations summary statistics
let adminRegistrationsStatsCache = {
  stats: null,
  timestamp: 0,
};
const STATS_CACHE_TTL = 60 * 1000; // 60 seconds

export const invalidateAdminRegistrationsCache = () => {
  adminRegistrationsStatsCache = {
    stats: null,
    timestamp: 0,
  };
};

/**
 * ADMIN API: GET /api/talent-registration/admin/list
 * Real database-side pagination & targeted multi-filter search for authorized admins
 */
export const getRegistrationsAdmin = async (req, res) => {
  try {
    const {
      search = '',
      language = '',
      country = '',
      state = '',
      city = '',
      role = '',
      workType = '',
      availability = '',
      minCapacity = '',
      status = '',
      isArchived = 'false',
      sortField = 'created_at',
      sortOrder = 'desc',
      page = 1,
      pageSize = 25,
      limit = 25,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(100, parseInt(pageSize || limit, 10) || 25));
    const from = (pageNum - 1) * limitNum;
    const to = from + limitNum - 1;

    const EXPLICIT_COLUMNS_BASE = 'id, registration_code, full_name, gender, email, phone, country, country_code, state, city_district, preferred_contact, primary_role, availability, working_preference, status, internal_notes, internal_scoring, is_archived, created_at, updated_at, work_capabilities';
    const EXPLICIT_COLUMNS = `${EXPLICIT_COLUMNS_BASE}, date_of_birth`;

    let finalItems = [];
    let totalCount = 0;
    let queryExecutedOnDb = false;

    if (supabase) {
      try {
        // Pre-resolve language filter IDs once (batched past 1,000-row cap)
        let matchedLangIds = null;
        if (language && language.trim().length > 0 && language.toLowerCase() !== 'all' && language.toLowerCase() !== 'all languages') {
          const targetLang = sanitizePostgrestFilter(language.trim());
          const canonicalLang = sanitizePostgrestFilter(formatLanguageDisplayName(targetLang));
          const matchedLangRows = await queryAllBatched((bFrom, bTo) =>
            supabase
              .from('talent_languages')
              .select('registration_id')
              .or(`language.ilike.%${targetLang}%,language.ilike.%${canonicalLang}%`)
              .range(bFrom, bTo)
          );

          matchedLangIds = Array.from(
            new Set((matchedLangRows || []).map((r) => r.registration_id).filter(Boolean))
          );
          if (matchedLangIds.length === 0) {
            return res.status(200).json({
              success: true,
              stats: {
                total: 0,
                verified: 0,
                pending: 0,
                coordinators: 0,
                vendors: 0,
                singers: 0,
                recordingTeams: 0,
                languageCoverageCount: 0,
              },
              count: 0,
              total: 0,
              page: pageNum,
              pageSize: limitNum,
              totalPages: 1,
              data: [],
            });
          }
        }

        const buildFilteredQuery = (selectCols) => {
          let qBuilder = supabase.from('talent_registrations').select(selectCols, { count: 'exact' });

          if (isArchived === 'true') {
            qBuilder = qBuilder.eq('is_archived', true);
          } else {
            qBuilder = qBuilder.eq('is_archived', false);
          }

          if (status && status.trim().length > 0 && status.toLowerCase() !== 'all') {
            qBuilder = qBuilder.ilike('status', status.trim());
          }

          if (country && country.trim().length > 0 && country.toLowerCase() !== 'all' && country.toLowerCase() !== 'all countries') {
            qBuilder = qBuilder.ilike('country', `%${country.trim()}%`);
          }

          if (state && state.trim().length > 0 && state.toLowerCase() !== 'all' && state.toLowerCase() !== 'all states') {
            const targetState = state.replace(/\([^)]*\)/g, '').trim();
            qBuilder = qBuilder.ilike('state', `%${targetState}%`);
          }

          if (city && city.trim().length > 0) {
            qBuilder = qBuilder.ilike('city_district', `%${city.trim()}%`);
          }

          if (role && role.trim().length > 0 && role.toLowerCase() !== 'all' && role.toLowerCase() !== 'all roles') {
            let roleSearch = role.trim();
            const lowerRole = roleSearch.toLowerCase();
            if (lowerRole.startsWith('coordinator')) roleSearch = 'Coordinator';
            else if (lowerRole.startsWith('vendor') || lowerRole.startsWith('agency')) roleSearch = 'Vendor';
            else if (lowerRole.startsWith('singer') || lowerRole.startsWith('vocal')) roleSearch = 'Singer';
            else if (lowerRole.startsWith('recording')) roleSearch = 'Recording';
            else if (lowerRole.startsWith('speaker')) roleSearch = 'Speaker';
            else if (lowerRole.startsWith('individual')) roleSearch = 'Individual';
            qBuilder = qBuilder.ilike('primary_role', `%${roleSearch}%`);
          }

          if (availability && availability.trim().length > 0 && availability.toLowerCase() !== 'all') {
            qBuilder = qBuilder.ilike('availability', `%${availability.trim()}%`);
          }

          if (search && search.trim().length > 0) {
            const q = sanitizePostgrestFilter(search);
            if (q) {
              qBuilder = qBuilder.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%,country.ilike.%${q}%,state.ilike.%${q}%,city_district.ilike.%${q}%,registration_code.ilike.%${q}%,primary_role.ilike.%${q}%`);
            }
          }

          return qBuilder;
        };

        const validSortFields = ['created_at', 'full_name', 'status', 'primary_role', 'state', 'availability'];
        const sortColumn = validSortFields.includes(sortField) ? sortField : 'created_at';
        const isAscending = String(sortOrder).toLowerCase() === 'asc';

        const runPaginatedQuery = async (selectCols) => {
          // If language filter matched <= 250 IDs, run single fast DB-paginated query; if > 250 IDs, chunk .in() safely to avoid PostgREST URL limits
          if (Array.isArray(matchedLangIds) && matchedLangIds.length > 250) {
            const chunkResults = [];
            for (let cIdx = 0; cIdx < matchedLangIds.length; cIdx += 250) {
              const idSlice = matchedLangIds.slice(cIdx, cIdx + 250);
              const resChunk = await queryAllBatched((bFrom, bTo) =>
                buildFilteredQuery(selectCols).in('id', idSlice).order(sortColumn, { ascending: isAscending }).range(bFrom, bTo)
              );
              chunkResults.push(...resChunk);
            }
            chunkResults.sort((a, b) => {
              const va = a?.[sortColumn] ?? '';
              const vb = b?.[sortColumn] ?? '';
              const cmp = String(va).localeCompare(String(vb));
              return isAscending ? cmp : -cmp;
            });
            return {
              data: chunkResults.slice(from, to + 1),
              count: chunkResults.length,
              error: null,
            };
          }

          let qBuilder = buildFilteredQuery(selectCols);
          if (Array.isArray(matchedLangIds) && matchedLangIds.length > 0) {
            qBuilder = qBuilder.in('id', matchedLangIds);
          }
          return qBuilder.order(sortColumn, { ascending: isAscending }).range(from, to);
        };

        let { data: pageRecords, count: dbTotalCount, error: queryError } = await runPaginatedQuery(EXPLICIT_COLUMNS);
        if (queryError && isMissingDateOfBirthColumnError(queryError)) {
          ({ data: pageRecords, count: dbTotalCount, error: queryError } = await runPaginatedQuery(EXPLICIT_COLUMNS_BASE));
        }

        if (!queryError && Array.isArray(pageRecords)) {
          queryExecutedOnDb = true;
          totalCount = dbTotalCount || pageRecords.length;

          // 10. Query talent_languages ONLY for the current page of candidate IDs (Zero full-table language downloads!)
          const pageCandidateIds = pageRecords.map((r) => r.id).filter(Boolean);
          let pageLanguages = [];

          if (pageCandidateIds.length > 0) {
            const { data: langData, error: langError } = await supabase
              .from('talent_languages')
              .select('id, registration_id, language, proficiency, speaker_availability, capacity')
              .in('registration_id', pageCandidateIds);

            if (!langError && Array.isArray(langData)) {
              pageLanguages = langData;
            }
          }

          finalItems = pageRecords.map((reg) => {
            const candidateLangs = pageLanguages.filter((l) => String(l.registration_id) === String(reg.id));
            return {
              ...reg,
              country: reg.country || 'India',
              country_code: reg.country_code || '+91',
              languages: candidateLangs.length > 0 ? candidateLangs : (Array.isArray(reg.languages) ? reg.languages : []),
              experiences: Array.isArray(reg.experiences) ? reg.experiences : [],
            };
          });
        }
      } catch (dbErr) {
        console.warn('Supabase DB pagination query warning, falling back to disk:', dbErr.message);
      }
    }

    // Disk Fallback (if Supabase unavailable)
    if (!queryExecutedOnDb) {
      const diskItems = loadDiskRegistrations();
      let filtered = diskItems.filter((item) => {
        if (isArchived === 'true') {
          if (!item.is_archived) return false;
        } else {
          if (item.is_archived) return false;
        }

        if (status && status.trim() && status.toLowerCase() !== 'all') {
          if ((item.status || 'pending').toLowerCase() !== status.toLowerCase().trim()) return false;
        }

        if (country && country.trim() && country.toLowerCase() !== 'all' && country.toLowerCase() !== 'all countries') {
          if (!(item.country || 'India').toLowerCase().includes(country.toLowerCase().trim())) return false;
        }

        if (search && search.trim()) {
          const q = search.toLowerCase().trim();
          const text = `${item.full_name || ''} ${item.email || ''} ${item.phone || ''} ${item.country || 'India'} ${item.state || ''} ${item.city_district || ''} ${item.registration_code || ''}`.toLowerCase();
          if (!text.includes(q)) return false;
        }

        if (state && state.trim() && state.toLowerCase() !== 'all' && state.toLowerCase() !== 'all states') {
          const targetState = state.toLowerCase().replace(/\([^)]*\)/g, '').trim();
          const itemState = (item.state || '').toLowerCase().trim();
          if (!itemState.includes(targetState) && !targetState.includes(itemState)) return false;
        }

        if (city && city.trim()) {
          if (!(item.city_district || '').toLowerCase().includes(city.toLowerCase().trim())) return false;
        }

        if (role && role.trim() && role.toLowerCase() !== 'all' && role.toLowerCase() !== 'all roles') {
          let roleSearch = role.trim().toLowerCase();
          if (roleSearch.startsWith('coordinator')) roleSearch = 'coordinator';
          else if (roleSearch.startsWith('vendor') || roleSearch.startsWith('agency')) roleSearch = 'vendor';
          else if (roleSearch.startsWith('singer') || roleSearch.startsWith('vocal')) roleSearch = 'singer';
          else if (roleSearch.startsWith('recording')) roleSearch = 'recording';
          else if (roleSearch.startsWith('speaker')) roleSearch = 'speaker';
          else if (roleSearch.startsWith('individual')) roleSearch = 'individual';
          if (!(item.primary_role || '').toLowerCase().includes(roleSearch)) return false;
        }

        if (availability && availability.trim() && availability.toLowerCase() !== 'all') {
          if (!(item.availability || '').toLowerCase().includes(availability.toLowerCase().trim())) return false;
        }

        return true;
      });

      totalCount = filtered.length;
      finalItems = filtered.slice(from, to + 1).map((item) => ({
        ...item,
        country: item.country || 'India',
        country_code: item.country_code || '+91',
      }));
    }

    // Cached Summary Statistics calculation (60s TTL, zero full-table egress per list call)
    let stats = adminRegistrationsStatsCache.stats;
    const now = Date.now();
    if (!stats || now - adminRegistrationsStatsCache.timestamp > STATS_CACHE_TTL) {
      stats = {
        total: totalCount,
        verified: 0,
        pending: totalCount,
        coordinators: 0,
        vendors: 0,
        singers: 0,
        recordingTeams: 0,
        languageCoverageCount: 0,
        activeLanguages: [],
      };

      if (supabase) {
        try {
          const [verCountRes, pendCountRes, totalAllRes, coordCountRes, vendorCountRes, singerCountRes, recTeamCountRes, langRows] = await Promise.all([
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('status', 'verified').eq('is_archived', false),
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('status', 'pending').eq('is_archived', false),
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('is_archived', false),
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('is_archived', false).ilike('primary_role', '%coordinator%'),
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('is_archived', false).or('primary_role.ilike.%vendor%,primary_role.ilike.%agency%'),
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('is_archived', false).or('primary_role.ilike.%singer%,primary_role.ilike.%vocal%'),
            supabase.from('talent_registrations').select('id', { count: 'exact', head: true }).eq('is_archived', false).or('primary_role.ilike.%recording team%,primary_role.ilike.%recording_team%'),
            queryAllBatched((bFrom, bTo) => supabase.from('talent_languages').select('language').range(bFrom, bTo)),
          ]);

          stats.verified = verCountRes.count || 0;
          stats.pending = pendCountRes.count || 0;
          stats.total = totalAllRes.count || (stats.verified + stats.pending);
          stats.coordinators = coordCountRes.count || 0;
          stats.vendors = vendorCountRes.count || 0;
          stats.singers = singerCountRes.count || 0;
          stats.recordingTeams = recTeamCountRes.count || 0;

          if (Array.isArray(langRows)) {
            const uniqueLangs = new Set();
            for (const l of langRows) {
              const rawName = (l.language || '').trim();
              if (rawName && rawName.toLowerCase() !== 'other') {
                const canonical = formatLanguageDisplayName(rawName);
                if (canonical) uniqueLangs.add(canonical);
              }
            }
            stats.languageCoverageCount = uniqueLangs.size;
            stats.activeLanguages = Array.from(uniqueLangs).sort();
          }

          adminRegistrationsStatsCache = { stats, timestamp: Date.now() };
        } catch (statsErr) {
          console.warn('Error calculating talent network stats:', statsErr.message);
        }
      } else {
        // Disk fallback statistics computation
        const diskAll = loadDiskRegistrations().filter((item) => !item.is_archived);
        stats.total = diskAll.length;
        stats.verified = diskAll.filter((i) => (i.status || '').toLowerCase() === 'verified').length;
        stats.pending = diskAll.filter((i) => (i.status || 'pending').toLowerCase() === 'pending').length;

        let coordCount = 0;
        let vendorCount = 0;
        let singerCount = 0;
        let recTeamCount = 0;
        const uniqueLangs = new Set();

        for (const item of diskAll) {
          const roleStr = (item.primary_role || '').toLowerCase().trim();
          if (roleStr.includes('coordinator')) coordCount++;
          if (roleStr.includes('vendor') || roleStr.includes('agency')) vendorCount++;
          if (roleStr.includes('singer') || roleStr.includes('vocal')) singerCount++;
          if (roleStr.includes('recording team') || roleStr.includes('recording_team')) recTeamCount++;

          const langList = Array.isArray(item.languages) ? item.languages : [];
          for (const l of langList) {
            const raw = typeof l === 'string' ? l : (l?.language || '');
            if (raw && raw.toLowerCase() !== 'other') {
              const canonical = formatLanguageDisplayName(raw);
              if (canonical) uniqueLangs.add(canonical);
            }
          }
        }

        stats.coordinators = coordCount;
        stats.vendors = vendorCount;
        stats.singers = singerCount;
        stats.recordingTeams = recTeamCount;
        stats.languageCoverageCount = uniqueLangs.size;
        stats.activeLanguages = Array.from(uniqueLangs).sort();
      }

      adminRegistrationsStatsCache = {
        stats,
        timestamp: now,
      };
    }

    const totalPages = Math.max(1, Math.ceil(totalCount / limitNum));

    return res.status(200).json({
      success: true,
      stats,
      count: finalItems.length,
      total: totalCount,
      page: pageNum,
      pageSize: limitNum,
      totalPages,
      data: finalItems,
    });
  } catch (err) {
    console.error('getRegistrationsAdmin Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch talent network registrations.' });
  }
};

/**
 * ADMIN API: GET /api/talent-registration/admin/detail/:id
 */
export const getRegistrationByIdAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    let record = null;

    if (supabase) {
      try {
        const isUuid = typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
        let query = supabase.from('talent_registrations').select('*');
        if (isUuid) {
          query = query.eq('id', id);
        } else {
          const cleanId = sanitizePostgrestExact(id);
          if (cleanId) {
            query = query.or(`registration_code.eq.${cleanId},email.eq.${cleanId.toLowerCase()}`);
          }
        }

        const { data: dbRec } = await query.maybeSingle();
        if (dbRec) {
          record = dbRec;
          const targetId = record.id;
          // Targeted single-candidate relational lookups (Zero full-table scans!)
          const [langsRes, expsRes, notesRes] = await Promise.all([
            supabase.from('talent_languages').select('*').eq('registration_id', targetId).order('created_at', { ascending: true }),
            supabase.from('talent_experiences').select('*').eq('registration_id', targetId).order('created_at', { ascending: true }),
            supabase.from('talent_admin_notes').select('*').eq('registration_id', targetId).order('created_at', { ascending: false }),
          ]);

          record.languages = langsRes.data || [];
          record.experiences = expsRes.data || [];
          record.admin_notes_history = notesRes.data || [];
        }
      } catch (e) {
        console.warn('Supabase targeted single candidate query warning:', e.message);
      }
    }

    if (!record) {
      const diskList = loadDiskRegistrations();
      record = diskList.find((r) => r.id === id || r.registration_code === id || (r.email || '').toLowerCase() === id.toLowerCase()) || null;
    }

    if (!record) {
      return res.status(404).json({ success: false, message: 'Talent registration record not found.' });
    }

    record = {
      ...record,
      country: record.country || 'India',
      country_code: record.country_code || '+91',
    };

    return res.status(200).json({ success: true, data: record });
  } catch (err) {
    console.error('getRegistrationByIdAdmin Error:', err);
    return res.status(500).json({ success: false, message: 'Error retrieving profile detail.' });
  }
};

/**
 * ADMIN API: PATCH /api/talent-registration/admin/status/:id
 */
export const updateRegistrationAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const { status, internal_notes, internal_scoring, is_archived } = req.body;

    const updates = {
      updated_at: new Date().toISOString(),
    };
    if (status) updates.status = status;
    if (internal_notes !== undefined) updates.internal_notes = internal_notes;
    if (internal_scoring !== undefined) updates.internal_scoring = Number(internal_scoring);
    if (is_archived !== undefined) updates.is_archived = Boolean(is_archived);

    try {
      await supabaseService.update('talent_registrations', id, updates);
    } catch (e) {}

    // Also update local disk
    const diskList = loadDiskRegistrations();
    const idx = diskList.findIndex((r) => r.id === id);
    if (idx !== -1) {
      diskList[idx] = { ...diskList[idx], ...updates };
      saveDiskRegistrations(diskList);
    }

    // Invalidate list cache
    invalidateAdminRegistrationsCache();

    return res.status(200).json({ success: true, message: 'Profile updated successfully.', updates });
  } catch (err) {
    console.error('updateRegistrationAdmin Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update profile status.' });
  }
};

/**
 * ADMIN API: POST /api/talent-registration/admin/note/:id
 */
export const addAdminNote = async (req, res) => {
  try {
    const { id } = req.params;
    const { note } = req.body;
    const adminEmail = req.user?.email || 'admin@zenemoo.in';

    if (!note || !note.trim()) {
      return res.status(400).json({ success: false, message: 'Note text cannot be empty.' });
    }

    const notePayload = {
      registration_id: id,
      admin_email: adminEmail,
      note: note.trim(),
      created_at: new Date().toISOString(),
    };

    try {
      await supabaseService.insert('talent_admin_notes', notePayload);
    } catch (e) {}

    // Update disk note history
    const diskList = loadDiskRegistrations();
    const idx = diskList.findIndex((r) => r.id === id);
    if (idx !== -1) {
      if (!diskList[idx].admin_notes_history) diskList[idx].admin_notes_history = [];
      diskList[idx].admin_notes_history.push(notePayload);
      saveDiskRegistrations(diskList);
    }

    // Invalidate list cache
    invalidateAdminRegistrationsCache();

    return res.status(200).json({ success: true, message: 'Admin note added.', notePayload });
  } catch (err) {
    console.error('addAdminNote Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to add admin note.' });
  }
};

/**
 * ADMIN API: GET /api/talent-registration/admin/export
 * Download CSV export of matching resources
 */
export const exportRegistrationsAdmin = async (req, res) => {
  try {
    const diskList = loadDiskRegistrations();

    const headers = [
      'ID',
      'Full Name',
      'Gender',
      'Date of Birth',
      'Email',
      'Phone',
      'Country',
      'Country Code',
      'State / Province',
      'City / District / Locality',
      'Preferred Contact',
      'Role',
      'Languages & Capacity',
      'Work Capabilities',
      'Availability',
      'Status',
      'Submitted Date',
    ];

    const rows = diskList.map((item) => {
      const langSummary = (item.languages || [])
        .map((l) => `${l.language} (${l.proficiency}, cap:${l.capacity})`)
        .join('; ');
      const caps = (item.work_capabilities || []).join('; ');

      return [
        `"${item.id}"`,
        `"${(item.full_name || '').replace(/"/g, '""')}"`,
        `"${item.gender || ''}"`,
        `"${item.date_of_birth || ''}"`,
        `"${(item.email || '').replace(/"/g, '""')}"`,
        `"${item.phone || ''}"`,
        `"${(item.country || 'India').replace(/"/g, '""')}"`,
        `"${item.country_code || '+91'}"`,
        `"${(item.state || '').replace(/"/g, '""')}"`,
        `"${(item.city_district || '').replace(/"/g, '""')}"`,
        `"${item.preferred_contact || ''}"`,
        `"${(item.primary_role || '').replace(/"/g, '""')}"`,
        `"${langSummary.replace(/"/g, '""')}"`,
        `"${caps.replace(/"/g, '""')}"`,
        `"${item.availability || ''}"`,
        `"${item.status || 'pending'}"`,
        `"${item.created_at || ''}"`,
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=zenemoo_talent_network_${Date.now()}.csv`);
    return res.status(200).send(csvContent);
  } catch (err) {
    console.error('exportRegistrationsAdmin Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to generate CSV export.' });
  }
};

/**
 * ADMIN API: DELETE /api/talent-registration/admin/delete/:id
 * Permanently delete candidate registration from Supabase DB & local disk
 */
export const deleteRegistrationAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) {
      return res.status(400).json({ success: false, message: 'Registration ID parameter is required.' });
    }

    // 1. Delete child & parent rows in Supabase Database with targeted query (No full-table scans!)
    try {
      let targetId = id;
      let targetCode = null;

      if (supabase) {
        const isUuid = typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
        let query = supabase.from('talent_registrations').select('id, registration_code');
        if (isUuid) {
          query = query.eq('id', id);
        } else {
          const cleanId = sanitizePostgrestExact(id);
          if (cleanId) {
            query = query.or(`registration_code.eq.${cleanId},email.eq.${cleanId.toLowerCase()}`);
          }
        }
        const { data: targetRec } = await query.maybeSingle();
        if (targetRec) {
          targetId = targetRec.id;
          targetCode = targetRec.registration_code;
        }
      }

      await supabaseService.deleteByField('talent_languages', 'registration_id', targetId).catch(() => {});
      await supabaseService.deleteByField('talent_experiences', 'registration_id', targetId).catch(() => {});
      await supabaseService.deleteByField('talent_admin_notes', 'registration_id', targetId).catch(() => {});
      await supabaseService.delete('talent_registrations', targetId).catch(() => {});

      if (targetCode) {
        await supabaseService.deleteByField('talent_registrations', 'registration_code', targetCode).catch(() => {});
      }
    } catch (dbErr) {
      console.warn('Supabase delete error (continuing local disk delete):', dbErr.message);
    }

    // 2. Delete from Local Disk persistent store
    const diskList = loadDiskRegistrations();
    const filteredDisk = diskList.filter(
      (item) => item.id !== id && item.registration_code !== id && (item.email || '').toLowerCase() !== id.toLowerCase()
    );
    saveDiskRegistrations(filteredDisk);

    // Invalidate list cache
    invalidateAdminRegistrationsCache();

    return res.status(200).json({
      success: true,
      message: 'Registration record permanently deleted from database and local disk.',
    });
  } catch (err) {
    console.error('deleteRegistrationAdmin Error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete registration record.',
    });
  }
};

// ── SUPPORTED LANGUAGES & CANDIDATE PROFILE EDIT CONTROLLERS ──
const PERSISTENT_LANGUAGES_PATH = path.join(__dirname, '../database/talent_supported_languages.json');

const DEFAULT_SUPPORTED_LANGUAGES = [
  'Adi',
  'Aka (Hrusso)',
  'Anal',
  'Angami',
  'Angika',
  'Ao',
  'Apatani',
  'Arabic',
  'Assamese',
  'Awadhi',
  'Badaga',
  'Baghelkhandi / Bagheli',
  'Bagri',
  'Balti',
  'Banjari / Lambadi',
  'Beary',
  'Bengali',
  'Bhili / Bhilodi',
  'Bhojpuri',
  'Bhumij',
  'Bhutia',
  'Bishnupriya Manipuri',
  'Bodo',
  'Bundelkhandi / Bundeli',
  'Chakhesang / Chokri',
  'Chakma',
  'Chang',
  'Chhattisgarhi',
  'Coorgi / Kodava',
  'Dangi',
  'Deori',
  'Dhundhari',
  'Dimasa',
  'Dogri',
  'English',
  'Gadaba',
  'Gangte',
  'Garhwali',
  'Garo',
  'Gondi',
  'Gujarati',
  'Hajong',
  'Halbi',
  'Harauti',
  'Haryanvi',
  'Hindi',
  'Hmar',
  'Ho',
  'Jaintia / Pnar',
  'Jaunsari',
  'Juang',
  'Kabui / Rongmei',
  'Kangri',
  'Kannada',
  'Karbi',
  'Kashmiri',
  'Khandeshi',
  'Kharia',
  'Khasi',
  'Khortha',
  'Kinnauri',
  'Kokborok (Tripuri)',
  'Kolami',
  'Kom',
  'Konkani',
  'Konyak',
  'Korku',
  'Koya',
  'Kui',
  'Kumaoni',
  'Kurukh / Oraon',
  'Kuvi',
  'Ladakhi',
  'Lepcha',
  'Limbu',
  'Lotha',
  'Magahi / Magadhi',
  'Maithili',
  'Malayalam',
  'Malto / Paharia',
  'Malvi',
  'Mandeali',
  'Manipuri (Meitei)',
  'Mao',
  'Marathi',
  'Marwari',
  'Mewari',
  'Mewati',
  'Mishmi',
  'Mizo (Lushai)',
  'Monpa',
  'Munda',
  'Mundari',
  'Nagpuri / Sadri',
  'Nepali',
  'Nicobarese',
  'Nimadi',
  'Nishi / Nyishi',
  'Nocte',
  'Odia',
  'Paite',
  'Phom',
  'Punjabi',
  'Rabha',
  'Rajasthani',
  'Rajbanshi / Kamtapuri',
  'Rengma',
  'Sangtam',
  'Sanskrit',
  'Santali',
  'Sherpa',
  'Sindhi',
  'Sora',
  'Sumi / Sema',
  'Tagin',
  'Tamang',
  'Tamil',
  'Tangkhul',
  'Tangsa',
  'Telugu',
  'Thado / Kuki',
  'Tiwa / Lalung',
  'Tulu',
  'Vaiphei',
  'Wagdi',
  'Wancho',
  'Yimkhiung',
  'Zeliang',
  'Other',
].map((lang, idx) => ({
  id: `lang_${idx + 1}`,
  language: lang,
  code: lang === 'Other' ? 'OTH' : lang.replace(/[^a-zA-Z]/g, '').substring(0, 3).toUpperCase(),
  status: 'active',
}));

const loadDiskSupportedLanguages = () => {
  try {
    if (fs.existsSync(PERSISTENT_LANGUAGES_PATH)) {
      const data = fs.readFileSync(PERSISTENT_LANGUAGES_PATH, 'utf-8');
      if (data) return JSON.parse(data);
    }
  } catch (e) {
    console.warn('Error reading talent_supported_languages.json:', e.message);
  }
  saveDiskSupportedLanguages(DEFAULT_SUPPORTED_LANGUAGES);
  return DEFAULT_SUPPORTED_LANGUAGES;
};

const saveDiskSupportedLanguages = (list) => {
  try {
    const dir = path.dirname(PERSISTENT_LANGUAGES_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(PERSISTENT_LANGUAGES_PATH, JSON.stringify(list, null, 2), 'utf-8');
  } catch (e) {
    console.warn('Error writing talent_supported_languages.json:', e.message);
  }
};

/**
 * ADMIN API: GET /api/talent-registration/admin/analytics
 * Returns complete aggregated & raw data for Network Analytics & Language Directory
 * 100% read-only, non-destructive, parameterized queries without exposing sensitive personal info.
 */
export const getNetworkAnalyticsAdmin = async (req, res) => {
  try {
    const now = Date.now();
    if (networkAnalyticsCache.data && now - networkAnalyticsCache.timestamp < ANALYTICS_CACHE_TTL_MS) {
      return res.status(200).json({
        success: true,
        total: networkAnalyticsCache.data.length,
        data: networkAnalyticsCache.data,
        cached: true,
      });
    }

    const EXPLICIT_ANALYTICS_COLUMNS = 'id, registration_code, full_name, gender, country, country_code, state, city_district, primary_role, availability, working_preference, status, is_archived, created_at, work_capabilities';

    let registrations = [];

    if (supabase) {
      try {
        const [records, allLanguages] = await Promise.all([
          queryAllBatched((bFrom, bTo) =>
            supabase
              .from('talent_registrations')
              .select(EXPLICIT_ANALYTICS_COLUMNS)
              .eq('is_archived', false)
              .order('created_at', { ascending: false })
              .range(bFrom, bTo)
          ),
          queryAllBatched((bFrom, bTo) =>
            supabase
              .from('talent_languages')
              .select('id, registration_id, language, proficiency, speaker_availability, capacity')
              .range(bFrom, bTo)
          ).catch(() => []),
        ]);

        if (Array.isArray(records)) {
          const langMap = new Map();
          if (Array.isArray(allLanguages)) {
            for (const l of allLanguages) {
              const regId = String(l.registration_id);
              if (!langMap.has(regId)) langMap.set(regId, []);
              langMap.get(regId).push(l);
            }
          }

          registrations = records.map((r) => ({
            ...r,
            country: r.country || 'India',
            country_code: r.country_code || '+91',
            languages: langMap.get(String(r.id)) || (Array.isArray(r.languages) ? r.languages : []),
            work_capabilities: Array.isArray(r.work_capabilities) ? r.work_capabilities : [],
          }));
        }
      } catch (dbErr) {
        console.warn('Analytics Supabase query error, fallback to disk:', dbErr.message);
      }
    }

    if (registrations.length === 0) {
      const diskItems = loadDiskRegistrations();
      registrations = diskItems
        .filter((r) => !r.is_archived)
        .map((r) => ({
          id: r.id,
          registration_code: r.registration_code,
          full_name: r.full_name,
          gender: r.gender,
          country: r.country || 'India',
          country_code: r.country_code || '+91',
          state: r.state || '',
          city_district: r.city_district || '',
          primary_role: r.primary_role || '',
          availability: r.availability || '',
          working_preference: r.working_preference || '',
          status: r.status || 'pending',
          is_archived: Boolean(r.is_archived),
          created_at: r.created_at,
          work_capabilities: Array.isArray(r.work_capabilities) ? r.work_capabilities : [],
          languages: Array.isArray(r.languages) ? r.languages : [],
        }));
    }

    networkAnalyticsCache = { data: registrations, timestamp: Date.now() };

    return res.status(200).json({
      success: true,
      total: registrations.length,
      data: registrations,
    });
  } catch (err) {
    console.error('getNetworkAnalyticsAdmin Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch network analytics data.' });
  }
};

/**
 * PUBLIC & ADMIN API: GET /api/talent-registration/supported-languages
 */
export const getSupportedLanguages = async (req, res) => {
  try {
    let list = [];
    try {
      list = await supabaseService.selectAll('talent_supported_languages', 'language', true);
    } catch (e) {}

    if (!Array.isArray(list) || list.length === 0) {
      list = loadDiskSupportedLanguages();
    }

    return res.status(200).json({ success: true, data: list });
  } catch (err) {
    return res.status(200).json({ success: true, data: loadDiskSupportedLanguages() });
  }
};


/**
 * ADMIN API: POST /api/talent-registration/admin/languages
 */
export const addAdminSupportedLanguage = async (req, res) => {
  try {
    const { language, code = '', status = 'active' } = req.body;
    if (!language || !language.trim()) {
      return res.status(400).json({ success: false, message: 'Language name is required.' });
    }

    const cleanLang = formatLanguageDisplayName(language);
    const langKey = normalizeLanguageKey(cleanLang);

    const diskList = loadDiskSupportedLanguages();
    const duplicate = diskList.find((l) => normalizeLanguageKey(l.language) === langKey);
    if (duplicate) {
      return res.status(400).json({ success: false, message: 'Language already exists.' });
    }

    // Also check Supabase table case-insensitively
    try {
      const dbLangs = await supabaseService.selectAll('talent_supported_languages').catch(() => []);
      const dbDuplicate = (dbLangs || []).find((l) => normalizeLanguageKey(l.language) === langKey);
      if (dbDuplicate) {
        return res.status(400).json({ success: false, message: 'Language already exists.' });
      }
    } catch (e) {}

    const newLangItem = {
      id: `lang_${Date.now()}`,
      language: cleanLang,
      code: code.trim().toUpperCase(),
      status: status === 'inactive' ? 'inactive' : 'active',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    try {
      await supabaseService.insert('talent_supported_languages', newLangItem);
    } catch (e) {}

    diskList.push(newLangItem);
    saveDiskSupportedLanguages(diskList);

    return res.status(201).json({ success: true, message: `Language "${cleanLang}" added successfully.`, data: newLangItem });
  } catch (err) {
    console.error('addAdminSupportedLanguage Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to add supported language.' });
  }
};

/**
 * ADMIN API: PUT /api/talent-registration/admin/languages/:id
 */
export const updateAdminSupportedLanguage = async (req, res) => {
  try {
    const { id } = req.params;
    const { language, code, status } = req.body;

    const diskList = loadDiskSupportedLanguages();
    const idx = diskList.findIndex((l) => l.id === id || l.language.toLowerCase() === id.toLowerCase());
    if (idx === -1) {
      return res.status(404).json({ success: false, message: 'Supported language record not found.' });
    }

    const updates = {
      updated_at: new Date().toISOString(),
    };
    if (language) updates.language = language.trim();
    if (code !== undefined) updates.code = code.trim().toUpperCase();
    if (status) updates.status = status;

    diskList[idx] = { ...diskList[idx], ...updates };
    saveDiskSupportedLanguages(diskList);

    try {
      await supabaseService.update('talent_supported_languages', diskList[idx].id, updates);
    } catch (e) {}

    return res.status(200).json({ success: true, message: 'Supported language updated.', data: diskList[idx] });
  } catch (err) {
    console.error('updateAdminSupportedLanguage Error:', err);
    return res.status(500).json({ success: false, message: 'Failed to update supported language.' });
  }
};

/**
 * ADMIN API: PUT /api/talent-registration/admin/update-profile/:id
 * Full candidate profile editing with audit logging
 */
export const updateAdminCandidateProfile = async (req, res) => {
  try {
    const { id } = req.params;
    const adminEmail = req.user?.email || 'admin@zenemoo.in';
    const body = req.body || {};

    const {
      full_name,
      email,
      phone,
      country,
      country_code,
      gender,
      date_of_birth,
      dateOfBirth,
      state,
      city_district,
      preferred_contact,
      primary_role,
      role_details,
      work_capabilities,
      availability,
      working_preference,
      languages,
      experiences,
      equipment_resources,
      additional_info,
      status,
      internal_notes,
      internal_scoring,
    } = body;

    const isUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
    const searchId = String(id || '').trim().toLowerCase();

    // 1. Load from Disk
    const diskList = loadDiskRegistrations();
    let candidateIdx = -1;
    if (Array.isArray(diskList)) {
      candidateIdx = diskList.findIndex(
        (r) =>
          r &&
          (String(r.id || '').toLowerCase() === searchId ||
            String(r.registration_code || '').toLowerCase() === searchId ||
            String(r.email || '').toLowerCase() === searchId)
      );
    }

    // 2. Load from Supabase DB fallback with targeted single lookup
    let dbRecord = null;
    try {
      if (supabase) {
        let query = supabase.from('talent_registrations').select('*');
        if (isUuid(searchId)) {
          query = query.eq('id', searchId);
        } else {
          const cleanSearchId = sanitizePostgrestExact(searchId);
          if (cleanSearchId) {
            query = query.or(`registration_code.eq.${cleanSearchId},email.eq.${cleanSearchId}`);
          }
        }
        const { data: matched } = await query.maybeSingle();
        if (matched) dbRecord = matched;
      }
    } catch (e) {}

    if (candidateIdx === -1 && !dbRecord) {
      return res.status(404).json({ success: false, message: 'Candidate record not found.' });
    }

    const oldRecord = candidateIdx !== -1 ? diskList[candidateIdx] : (dbRecord || {});

    // Resolve real Supabase UUID for DB queries
    let realUuid = isUuid(oldRecord?.id) ? oldRecord.id : null;

    const rawDobInput = date_of_birth !== undefined ? date_of_birth : dateOfBirth;
    let resolvedDobUpdate;
    if (rawDobInput !== undefined) {
      const dobCheck = normalizeValidDateOfBirth(rawDobInput);
      if (dobCheck.error) {
        return res.status(400).json({ success: false, message: dobCheck.error });
      }
      resolvedDobUpdate = dobCheck.value;
    }

    const changedFields = [];
    if (full_name && full_name !== oldRecord.full_name) changedFields.push(`Name ("${oldRecord.full_name || ''}" -> "${full_name}")`);
    if (email && email !== oldRecord.email) changedFields.push(`Email ("${oldRecord.email || ''}" -> "${email}")`);
    if (phone && phone !== oldRecord.phone) changedFields.push(`Phone ("${oldRecord.phone || ''}" -> "${phone}")`);
    if (country && country !== (oldRecord.country || 'India')) changedFields.push(`Country ("${oldRecord.country || 'India'}" -> "${country}")`);
    if (gender && gender !== oldRecord.gender) changedFields.push(`Gender ("${oldRecord.gender || ''}" -> "${gender}")`);
    if (resolvedDobUpdate !== undefined && resolvedDobUpdate !== (oldRecord.date_of_birth || null)) {
      changedFields.push(`Date of Birth ("${oldRecord.date_of_birth || ''}" -> "${resolvedDobUpdate || ''}")`);
    }
    if (state !== undefined && state !== oldRecord.state) changedFields.push(`State ("${oldRecord.state || ''}" -> "${state}")`);
    if (city_district && city_district !== oldRecord.city_district) changedFields.push(`City ("${oldRecord.city_district || ''}" -> "${city_district}")`);
    if (primary_role && primary_role !== oldRecord.primary_role) changedFields.push(`Role ("${oldRecord.primary_role || ''}" -> "${primary_role}")`);
    if (Array.isArray(languages)) changedFields.push(`Languages updated (${languages.length} configured)`);
    if (work_capabilities) changedFields.push(`Work Capabilities updated`);
    if (availability && availability !== oldRecord.availability) changedFields.push(`Availability ("${oldRecord.availability || ''}" -> "${availability}")`);

    const updatedRecord = {
      ...oldRecord,
      updated_at: new Date().toISOString(),
    };

    if (full_name) updatedRecord.full_name = String(full_name).trim();
    if (email) updatedRecord.email = String(email).trim().toLowerCase();
    if (phone) updatedRecord.phone = String(phone).trim();
    if (country) updatedRecord.country = String(country).trim();
    if (country_code) updatedRecord.country_code = String(country_code).trim();
    if (gender) updatedRecord.gender = gender;
    if (resolvedDobUpdate !== undefined) updatedRecord.date_of_birth = resolvedDobUpdate;
    if (state !== undefined) updatedRecord.state = String(state).trim();
    if (city_district) updatedRecord.city_district = String(city_district).trim();
    if (preferred_contact) updatedRecord.preferred_contact = preferred_contact;
    if (primary_role) updatedRecord.primary_role = primary_role;
    if (role_details) updatedRecord.role_details = role_details;
    if (work_capabilities) updatedRecord.work_capabilities = work_capabilities;
    if (availability) updatedRecord.availability = availability;
    if (working_preference) updatedRecord.working_preference = working_preference;

    if (Array.isArray(languages)) {
      updatedRecord.languages = languages.map((l) => {
        if (!l) return { language: 'Unspecified', proficiency: 'Native', speaker_availability: 'I am a native speaker', capacity: 1 };
        if (typeof l === 'string') {
          return { language: l, proficiency: 'Native', speaker_availability: 'I am a native speaker', capacity: 1 };
        }
        return {
          language: l.language || l.name || 'Unspecified',
          proficiency: l.proficiency || 'Native',
          speaker_availability: l.speaker_availability || l.speakerAvailability || 'I am a native speaker',
          capacity: Number(l.capacity) || 1,
        };
      });
    }

    if (experiences !== undefined && Array.isArray(experiences)) updatedRecord.experiences = experiences;
    if (equipment_resources !== undefined) updatedRecord.equipment_resources = equipment_resources;
    if (additional_info !== undefined) updatedRecord.additional_info = additional_info;
    if (status !== undefined) updatedRecord.status = status;
    if (internal_notes !== undefined) updatedRecord.internal_notes = internal_notes;
    if (internal_scoring !== undefined) updatedRecord.internal_scoring = Number(internal_scoring);

    // Record Audit Log
    if (changedFields.length > 0) {
      const auditNote = {
        registration_id: realUuid || oldRecord.id || id,
        admin_email: adminEmail,
        note: `[AUDIT LOG] Candidate profile updated by ${adminEmail}: ${changedFields.join('; ')}`,
        created_at: new Date().toISOString(),
      };

      if (!Array.isArray(updatedRecord.admin_notes_history)) {
        updatedRecord.admin_notes_history = [];
      }
      updatedRecord.admin_notes_history.unshift(auditNote);

      if (realUuid) {
        try {
          await supabaseService.insert('talent_admin_notes', auditNote).catch(() => {});
        } catch (e) {}
      }
    }

    if (candidateIdx !== -1) {
      diskList[candidateIdx] = updatedRecord;
    } else {
      diskList.unshift(updatedRecord);
    }
    saveDiskRegistrations(diskList);

    try {
      const dbUpdatePayload = {
        full_name: updatedRecord.full_name,
        email: updatedRecord.email,
        phone: updatedRecord.phone,
        country: updatedRecord.country || 'India',
        country_code: updatedRecord.country_code || '+91',
        gender: updatedRecord.gender,
        ...(updatedRecord.date_of_birth !== undefined ? { date_of_birth: updatedRecord.date_of_birth } : {}),
        state: updatedRecord.state,
        city_district: updatedRecord.city_district,
        preferred_contact: updatedRecord.preferred_contact,
        primary_role: updatedRecord.primary_role,
        role_details: updatedRecord.role_details,
        work_capabilities: updatedRecord.work_capabilities,
        availability: updatedRecord.availability,
        working_preference: updatedRecord.working_preference,
        equipment_resources: updatedRecord.equipment_resources,
        additional_info: updatedRecord.additional_info,
        status: updatedRecord.status,
        internal_notes: updatedRecord.internal_notes,
        internal_scoring: updatedRecord.internal_scoring,
        updated_at: updatedRecord.updated_at,
      };

      if (realUuid) {
        try {
          await supabaseService.update('talent_registrations', realUuid, dbUpdatePayload);
        } catch (updateErr) {
          if (isMissingDateOfBirthColumnError(updateErr)) {
            const { date_of_birth: _omittedDob, ...fallbackPayload } = dbUpdatePayload;
            await supabaseService.update('talent_registrations', realUuid, fallbackPayload).catch(() => {});
          }
        }

        if (Array.isArray(languages)) {
          await supabaseService.deleteByField('talent_languages', 'registration_id', realUuid).catch(() => {});
          for (const l of updatedRecord.languages) {
            await supabaseService.insert('talent_languages', {
              registration_id: realUuid,
              language: l.language,
              proficiency: l.proficiency,
              speaker_availability: l.speaker_availability,
              capacity: l.capacity,
            }).catch(() => {});
          }
        }

        if (Array.isArray(experiences)) {
          await supabaseService.deleteByField('talent_experiences', 'registration_id', realUuid).catch(() => {});
          for (const e of experiences) {
            await supabaseService.insert('talent_experiences', {
              registration_id: realUuid,
              project_company_name: e?.projectName || e?.project_company_name || '',
              type_of_work: e?.typeOfWork || e?.type_of_work || '',
              languages_used: e?.languagesUsed || e?.languages_used || '',
              work_volume: e?.workVolume || e?.work_volume || '',
              duration: e?.duration || '',
              description: e?.description || '',
            }).catch(() => {});
          }
        }
      }
    } catch (e) {
      console.warn('Supabase sync warning:', e.message);
    }

    invalidateAdminRegistrationsCache();
    return res.status(200).json({ success: true, message: 'Candidate profile updated successfully.', data: updatedRecord });
  } catch (err) {
    console.error('updateAdminCandidateProfile Error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to update candidate profile: ' + (err?.message || String(err)),
      errorDetails: err?.stack || String(err),
    });
  }
};



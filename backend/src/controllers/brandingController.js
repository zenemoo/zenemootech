import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { cloudinaryService } from '../services/cloudinaryService.js';
import { supabaseService } from '../services/supabaseService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PERSISTENT_FILE_PATH = path.join(__dirname, '../database/active_logo.json');

const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/svg+xml'];
const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'svg'];
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const ASSET_TYPE_BASE = 'site_logo';
const ASSET_TYPE_SCHEDULED = 'site_logo_scheduled';

const DEFAULT_LOGO_PAYLOAD = {
  id: 'default_brandmark',
  url: '/assets/logo.png',
  secure_url: '/assets/logo.png',
  publicId: '',
  cloudinary_public_id: '',
  altText: 'Zenemoo official site logo',
  title: 'Zenemoo Official Logo',
  seo_filename: 'zenemoo-official-logo.png',
  original_filename: 'logo.png',
  format: 'png',
  width: 512,
  height: 512,
  fileSize: '15.4 KB',
  isActive: false,
  isDefault: true,
  isScheduled: false,
  updated_at: new Date().toISOString(),
};

// ── Schedule Metadata Helpers (stored inside existing site_branding.version column) ──

export const parseScheduleMeta = (rawVersion) => {
  if (!rawVersion || typeof rawVersion !== 'string') return null;
  const trimmed = rawVersion.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && (parsed.startAt || parsed.endAt)) {
      return {
        startAt: String(parsed.startAt || ''),
        endAt: String(parsed.endAt || ''),
        altText: parsed.altText ? String(parsed.altText) : 'Zenemoo festive site logo',
        priority: Number(parsed.priority) || 1,
        timezone: parsed.timezone || 'Asia/Kolkata',
      };
    }
  } catch (_) {}
  return null;
};

export const normalizeIsoTimestamp = (rawInput) => {
  if (!rawInput || typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // If plain YYYY-MM-DD or YYYY-MM-DDTHH:mm without timezone, interpret cleanly as IST (+05:30)
  let candidate = trimmed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    candidate = `${trimmed}T00:00:00+05:30`;
  } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
    candidate = trimmed.length === 16 ? `${trimmed}:00+05:30` : `${trimmed}+05:30`;
  }

  const ms = Date.parse(candidate);
  if (Number.isNaN(ms)) return null;
  return { iso: candidate, ms };
};

export const computeScheduleStatus = (startAt, endAt, isEnabled = true, nowMs = Date.now()) => {
  if (!isEnabled) return 'paused';
  const startMs = Date.parse(startAt);
  const endMs = Date.parse(endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'paused';
  if (nowMs < startMs) return 'upcoming';
  if (nowMs > endMs) return 'ended';
  return 'live';
};

const formatFileSize = (record) => {
  if (record?.bytes) return `${(Number(record.bytes) / 1024).toFixed(1)} KB`;
  if (record?.fileSize) return record.fileSize;
  return record?.cloudinary_public_id ? 'CDN Asset' : 'URL Asset';
};

const normalizeBaseLogoRecord = (r) => {
  if (!r || !(r.cloudinary_secure_url || r.url)) return null;
  const secureUrl = r.cloudinary_secure_url || r.url;
  const pubId = r.cloudinary_public_id || r.public_id || '';
  return {
    id: r.id,
    url: secureUrl,
    secure_url: secureUrl,
    publicId: pubId,
    cloudinary_public_id: pubId,
    altText: r.alt_text || r.altText || 'Zenemoo official site logo',
    title: r.asset_name || r.title || 'Zenemoo Official Logo',
    seo_filename: r.seo_filename || 'zenemoo-official-logo.png',
    original_filename: r.original_filename || 'logo.png',
    format: r.format || 'png',
    width: r.width || 0,
    height: r.height || 0,
    fileSize: formatFileSize(r),
    isActive: r.is_active === true || r.is_active === 'true',
    isDefault: false,
    isScheduled: false,
    created_at: r.created_at || new Date().toISOString(),
    updated_at: r.updated_at || new Date().toISOString(),
  };
};

const normalizeScheduledRecord = (r, nowMs = Date.now()) => {
  if (!r || !(r.cloudinary_secure_url || r.url)) return null;
  const meta = parseScheduleMeta(r.version) || {
    startAt: r.startAt || '',
    endAt: r.endAt || '',
    altText: r.alt_text || r.altText || 'Zenemoo festive site logo',
    priority: 1,
    timezone: 'Asia/Kolkata',
  };
  const secureUrl = r.cloudinary_secure_url || r.url;
  const pubId = r.cloudinary_public_id || r.public_id || '';
  const isEnabled = r.is_active === true || r.is_active === 'true';
  const status = computeScheduleStatus(meta.startAt, meta.endAt, isEnabled, nowMs);

  return {
    id: r.id,
    title: r.asset_name || r.title || 'Scheduled Festival Logo',
    url: secureUrl,
    secure_url: secureUrl,
    publicId: pubId,
    cloudinary_public_id: pubId,
    altText: meta.altText || 'Zenemoo festive site logo',
    format: r.format || 'png',
    width: r.width || 0,
    height: r.height || 0,
    fileSize: formatFileSize(r),
    isEnabled,
    isActive: status === 'live',
    isDefault: false,
    isScheduled: true,
    campaignName: r.asset_name || r.title || 'Scheduled Festival Logo',
    scheduleStartAt: meta.startAt,
    scheduleEndAt: meta.endAt,
    priority: meta.priority || 1,
    status, // 'live' | 'upcoming' | 'paused' | 'ended'
    created_at: r.created_at || new Date().toISOString(),
    updated_at: r.updated_at || new Date().toISOString(),
  };
};

// ── Disk Persistence (Survives Restarts & Offline Fallback) ──

const loadDiskBrandingState = () => {
  try {
    if (fs.existsSync(PERSISTENT_FILE_PATH)) {
      const raw = fs.readFileSync(PERSISTENT_FILE_PATH, 'utf-8');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (parsed.baseLogo !== undefined || Array.isArray(parsed.schedules))) {
          return {
            baseLogo: parsed.baseLogo || null,
            schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
          };
        }
        // Backward compatibility with legacy single-logo active_logo.json format
        if (parsed && parsed.isActive === true && (parsed.url || parsed.secure_url) && !parsed.isDefault) {
          return { baseLogo: parsed, schedules: [] };
        }
      }
    }
  } catch (e) {
    console.warn('Error reading active_logo.json persistent file:', e.message);
  }
  return { baseLogo: null, schedules: [] };
};

const saveDiskBrandingState = ({ baseLogo = null, schedules = [] }) => {
  try {
    const dir = path.dirname(PERSISTENT_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const sanitizedBase =
      baseLogo && baseLogo.isActive === true && (baseLogo.url || baseLogo.secure_url) && !baseLogo.isDefault
        ? baseLogo
        : null;
    fs.writeFileSync(
      PERSISTENT_FILE_PATH,
      JSON.stringify(
        {
          baseLogo: sanitizedBase,
          schedules: Array.isArray(schedules) ? schedules : [],
          updated_at: new Date().toISOString(),
        },
        null,
        2
      ),
      'utf-8'
    );
  } catch (e) {
    console.warn('Error writing active_logo.json persistent file:', e.message);
  }
};

// ── Low-Egress RAM Cache (Caches branding list for 30 mins; evaluates active schedule live in RAM) ──

let brandingStateCache = {
  loadedAt: 0,
  baseLogo: null,
  schedules: [],
  hasLoadedFromDb: false,
};
const BRANDING_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

export const invalidateBrandingCache = () => {
  brandingStateCache = {
    loadedAt: 0,
    baseLogo: null,
    schedules: [],
    hasLoadedFromDb: false,
  };
};

const loadBrandingState = async (forceRefresh = false) => {
  const nowMs = Date.now();
  if (
    !forceRefresh &&
    brandingStateCache.hasLoadedFromDb &&
    nowMs - brandingStateCache.loadedAt < BRANDING_CACHE_TTL
  ) {
    return {
      baseLogo: brandingStateCache.baseLogo,
      schedules: brandingStateCache.schedules,
      cached: true,
    };
  }

  try {
    const records = await supabaseService.selectAll('site_branding', 'updated_at', false);
    const list = Array.isArray(records) ? records : [];

    const activeBaseRow =
      list.find((r) => r.asset_type === ASSET_TYPE_BASE && (r.is_active === true || r.is_active === 'true')) || null;
    const baseLogo = normalizeBaseLogoRecord(activeBaseRow);

    const schedules = list
      .filter((r) => r.asset_type === ASSET_TYPE_SCHEDULED)
      .map((r) => normalizeScheduledRecord(r, nowMs))
      .filter(Boolean);

    brandingStateCache = {
      loadedAt: nowMs,
      baseLogo,
      schedules,
      hasLoadedFromDb: true,
    };
    saveDiskBrandingState({ baseLogo, schedules });

    return { baseLogo, schedules, cached: false };
  } catch (dbErr) {
    console.warn('Supabase site_branding select warning:', dbErr.message);
    if (brandingStateCache.hasLoadedFromDb) {
      return {
        baseLogo: brandingStateCache.baseLogo,
        schedules: brandingStateCache.schedules,
        cached: true,
      };
    }
    const disk = loadDiskBrandingState();
    return { baseLogo: disk.baseLogo, schedules: disk.schedules, cached: false };
  }
};

export const resolveActiveLogoFromState = (state, nowMs = Date.now()) => {
  const schedulesWithLiveStatus = (state.schedules || []).map((s) => ({
    ...s,
    status: computeScheduleStatus(s.scheduleStartAt, s.scheduleEndAt, s.isEnabled, nowMs),
  }));

  // Priority 1: Live armed schedule whose IST window includes nowMs (newest wins if overlapping)
  const liveMatches = schedulesWithLiveStatus
    .filter((s) => s.status === 'live')
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));

  if (liveMatches.length > 0) {
    const activeSched = liveMatches[0];
    return {
      activeLogo: {
        ...activeSched,
        isActive: true,
        isDefault: false,
        isScheduled: true,
      },
      schedulesWithLiveStatus,
    };
  }

  // Priority 2: Base active custom logo
  if (state.baseLogo && state.baseLogo.isActive === true && (state.baseLogo.url || state.baseLogo.secure_url)) {
    return {
      activeLogo: { ...state.baseLogo, isScheduled: false },
      schedulesWithLiveStatus,
    };
  }

  // Priority 3: Built-in default brandmark (null data -> frontend uses defaultFallback)
  return { activeLogo: null, schedulesWithLiveStatus };
};

// ── Shared File / URL Media Resolver (used by both immediate and scheduled uploads) ──

const resolveUploadedLogoAsset = async (req, folder) => {
  if (req.file) {
    const fileMime = (req.file.mimetype || '').toLowerCase();
    const extMatch = req.file.originalname.match(/\.([a-zA-Z0-9]+)$/);
    const fileExt = extMatch ? extMatch[1].toLowerCase() : '';

    if (!ALLOWED_MIME_TYPES.includes(fileMime) || !ALLOWED_EXTENSIONS.includes(fileExt)) {
      return {
        errorStatus: 400,
        errorMessage: 'Please upload a PNG, JPG, WEBP or supported SVG image under 5 MB.',
      };
    }

    if (req.file.size > MAX_FILE_SIZE) {
      return {
        errorStatus: 400,
        errorMessage: 'Please upload a PNG, JPG, WEBP or supported SVG image under 5 MB.',
      };
    }

    const timestamp = Date.now();
    const customPublicId = `${folder}/logo-${timestamp}`;
    const cloudinaryRes = await cloudinaryService.uploadStream(req.file.buffer, folder, {
      public_id: customPublicId,
    });

    if (!cloudinaryRes || !cloudinaryRes.secure_url) {
      throw new Error('Cloudinary upload did not return a valid secure URL');
    }

    return {
      secureUrl: cloudinaryRes.secure_url,
      publicId: cloudinaryRes.public_id,
      format: cloudinaryRes.format || fileExt,
      width: cloudinaryRes.width || 0,
      height: cloudinaryRes.height || 0,
      originalFilename: req.file.originalname,
      fileExt,
      fileSizeFormatted: `${(req.file.size / 1024).toFixed(1)} KB`,
      timestamp,
    };
  }

  const directUrlInput = req.body?.url || req.body?.image_url || req.body?.cloudinary_secure_url;
  if (directUrlInput && typeof directUrlInput === 'string' && directUrlInput.trim().length > 0) {
    const cleanUrl = directUrlInput.trim();
    if (!/^https?:\/\/.+/i.test(cleanUrl) && !cleanUrl.startsWith('/')) {
      return { errorStatus: 400, errorMessage: 'Please provide a valid http(s) image URL.' };
    }
    return {
      secureUrl: cleanUrl,
      publicId: '',
      format: 'png',
      width: 512,
      height: 512,
      originalFilename: 'direct-url-logo.png',
      fileExt: 'png',
      fileSizeFormatted: 'URL Asset',
      timestamp: Date.now(),
    };
  }

  return {
    errorStatus: 400,
    errorMessage: 'Please select an image file or provide a valid image URL.',
  };
};

// ── Public Endpoint ──

/**
 * GET /api/branding/active, /branding/active, /api/branding/logo, /branding/logo, /api/branding, /branding
 * MUST NEVER RETURN 404! Resolves active scheduled logo -> base logo -> default fallback in RAM.
 */
export const getActiveLogo = async (req, res) => {
  try {
    const state = await loadBrandingState(false);
    const { activeLogo } = resolveActiveLogoFromState(state, Date.now());

    return res.status(200).json({
      success: true,
      data: activeLogo,
      defaultFallback: DEFAULT_LOGO_PAYLOAD,
      cached: Boolean(state.cached),
    });
  } catch (err) {
    console.error('getActiveLogo Server Error:', err.message);
    return res.status(200).json({
      success: true,
      data: null,
      defaultFallback: DEFAULT_LOGO_PAYLOAD,
    });
  }
};

// ── Immediate Base Logo Endpoints ──

/**
 * POST /api/branding/logo or PUT /api/branding/logo
 * Upload file OR save by Direct URL as the immediate base custom logo (never touches scheduled logos)
 */
export const uploadOrReplaceLogo = async (req, res) => {
  try {
    const resolved = await resolveUploadedLogoAsset(req, 'zenemoo/site-branding/logo');
    if (resolved.errorMessage) {
      return res.status(resolved.errorStatus || 400).json({
        success: false,
        message: resolved.errorMessage,
      });
    }

    let oldPublicId = null;
    try {
      const records = await supabaseService.selectAll('site_branding', 'created_at', false);
      if (Array.isArray(records)) {
        const currentActive = records.find(
          (r) => r.asset_type === ASSET_TYPE_BASE && (r.is_active === true || r.is_active === 'true')
        );
        if (currentActive) {
          oldPublicId = currentActive.cloudinary_public_id || currentActive.public_id || null;
        }
        // Only deactivate older base logos (never touch site_logo_scheduled!)
        for (const r of records) {
          if (r.asset_type === ASSET_TYPE_BASE && (r.is_active === true || r.is_active === 'true')) {
            await supabaseService.update('site_branding', r.id, {
              is_active: false,
              updated_at: new Date().toISOString(),
            });
          }
        }
      }
    } catch (e) {
      console.warn('Warning cleaning up previous base branding records:', e.message);
    }

    const userAltText = req.body?.altText || req.body?.alt_text || 'Zenemoo official site logo';
    const userTitle = req.body?.title || 'Zenemoo Official Logo';

    const dbPayload = {
      asset_type: ASSET_TYPE_BASE,
      asset_name: userTitle || 'Zenemoo Official Site Logo',
      cloudinary_public_id: resolved.publicId,
      cloudinary_secure_url: resolved.secureUrl,
      resource_type: 'image',
      format: resolved.format,
      width: resolved.width,
      height: resolved.height,
      version: String(resolved.timestamp),
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      updated_by: req.user?.email || 'admin',
    };

    let savedRecord = null;
    try {
      savedRecord = await supabaseService.insert('site_branding', dbPayload);
    } catch (dbErr) {
      console.warn('Supabase site_branding insert warning:', dbErr.message);
    }

    const responseData = {
      id: savedRecord?.id || `logo_${resolved.timestamp}`,
      url: resolved.secureUrl,
      secure_url: resolved.secureUrl,
      publicId: resolved.publicId,
      cloudinary_public_id: resolved.publicId,
      altText: userAltText,
      title: userTitle,
      seo_filename: `zenemoo-official-logo.${resolved.fileExt === 'jpeg' ? 'jpg' : resolved.fileExt}`,
      original_filename: resolved.originalFilename,
      format: resolved.format,
      width: resolved.width,
      height: resolved.height,
      fileSize: resolved.fileSizeFormatted,
      isActive: true,
      isDefault: false,
      isScheduled: false,
      updated_at: new Date().toISOString(),
    };

    if (oldPublicId && oldPublicId !== resolved.publicId) {
      try {
        await cloudinaryService.deleteMedia(oldPublicId);
      } catch (_) {}
    }

    invalidateBrandingCache();
    await loadBrandingState(true).catch(() => null);

    return res.status(200).json({
      success: true,
      message: 'Logo uploaded and activated successfully.',
      data: responseData,
    });
  } catch (err) {
    console.error('uploadOrReplaceLogo Server Error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Logo could not be saved. Please check the file/URL and try again.',
    });
  }
};

/**
 * DELETE /api/branding/logo
 * Removes immediate base custom logos (preserves scheduled logos).
 */
export const deleteLogo = async (req, res) => {
  try {
    let records = [];
    try {
      records = await supabaseService.selectAll('site_branding', 'created_at', false);
    } catch (e) {
      console.warn('Error querying site_branding for deletion:', e.message);
    }

    const baseLogoRecords = (records || []).filter((r) => r.asset_type === ASSET_TYPE_BASE);

    for (const r of baseLogoRecords) {
      const pubId = r.cloudinary_public_id || r.public_id;
      if (pubId) {
        try {
          await cloudinaryService.deleteMedia(pubId);
        } catch (_) {}
      }
      if (r.id) {
        try {
          await supabaseService.delete('site_branding', r.id);
        } catch (_) {}
      }
    }

    invalidateBrandingCache();
    const freshState = await loadBrandingState(true).catch(() => ({ baseLogo: null, schedules: [] }));
    const { activeLogo } = resolveActiveLogoFromState(freshState, Date.now());

    return res.status(200).json({
      success: true,
      message: 'Custom base logo removed successfully. Default Zenemoo logo restored.',
      data: activeLogo,
      defaultFallback: DEFAULT_LOGO_PAYLOAD,
    });
  } catch (err) {
    console.error('deleteLogo Server Error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Unable to remove custom logo. Please try again.',
    });
  }
};

// ── Scheduled Festival Logo Management Endpoints ──

/**
 * GET /api/branding/schedules
 * Returns currently resolved live logo, base fallback logo, and all scheduled logos.
 */
export const getLogoSchedules = async (req, res) => {
  try {
    const nowMs = Date.now();
    const state = await loadBrandingState(true);
    const { activeLogo, schedulesWithLiveStatus } = resolveActiveLogoFromState(state, nowMs);

    const statusOrder = { live: 0, upcoming: 1, paused: 2, ended: 3 };
    const sortedSchedules = [...schedulesWithLiveStatus].sort((a, b) => {
      const diff = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
      if (diff !== 0) return diff;
      return Date.parse(a.scheduleStartAt || 0) - Date.parse(b.scheduleStartAt || 0);
    });

    return res.status(200).json({
      success: true,
      nowIso: new Date(nowMs).toISOString(),
      activeLogo: activeLogo || DEFAULT_LOGO_PAYLOAD,
      baseLogo: state.baseLogo || null,
      defaultFallback: DEFAULT_LOGO_PAYLOAD,
      schedules: sortedSchedules,
    });
  } catch (err) {
    console.error('getLogoSchedules Error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to load scheduled logos.',
    });
  }
};

/**
 * POST /api/branding/schedules
 * Upload file OR direct URL with startAt & endAt IST range.
 */
export const createLogoSchedule = async (req, res) => {
  try {
    const title = String(req.body?.title || req.body?.campaignName || '').trim();
    const altText = String(req.body?.altText || req.body?.alt_text || title || 'Zenemoo festive site logo').trim();
    const isEnabled = req.body?.isEnabled === undefined ? true : String(req.body.isEnabled) !== 'false';

    const startParsed = normalizeIsoTimestamp(req.body?.startAt);
    const endParsed = normalizeIsoTimestamp(req.body?.endAt);

    if (!title) {
      return res.status(400).json({ success: false, message: 'Please enter a campaign / festival title (e.g., Christmas 2026).' });
    }
    if (!startParsed || !endParsed) {
      return res.status(400).json({ success: false, message: 'Please select valid start and end dates.' });
    }
    if (endParsed.ms <= startParsed.ms) {
      return res.status(400).json({ success: false, message: 'End date/time must be after start date/time.' });
    }

    const resolved = await resolveUploadedLogoAsset(req, 'zenemoo/site-branding/scheduled');
    if (resolved.errorMessage) {
      return res.status(resolved.errorStatus || 400).json({
        success: false,
        message: resolved.errorMessage,
      });
    }

    const scheduleMeta = {
      startAt: startParsed.iso,
      endAt: endParsed.iso,
      altText,
      priority: Number(req.body?.priority) || 1,
      timezone: 'Asia/Kolkata',
    };

    const nowIso = new Date().toISOString();
    const dbPayload = {
      asset_type: ASSET_TYPE_SCHEDULED,
      asset_name: title,
      cloudinary_public_id: resolved.publicId,
      cloudinary_secure_url: resolved.secureUrl,
      resource_type: 'image',
      format: resolved.format,
      width: resolved.width,
      height: resolved.height,
      version: JSON.stringify(scheduleMeta),
      is_active: isEnabled,
      created_at: nowIso,
      updated_at: nowIso,
      updated_by: req.user?.email || 'admin',
    };

    const saved = await supabaseService.insert('site_branding', dbPayload);
    invalidateBrandingCache();
    await loadBrandingState(true).catch(() => null);

    const normalized = normalizeScheduledRecord(saved || { ...dbPayload, id: `sched_${resolved.timestamp}` });

    return res.status(201).json({
      success: true,
      message: `Scheduled "${title}" logo successfully.`,
      data: normalized,
    });
  } catch (err) {
    console.error('createLogoSchedule Error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Failed to schedule logo. Please check the file/URL and dates.',
    });
  }
};

/**
 * PATCH /api/branding/schedules/:id
 * Update dates, title, altText, or pause/resume toggle on an existing schedule.
 */
export const updateLogoSchedule = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await supabaseService.selectById('site_branding', id);
    if (!existing || existing.asset_type !== ASSET_TYPE_SCHEDULED) {
      return res.status(404).json({ success: false, message: 'Scheduled logo not found.' });
    }

    const oldMeta = parseScheduleMeta(existing.version) || {
      startAt: '',
      endAt: '',
      altText: 'Zenemoo festive site logo',
      priority: 1,
      timezone: 'Asia/Kolkata',
    };

    const nextTitle =
      req.body?.title !== undefined ? String(req.body.title).trim() || existing.asset_name : existing.asset_name;
    const nextAlt = req.body?.altText !== undefined ? String(req.body.altText).trim() : oldMeta.altText;
    const nextIsEnabled =
      req.body?.isEnabled !== undefined ? Boolean(req.body.isEnabled) : Boolean(existing.is_active);

    let nextStartIso = oldMeta.startAt;
    let nextEndIso = oldMeta.endAt;

    if (req.body?.startAt !== undefined) {
      const parsed = normalizeIsoTimestamp(req.body.startAt);
      if (!parsed) return res.status(400).json({ success: false, message: 'Invalid start date.' });
      nextStartIso = parsed.iso;
    }
    if (req.body?.endAt !== undefined) {
      const parsed = normalizeIsoTimestamp(req.body.endAt);
      if (!parsed) return res.status(400).json({ success: false, message: 'Invalid end date.' });
      nextEndIso = parsed.iso;
    }

    if (Date.parse(nextEndIso) <= Date.parse(nextStartIso)) {
      return res.status(400).json({ success: false, message: 'End date/time must be after start date/time.' });
    }

    const updatedMeta = {
      ...oldMeta,
      startAt: nextStartIso,
      endAt: nextEndIso,
      altText: nextAlt,
      priority: req.body?.priority !== undefined ? Number(req.body.priority) || 1 : oldMeta.priority,
    };

    const updated = await supabaseService.update('site_branding', id, {
      asset_name: nextTitle,
      version: JSON.stringify(updatedMeta),
      is_active: nextIsEnabled,
      updated_at: new Date().toISOString(),
      updated_by: req.user?.email || 'admin',
    });

    invalidateBrandingCache();
    await loadBrandingState(true).catch(() => null);

    return res.status(200).json({
      success: true,
      message: 'Logo schedule updated.',
      data: normalizeScheduledRecord(updated || existing),
    });
  } catch (err) {
    console.error('updateLogoSchedule Error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to update logo schedule.' });
  }
};

/**
 * DELETE /api/branding/schedules/:id
 * Deletes a single scheduled logo and its Cloudinary media asset safely.
 */
export const deleteLogoSchedule = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await supabaseService.selectById('site_branding', id);
    if (!existing || existing.asset_type !== ASSET_TYPE_SCHEDULED) {
      return res.status(404).json({ success: false, message: 'Scheduled logo not found.' });
    }

    const pubId = existing.cloudinary_public_id || existing.public_id;
    if (pubId) {
      try {
        await cloudinaryService.deleteMedia(pubId);
      } catch (_) {}
    }

    await supabaseService.delete('site_branding', id);
    invalidateBrandingCache();
    await loadBrandingState(true).catch(() => null);

    return res.status(200).json({
      success: true,
      message: `Removed scheduled logo "${existing.asset_name || 'Schedule'}".`,
      deletedId: id,
    });
  } catch (err) {
    console.error('deleteLogoSchedule Error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to delete scheduled logo.' });
  }
};

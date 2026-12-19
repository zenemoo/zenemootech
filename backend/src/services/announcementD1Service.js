import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { supabase } from '../config/supabase.js';
import { d1Service } from './d1Service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STORE_FILE_PATH = path.join(__dirname, '../database/announcements_store.json');

const ANNOUNCEMENT_SELECT_COLUMNS =
  'id, title, message, link_url, link_text, icon, active, priority, sort_order, start_at, end_at, created_at, updated_at, created_by';

// Default initial seed records (used only when no persistent DB table is available yet)
const DEFAULT_ANNOUNCEMENTS = [
  {
    id: 'ann_default_01',
    title: 'New Opportunities',
    message: 'New opportunities are available',
    link_url: '/opportunities',
    link_text: 'Explore Now →',
    icon: '✦',
    active: true,
    priority: 10,
    sort_order: 1,
    start_at: null,
    end_at: null,
    created_at: new Date('2026-10-01T00:00:00.000Z').toISOString(),
    updated_at: new Date('2026-10-01T00:00:00.000Z').toISOString(),
    created_by: 'system@zenemoo.in',
  },
  {
    id: 'ann_default_02',
    title: 'Join Zenemoo',
    message: 'Vendors & talent are welcome',
    link_url: 'https://www.zenemoo.in/talent-registration',
    link_text: 'Register with Zenemoo →',
    icon: '●',
    active: true,
    priority: 8,
    sort_order: 2,
    start_at: null,
    end_at: null,
    created_at: new Date('2026-10-01T00:00:00.000Z').toISOString(),
    updated_at: new Date('2026-10-01T00:00:00.000Z').toISOString(),
    created_by: 'system@zenemoo.in',
  },
  {
    id: 'ann_default_03',
    title: 'Book a Meeting',
    message: 'Want to work with Zenemoo?',
    link_url: 'https://www.zenemoo.in/30min',
    link_text: 'Book a 30-minute meeting →',
    icon: '✦',
    active: true,
    priority: 6,
    sort_order: 3,
    start_at: null,
    end_at: null,
    created_at: new Date('2026-10-01T00:00:00.000Z').toISOString(),
    updated_at: new Date('2026-10-01T00:00:00.000Z').toISOString(),
    created_by: 'system@zenemoo.in',
  },
];

// In-Memory Public Cache (keeps Supabase egress minimal while invalidating immediately on writes)
let publicCache = {
  data: null,
  timestamp: 0,
};
const CACHE_TTL_MS = 60 * 1000; // 60 seconds

const isMissingSupabaseTableError = (err) => {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
};

export class AnnouncementD1Service {
  constructor() {
    this.ensureStoreInitialized();
  }

  // --- Local Disk Persistence Helpers ---

  ensureStoreInitialized() {
    try {
      const dir = path.dirname(STORE_FILE_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      if (!fs.existsSync(STORE_FILE_PATH)) {
        fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(DEFAULT_ANNOUNCEMENTS, null, 2), 'utf-8');
      } else {
        const raw = fs.readFileSync(STORE_FILE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(DEFAULT_ANNOUNCEMENTS, null, 2), 'utf-8');
        }
      }
    } catch (err) {
      console.warn('[AnnouncementService] Local store initialization note:', err.message);
    }
  }

  loadFromDisk() {
    try {
      if (fs.existsSync(STORE_FILE_PATH)) {
        const raw = fs.readFileSync(STORE_FILE_PATH, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('[AnnouncementService] Error reading announcements_store.json:', e.message);
    }
    return [...DEFAULT_ANNOUNCEMENTS];
  }

  saveToDisk(announcements) {
    try {
      const dir = path.dirname(STORE_FILE_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(announcements, null, 2), 'utf-8');
    } catch (e) {
      console.error('[AnnouncementService] Error saving to announcements_store.json:', e.message);
    }
  }

  invalidateCache() {
    publicCache = { data: null, timestamp: 0 };
  }

  // --- Startup Table Check (Supabase + Optional Cloudflare D1) ---

  async initTable() {
    if (supabase) {
      try {
        const { error } = await supabase.from('announcements').select('id').limit(1);
        if (!error) {
          console.log('✅ [AnnouncementService] Supabase announcements table verified.');
        } else if (isMissingSupabaseTableError(error)) {
          console.warn('⚠️ [AnnouncementService] public.announcements table not created in Supabase yet. Run announcements_supabase_schema.sql.');
        }
      } catch (err) {
        console.warn('[AnnouncementService] Supabase check note:', err.message);
      }
    }

    if (d1Service.isConfigured()) {
      const sql = `
        CREATE TABLE IF NOT EXISTS announcements (
          id TEXT PRIMARY KEY,
          title TEXT,
          message TEXT NOT NULL,
          link_url TEXT,
          link_text TEXT,
          icon TEXT DEFAULT '✦',
          active INTEGER NOT NULL DEFAULT 1,
          priority INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0,
          start_at TEXT,
          end_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          created_by TEXT
        );
      `;
      try {
        await d1Service.execute(sql);
      } catch (err) {
        console.warn('⚠️ [AnnouncementService] D1 Table Init Note:', err.message);
      }
    }
  }

  // --- Helper to Compute Status ---
  computeStatus(record, now = new Date()) {
    const isExplicitlyActive = Boolean(record.active === 1 || record.active === true);
    if (!isExplicitlyActive) return 'disabled';

    const nowMs = now.getTime();
    if (record.start_at && new Date(record.start_at).getTime() > nowMs) {
      return 'scheduled';
    }
    if (record.end_at && new Date(record.end_at).getTime() <= nowMs) {
      return 'expired';
    }
    return 'active';
  }

  isActiveNow(record, nowMs = Date.now()) {
    const isEnabled = Boolean(record.active === 1 || record.active === true);
    if (!isEnabled) return false;
    if (record.start_at && new Date(record.start_at).getTime() > nowMs) return false;
    if (record.end_at && new Date(record.end_at).getTime() <= nowMs) return false;
    return true;
  }

  sortRecords(list) {
    return [...list].sort((a, b) => {
      if ((Number(b.priority) || 0) !== (Number(a.priority) || 0)) {
        return (Number(b.priority) || 0) - (Number(a.priority) || 0);
      }
      if ((Number(a.sort_order) || 0) !== (Number(b.sort_order) || 0)) {
        return (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0);
      }
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });
  }

  // --- Read all announcements from Supabase (Primary), D1 (Secondary), or Disk (Fallback) ---
  async fetchAllRawRecords() {
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('announcements')
          .select(ANNOUNCEMENT_SELECT_COLUMNS)
          .order('priority', { ascending: false })
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          return { source: 'supabase', rows: data };
        }
        if (error && !isMissingSupabaseTableError(error)) {
          console.warn('[AnnouncementService] Supabase fetch warning:', error.message);
        }
      } catch (err) {
        console.warn('[AnnouncementService] Supabase fetch exception:', err.message);
      }
    }

    if (d1Service.isConfigured()) {
      try {
        const sql = `
          SELECT id, title, message, link_url, link_text, icon, active, priority, sort_order, start_at, end_at, created_at, updated_at, created_by
          FROM announcements
          ORDER BY priority DESC, sort_order ASC, created_at DESC;
        `;
        const { results, success } = await d1Service.execute(sql);
        if (success && Array.isArray(results) && results.length > 0) {
          return { source: 'd1', rows: results };
        }
      } catch (err) {
        console.warn('[AnnouncementService] D1 fetch note:', err.message);
      }
    }

    return { source: 'disk', rows: this.sortRecords(this.loadFromDisk()) };
  }

  // --- Public Active Announcements ---
  async getActiveAnnouncements() {
    const nowEpoch = Date.now();
    if (publicCache.data && nowEpoch - publicCache.timestamp < CACHE_TTL_MS) {
      return publicCache.data;
    }

    let records = [];
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('announcements')
          .select('id, message, link_url, link_text, icon, active, priority, sort_order, start_at, end_at, created_at')
          .eq('active', true)
          .order('priority', { ascending: false })
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          records = data.filter((item) => this.isActiveNow(item, nowEpoch));
          const sanitized = records.map((r) => ({
            id: String(r.id),
            message: String(r.message || ''),
            linkUrl: r.link_url || '',
            linkText: r.link_text || '',
            icon: r.icon || '✦',
          }));
          publicCache = { data: sanitized, timestamp: nowEpoch };
          return sanitized;
        }
      } catch (err) {
        console.warn('[AnnouncementService] Supabase public fetch fallback:', err.message);
      }
    }

    const { rows } = await this.fetchAllRawRecords();
    records = this.sortRecords(rows).filter((item) => this.isActiveNow(item, nowEpoch));

    const sanitized = records.map((r) => ({
      id: String(r.id),
      message: String(r.message || ''),
      linkUrl: r.link_url || r.linkUrl || '',
      linkText: r.link_text || r.linkText || '',
      icon: r.icon || '✦',
    }));

    publicCache = { data: sanitized, timestamp: nowEpoch };
    return sanitized;
  }

  // --- Admin All Announcements (with filtering) ---
  async getAdminAnnouncements(statusFilter = 'all') {
    const { rows } = await this.fetchAllRawRecords();
    const now = new Date();

    const enriched = rows.map((r) => {
      const status = this.computeStatus(r, now);
      return {
        id: r.id,
        title: r.title || '',
        message: r.message || '',
        linkUrl: r.link_url || r.linkUrl || '',
        linkText: r.link_text || r.linkText || '',
        icon: r.icon || '✦',
        active: Boolean(r.active === 1 || r.active === true),
        priority: Number(r.priority || 0),
        sortOrder: Number(r.sort_order !== undefined ? r.sort_order : r.sortOrder || 0),
        startAt: r.start_at || r.startAt || null,
        endAt: r.end_at || r.endAt || null,
        createdAt: r.created_at || r.createdAt,
        updatedAt: r.updated_at || r.updatedAt,
        createdBy: r.created_by || r.createdBy || 'admin',
        computedStatus: status,
      };
    });

    const filter = String(statusFilter || 'all').toLowerCase().trim();
    if (filter === 'all') return enriched;
    return enriched.filter((item) => item.computedStatus === filter);
  }

  // --- Admin Create Announcement ---
  async createAnnouncement({
    title,
    message,
    linkUrl,
    linkText,
    icon,
    priority = 0,
    sortOrder = 0,
    active = true,
    startAt = null,
    endAt = null,
    adminEmail = 'admin@zenemoo.in',
  }) {
    const id = `ann_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();

    const supabaseRecord = {
      id,
      title: title ? String(title).trim() : '',
      message: String(message).trim(),
      link_url: linkUrl ? String(linkUrl).trim() : '',
      link_text: linkText ? String(linkText).trim() : '',
      icon: icon ? String(icon).trim() : '✦',
      active: Boolean(active),
      priority: Number(priority || 0),
      sort_order: Number(sortOrder || 0),
      start_at: startAt ? new Date(startAt).toISOString() : null,
      end_at: endAt ? new Date(endAt).toISOString() : null,
      created_at: now,
      updated_at: now,
      created_by: adminEmail || 'admin@zenemoo.in',
    };

    let savedInSupabase = false;
    if (supabase) {
      const { error } = await supabase.from('announcements').insert([supabaseRecord]);
      if (!error) {
        savedInSupabase = true;
      } else if (isMissingSupabaseTableError(error)) {
        throw new Error(
          'Supabase table "public.announcements" does not exist yet. Run backend/src/database/announcements_supabase_schema.sql in Supabase SQL Editor.'
        );
      } else {
        throw new Error(error.message || 'Failed to save announcement to Supabase.');
      }
    }

    if (d1Service.isConfigured()) {
      try {
        const sql = `
          INSERT INTO announcements (
            id, title, message, link_url, link_text, icon, active, priority, sort_order, start_at, end_at, created_at, updated_at, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        `;
        await d1Service.execute(sql, [
          supabaseRecord.id,
          supabaseRecord.title,
          supabaseRecord.message,
          supabaseRecord.link_url,
          supabaseRecord.link_text,
          supabaseRecord.icon,
          supabaseRecord.active ? 1 : 0,
          supabaseRecord.priority,
          supabaseRecord.sort_order,
          supabaseRecord.start_at,
          supabaseRecord.end_at,
          supabaseRecord.created_at,
          supabaseRecord.updated_at,
          supabaseRecord.created_by,
        ]);
      } catch (err) {
        if (!savedInSupabase) {
          console.warn('[AnnouncementService] D1 create note:', err.message);
        }
      }
    }

    // Keep local store synchronized as secondary backup
    const list = this.loadFromDisk();
    list.unshift({ ...supabaseRecord, active: supabaseRecord.active ? 1 : 0 });
    this.saveToDisk(list);

    this.invalidateCache();
    return this.getAdminAnnouncementById(id);
  }

  // --- Admin Update Announcement ---
  async updateAnnouncement(id, updates) {
    const now = new Date().toISOString();
    const existing = await this.getAdminAnnouncementById(id);
    if (!existing) {
      throw new Error(`Announcement with id '${id}' not found`);
    }

    const updated = {
      title: updates.title !== undefined ? String(updates.title).trim() : existing.title,
      message: updates.message !== undefined ? String(updates.message).trim() : existing.message,
      link_url:
        updates.linkUrl !== undefined
          ? String(updates.linkUrl).trim()
          : updates.link_url !== undefined
          ? String(updates.link_url).trim()
          : existing.linkUrl,
      link_text:
        updates.linkText !== undefined
          ? String(updates.linkText).trim()
          : updates.link_text !== undefined
          ? String(updates.link_text).trim()
          : existing.linkText,
      icon: updates.icon !== undefined ? String(updates.icon).trim() : existing.icon,
      active: updates.active !== undefined ? Boolean(updates.active) : Boolean(existing.active),
      priority: updates.priority !== undefined ? Number(updates.priority) : existing.priority,
      sort_order:
        updates.sortOrder !== undefined
          ? Number(updates.sortOrder)
          : updates.sort_order !== undefined
          ? Number(updates.sort_order)
          : existing.sortOrder,
      start_at:
        updates.startAt !== undefined
          ? updates.startAt
            ? new Date(updates.startAt).toISOString()
            : null
          : existing.startAt
          ? new Date(existing.startAt).toISOString()
          : null,
      end_at:
        updates.endAt !== undefined
          ? updates.endAt
            ? new Date(updates.endAt).toISOString()
            : null
          : existing.endAt
          ? new Date(existing.endAt).toISOString()
          : null,
      updated_at: now,
    };

    if (supabase) {
      const { error } = await supabase.from('announcements').update(updated).eq('id', id);
      if (error && !isMissingSupabaseTableError(error)) {
        throw new Error(error.message || 'Failed to update announcement in Supabase.');
      }
      if (error && isMissingSupabaseTableError(error)) {
        throw new Error(
          'Supabase table "public.announcements" does not exist yet. Run backend/src/database/announcements_supabase_schema.sql in Supabase SQL Editor.'
        );
      }
    }

    if (d1Service.isConfigured()) {
      try {
        const sql = `
          UPDATE announcements SET
            title = ?, message = ?, link_url = ?, link_text = ?, icon = ?,
            active = ?, priority = ?, sort_order = ?, start_at = ?, end_at = ?, updated_at = ?
          WHERE id = ?;
        `;
        await d1Service.execute(sql, [
          updated.title,
          updated.message,
          updated.link_url,
          updated.link_text,
          updated.icon,
          updated.active ? 1 : 0,
          updated.priority,
          updated.sort_order,
          updated.start_at,
          updated.end_at,
          updated.updated_at,
          id,
        ]);
      } catch (_) {}
    }

    const list = this.loadFromDisk();
    const idx = list.findIndex((item) => item.id === id);
    if (idx !== -1) {
      list[idx] = { ...list[idx], ...updated, active: updated.active ? 1 : 0 };
      this.saveToDisk(list);
    }

    this.invalidateCache();
    return this.getAdminAnnouncementById(id);
  }

  // --- Admin Toggle Status ---
  async toggleStatus(id, active) {
    return this.updateAnnouncement(id, { active: Boolean(active) });
  }

  // --- Admin Reorder ---
  async reorderAnnouncements(orderedIds = []) {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) return false;

    const list = this.loadFromDisk();
    const now = new Date().toISOString();

    for (let i = 0; i < orderedIds.length; i++) {
      const id = orderedIds[i];
      const sortOrder = i + 1;

      if (supabase) {
        const { error } = await supabase
          .from('announcements')
          .update({ sort_order: sortOrder, updated_at: now })
          .eq('id', id);
        if (error && isMissingSupabaseTableError(error)) {
          throw new Error(
            'Supabase table "public.announcements" does not exist yet. Run backend/src/database/announcements_supabase_schema.sql in Supabase SQL Editor.'
          );
        }
      }

      if (d1Service.isConfigured()) {
        try {
          await d1Service.execute('UPDATE announcements SET sort_order = ?, updated_at = ? WHERE id = ?;', [
            sortOrder,
            now,
            id,
          ]);
        } catch (_) {}
      }

      const item = list.find((x) => x.id === id);
      if (item) {
        item.sort_order = sortOrder;
        item.updated_at = now;
      }
    }

    this.saveToDisk(list);
    this.invalidateCache();
    return true;
  }

  // --- Admin Delete Announcement ---
  async deleteAnnouncement(id) {
    if (supabase) {
      const { error } = await supabase.from('announcements').delete().eq('id', id);
      if (error && isMissingSupabaseTableError(error)) {
        throw new Error(
          'Supabase table "public.announcements" does not exist yet. Run backend/src/database/announcements_supabase_schema.sql in Supabase SQL Editor.'
        );
      }
      if (error) {
        throw new Error(error.message || 'Failed to delete announcement from Supabase.');
      }
    }

    if (d1Service.isConfigured()) {
      try {
        await d1Service.execute('DELETE FROM announcements WHERE id = ?;', [id]);
      } catch (_) {}
    }

    const list = this.loadFromDisk();
    const filtered = list.filter((item) => item.id !== id);
    this.saveToDisk(filtered);

    this.invalidateCache();
    return true;
  }

  async getAdminAnnouncementById(id) {
    const list = await this.getAdminAnnouncements('all');
    return list.find((item) => item.id === id) || null;
  }
}

export const announcementD1Service = new AnnouncementD1Service();

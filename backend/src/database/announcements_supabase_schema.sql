-- ==============================================================================
-- Supabase PostgreSQL Schema for Announcements Ticker
-- Table: public.announcements
-- Safe to re-run (uses IF NOT EXISTS and ON CONFLICT DO NOTHING)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.announcements (
  id TEXT PRIMARY KEY,
  title TEXT DEFAULT '',
  message TEXT NOT NULL,
  link_url TEXT DEFAULT '',
  link_text TEXT DEFAULT '',
  icon TEXT DEFAULT '✦',
  active BOOLEAN NOT NULL DEFAULT true,
  priority INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  start_at TIMESTAMPTZ,
  end_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT DEFAULT 'admin@zenemoo.in'
);

CREATE INDEX IF NOT EXISTS idx_announcements_active ON public.announcements(active);
CREATE INDEX IF NOT EXISTS idx_announcements_priority_order ON public.announcements(priority DESC, sort_order ASC);

-- Seed initial default announcements (idempotent)
INSERT INTO public.announcements (
  id, title, message, link_url, link_text, icon, active, priority, sort_order, start_at, end_at, created_at, updated_at, created_by
) VALUES
  (
    'ann_default_01',
    'New Opportunities',
    'New opportunities are available',
    '/opportunities',
    'Explore Now →',
    '✦',
    true,
    10,
    1,
    NULL,
    NULL,
    '2026-10-01T00:00:00.000Z',
    '2026-10-01T00:00:00.000Z',
    'system@zenemoo.in'
  ),
  (
    'ann_default_02',
    'Join Zenemoo',
    'Vendors & talent are welcome',
    'https://www.zenemoo.in/talent-registration',
    'Register with Zenemoo →',
    '●',
    true,
    8,
    2,
    NULL,
    NULL,
    '2026-10-01T00:00:00.000Z',
    '2026-10-01T00:00:00.000Z',
    'system@zenemoo.in'
  ),
  (
    'ann_default_03',
    'Book a Meeting',
    'Want to work with Zenemoo?',
    'https://www.zenemoo.in/30min',
    'Book a 30-minute meeting →',
    '✦',
    true,
    6,
    3,
    NULL,
    NULL,
    '2026-10-01T00:00:00.000Z',
    '2026-10-01T00:00:00.000Z',
    'system@zenemoo.in'
  )
ON CONFLICT (id) DO NOTHING;

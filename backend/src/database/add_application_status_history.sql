-- ==============================================================================
-- ZENEMOO Opportunity Applications: Lightweight Audit History (Last 2 Updaters)
-- Stores up to the last 2 distinct members who updated status or admin notes.
-- Zero extra joins required for ultra-low Supabase egress.
-- ==============================================================================

ALTER TABLE public.opportunity_applications
ADD COLUMN IF NOT EXISTS status_history JSONB NOT NULL DEFAULT '[]'::jsonb;

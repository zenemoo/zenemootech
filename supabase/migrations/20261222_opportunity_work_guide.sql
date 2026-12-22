-- Optional per-project Work Guide (Markdown / Text / Code / HTML)
-- Public pages & list endpoints read only `has_work_guide` (low egress);
-- full `work_guide` content is fetched on demand via /api/opportunities/:id/guide.

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS work_guide TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS has_work_guide BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep existing rows consistent if any already have content
UPDATE public.opportunities
SET has_work_guide = (work_guide IS NOT NULL AND length(trim(work_guide)) > 0)
WHERE has_work_guide IS DISTINCT FROM (work_guide IS NOT NULL AND length(trim(work_guide)) > 0);

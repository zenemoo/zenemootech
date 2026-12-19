-- ==============================================================================
-- ZENEMOO Project Assignments Schema (Many-to-Many: Opportunities <-> Portal Users)
-- Grants assigned Team Members / HR / Leads scoped management over specific
-- Program Opportunities and their corresponding Talent Referrals.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.opportunity_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  user_account_id UUID NOT NULL REFERENCES public.user_accounts(id) ON DELETE CASCADE,
  assigned_by TEXT DEFAULT 'admin@zenemoo.in',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT opportunity_assignments_unique_pair UNIQUE (opportunity_id, user_account_id)
);

CREATE INDEX IF NOT EXISTS idx_opp_assignments_opp_id ON public.opportunity_assignments(opportunity_id);
CREATE INDEX IF NOT EXISTS idx_opp_assignments_user_id ON public.opportunity_assignments(user_account_id);

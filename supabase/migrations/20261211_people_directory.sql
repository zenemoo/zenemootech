-- ==============================================================================
-- ZENEMOO Production Safe Migration: Unified People Directory & Suppression Log
-- Migration: 20261211_people_directory.sql
-- Additive, Non-destructive, Idempotent
-- Enables ultra-low-egress database-side deduplication, search by name/email/phone,
-- source-tag aggregation, and pagination across all Zenemoo tables.
-- ==============================================================================

-- 1. Global Suppression / Removal Audit Table ("Do Not Contact" Registry)
CREATE TABLE IF NOT EXISTS contact_suppressions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  phone TEXT,
  full_name TEXT,
  reason TEXT DEFAULT 'Removed on user request via People Directory',
  removed_sources TEXT[] DEFAULT '{}',
  suppressed_by TEXT DEFAULT 'admin',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_contact_suppressions_email
  ON contact_suppressions (LOWER(TRIM(email)));

-- 2. Safe Functional Email Lookup Indexes (guarded per table existence)
DO $$
DECLARE
  idx_sql TEXT;
  idx_list TEXT[] := ARRAY[
    'CREATE INDEX IF NOT EXISTS idx_subscribers_norm_email ON subscribers (LOWER(TRIM(email)))',
    'CREATE INDEX IF NOT EXISTS idx_contacts_norm_email ON contacts (LOWER(TRIM(email)))',
    'CREATE INDEX IF NOT EXISTS idx_talent_registrations_norm_email ON talent_registrations (LOWER(TRIM(email)))',
    'CREATE INDEX IF NOT EXISTS idx_opp_apps_norm_email ON opportunity_applications (LOWER(TRIM(applicant_email)))',
    'CREATE INDEX IF NOT EXISTS idx_opp_apps_norm_ref_email ON opportunity_applications (LOWER(TRIM(referrer_email))) WHERE referrer_email IS NOT NULL',
    'CREATE INDEX IF NOT EXISTS idx_call_bookings_norm_email ON call_bookings (LOWER(TRIM(email)))',
    'CREATE INDEX IF NOT EXISTS idx_support_tickets_norm_email ON support_tickets (LOWER(TRIM(user_email)))',
    'CREATE INDEX IF NOT EXISTS idx_support_payments_norm_email ON support_payments (LOWER(TRIM(customer_email)))',
    'CREATE INDEX IF NOT EXISTS idx_admin_events_norm_email ON admin_events (LOWER(TRIM(email))) WHERE email IS NOT NULL',
    'CREATE INDEX IF NOT EXISTS idx_team_norm_email ON team (LOWER(TRIM(email))) WHERE email IS NOT NULL',
    'CREATE INDEX IF NOT EXISTS idx_user_accounts_norm_email ON user_accounts (LOWER(TRIM(email)))',
    'CREATE INDEX IF NOT EXISTS idx_authorized_admins_norm_email ON authorized_admin_emails (LOWER(TRIM(email)))',
    'CREATE INDEX IF NOT EXISTS idx_incoming_emails_norm_sender ON incoming_email_messages (LOWER(TRIM(sender_email)))',
    'CREATE INDEX IF NOT EXISTS idx_private_docs_norm_email ON private_documents (LOWER(TRIM(contact_email))) WHERE contact_email IS NOT NULL'
  ];
BEGIN
  FOREACH idx_sql IN ARRAY idx_list LOOP
    BEGIN
      EXECUTE idx_sql;
    EXCEPTION WHEN OTHERS THEN
      -- Skip index if an optional table/column is not present in this environment
      NULL;
    END;
  END LOOP;
END $$;

-- 3. Database-Side Deduplicated People Directory RPC (Low-Egress Server Pagination)
CREATE OR REPLACE FUNCTION get_people_directory_paginated(
  p_page INT DEFAULT 1,
  p_page_size INT DEFAULT 12,
  p_search TEXT DEFAULT '',
  p_source TEXT DEFAULT 'all',
  p_sort TEXT DEFAULT 'recent'
)
RETURNS TABLE (
  person_key TEXT,
  primary_name TEXT,
  alt_names TEXT[],
  primary_email TEXT,
  primary_phone TEXT,
  all_phones TEXT[],
  source_tags TEXT[],
  activity_count BIGINT,
  first_seen_at TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ,
  is_suppressed BOOLEAN,
  total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_page_size INT;
  v_offset INT;
  v_clean_search TEXT;
  v_digits_search TEXT;
  v_clean_source TEXT;
BEGIN
  v_page_size := CASE
    WHEN p_page_size IN (10, 12, 15, 25, 50) THEN p_page_size
    ELSE 12
  END;
  v_offset := GREATEST(0, (GREATEST(1, p_page) - 1) * v_page_size);
  v_clean_search := LOWER(TRIM(COALESCE(p_search, '')));
  v_digits_search := REGEXP_REPLACE(COALESCE(p_search, ''), '\D', '', 'g');
  v_clean_source := LOWER(TRIM(COALESCE(p_source, 'all')));

  RETURN QUERY
  WITH raw_touchpoints AS (
    -- Newsletter Subscribers
    SELECT
      LOWER(TRIM(s.email)) AS norm_email,
      ''::TEXT AS raw_phone,
      ''::TEXT AS raw_name,
      'subscriber'::TEXT AS source_tag,
      COALESCE(s.subscribed_at, NOW()) AS event_at
    FROM subscribers s
    WHERE COALESCE(TRIM(s.email), '') != ''

    UNION ALL

    -- AI Data Network Registrations
    SELECT
      LOWER(TRIM(COALESCE(t.email, ''))) AS norm_email,
      TRIM(COALESCE(t.phone, '')) AS raw_phone,
      TRIM(COALESCE(t.full_name, '')) AS raw_name,
      'talent_network'::TEXT AS source_tag,
      COALESCE(t.created_at, NOW()) AS event_at
    FROM talent_registrations t
    WHERE COALESCE(TRIM(t.email), '') != '' OR COALESCE(TRIM(t.phone), '') != ''

    UNION ALL

    -- Vendor / Agency Talent Team Members
    SELECT
      LOWER(TRIM(COALESCE(tm.email, ''))) AS norm_email,
      TRIM(COALESCE(tm.phone, '')) AS raw_phone,
      TRIM(COALESCE(tm.full_name, '')) AS raw_name,
      'talent_team'::TEXT AS source_tag,
      COALESCE(tm.created_at, NOW()) AS event_at
    FROM talent_team_members tm
    WHERE tm.deleted_at IS NULL
      AND (COALESCE(TRIM(tm.email), '') != '' OR COALESCE(TRIM(tm.phone), '') != '')

    UNION ALL

    -- Opportunity Applicants
    SELECT
      LOWER(TRIM(COALESCE(oa.applicant_email, ''))) AS norm_email,
      TRIM(COALESCE(oa.applicant_phone, '')) AS raw_phone,
      TRIM(COALESCE(oa.applicant_name, '')) AS raw_name,
      'applicant'::TEXT AS source_tag,
      COALESCE(oa.created_at, NOW()) AS event_at
    FROM opportunity_applications oa
    WHERE COALESCE(TRIM(oa.applicant_email), '') != '' OR COALESCE(TRIM(oa.applicant_phone), '') != ''

    UNION ALL

    -- Opportunity Referrers
    SELECT
      LOWER(TRIM(oa.referrer_email)) AS norm_email,
      ''::TEXT AS raw_phone,
      TRIM(COALESCE(oa.referrer_name, '')) AS raw_name,
      'referrer'::TEXT AS source_tag,
      COALESCE(oa.created_at, NOW()) AS event_at
    FROM opportunity_applications oa
    WHERE COALESCE(TRIM(oa.referrer_email), '') != ''

    UNION ALL

    -- Contact Inquiries
    SELECT
      LOWER(TRIM(COALESCE(c.email, ''))) AS norm_email,
      TRIM(COALESCE(c.phone, '')) AS raw_phone,
      TRIM(COALESCE(c.name, '')) AS raw_name,
      'inquiry'::TEXT AS source_tag,
      COALESCE(c.created_at, NOW()) AS event_at
    FROM contacts c
    WHERE COALESCE(TRIM(c.email), '') != '' OR COALESCE(TRIM(c.phone), '') != ''

    UNION ALL

    -- Call Bookings
    SELECT
      LOWER(TRIM(COALESCE(cb.email, ''))) AS norm_email,
      TRIM(COALESCE(cb.phone, '')) AS raw_phone,
      TRIM(COALESCE(cb.full_name, '')) AS raw_name,
      'call_booking'::TEXT AS source_tag,
      COALESCE(cb.created_at, cb.start_time, NOW()) AS event_at
    FROM call_bookings cb
    WHERE COALESCE(TRIM(cb.email), '') != '' OR COALESCE(TRIM(cb.phone), '') != ''

    UNION ALL

    -- Support Tickets
    SELECT
      LOWER(TRIM(COALESCE(st.user_email, ''))) AS norm_email,
      ''::TEXT AS raw_phone,
      TRIM(COALESCE(st.user_name, '')) AS raw_name,
      'support_ticket'::TEXT AS source_tag,
      COALESCE(st.created_at, NOW()) AS event_at
    FROM support_tickets st
    WHERE COALESCE(TRIM(st.user_email), '') != ''
      AND LOWER(TRIM(st.user_email)) != 'guest@zenemoo.in'

    UNION ALL

    -- Support Payments
    SELECT
      LOWER(TRIM(COALESCE(sp.customer_email, ''))) AS norm_email,
      TRIM(COALESCE(sp.customer_phone, '')) AS raw_phone,
      TRIM(COALESCE(sp.customer_name, '')) AS raw_name,
      'payment'::TEXT AS source_tag,
      COALESCE(sp.payment_time, sp.created_at, NOW()) AS event_at
    FROM support_payments sp
    WHERE COALESCE(TRIM(sp.customer_email), '') != '' OR COALESCE(TRIM(sp.customer_phone), '') != ''

    UNION ALL

    -- Admin Events / Client Meetings
    SELECT
      LOWER(TRIM(COALESCE(ae.email, ''))) AS norm_email,
      TRIM(COALESCE(ae.phone, '')) AS raw_phone,
      TRIM(COALESCE(ae.client_name, '')) AS raw_name,
      'admin_event'::TEXT AS source_tag,
      COALESCE(ae.created_at, ae.start_time, NOW()) AS event_at
    FROM admin_events ae
    WHERE COALESCE(TRIM(ae.email), '') != '' OR COALESCE(TRIM(ae.phone), '') != ''

    UNION ALL

    -- Internal Team Roster
    SELECT
      LOWER(TRIM(COALESCE(tm2.email, ''))) AS norm_email,
      TRIM(COALESCE(tm2.phone, '')) AS raw_phone,
      TRIM(COALESCE(tm2.name, '')) AS raw_name,
      'team'::TEXT AS source_tag,
      COALESCE(tm2.created_at, NOW()) AS event_at
    FROM team tm2
    WHERE COALESCE(TRIM(tm2.email), '') != '' OR COALESCE(TRIM(tm2.phone), '') != ''

    UNION ALL

    -- Authorized Admin Emails
    SELECT
      LOWER(TRIM(COALESCE(aa.email, ''))) AS norm_email,
      TRIM(COALESCE(aa.phone, '')) AS raw_phone,
      TRIM(COALESCE(aa.name, '')) AS raw_name,
      'admin_access'::TEXT AS source_tag,
      COALESCE(aa.created_at, NOW()) AS event_at
    FROM authorized_admin_emails aa
    WHERE COALESCE(TRIM(aa.email), '') != ''

    UNION ALL

    -- Incoming Email Inbox Senders
    SELECT
      LOWER(TRIM(COALESCE(iem.sender_email, ''))) AS norm_email,
      ''::TEXT AS raw_phone,
      TRIM(COALESCE(iem.sender_name, '')) AS raw_name,
      'email_inbox'::TEXT AS source_tag,
      COALESCE(iem.received_at, iem.created_at, NOW()) AS event_at
    FROM incoming_email_messages iem
    WHERE COALESCE(TRIM(iem.sender_email), '') != ''
      AND LOWER(TRIM(iem.sender_email)) NOT LIKE '%@zenemoo.in'
  ),
  keyed_touchpoints AS (
    SELECT
      CASE
        WHEN rt.norm_email LIKE '%@%' THEN rt.norm_email
        WHEN LENGTH(REGEXP_REPLACE(rt.raw_phone, '\D', '', 'g')) >= 7
          THEN 'phone:' || RIGHT(REGEXP_REPLACE(rt.raw_phone, '\D', '', 'g'), 10)
        ELSE NULL
      END AS p_key,
      NULLIF(rt.norm_email, '') AS clean_email,
      NULLIF(rt.raw_phone, '') AS clean_phone,
      NULLIF(REGEXP_REPLACE(rt.raw_phone, '\D', '', 'g'), '') AS digits_phone,
      NULLIF(rt.raw_name, '') AS clean_name,
      rt.source_tag,
      rt.event_at
    FROM raw_touchpoints rt
  ),
  aggregated AS (
    SELECT
      kt.p_key,
      COALESCE(
        (ARRAY_AGG(kt.clean_name ORDER BY kt.event_at DESC) FILTER (WHERE kt.clean_name IS NOT NULL))[1],
        COALESCE(MAX(kt.clean_email), kt.p_key)
      ) AS agg_primary_name,
      COALESCE(
        ARRAY_AGG(DISTINCT kt.clean_name) FILTER (WHERE kt.clean_name IS NOT NULL),
        ARRAY[]::TEXT[]
      ) AS agg_all_names,
      MAX(kt.clean_email) AS agg_email,
      COALESCE(
        (ARRAY_AGG(kt.clean_phone ORDER BY kt.event_at DESC) FILTER (WHERE kt.clean_phone IS NOT NULL))[1],
        ''
      ) AS agg_phone,
      COALESCE(
        ARRAY_AGG(DISTINCT kt.clean_phone) FILTER (WHERE kt.clean_phone IS NOT NULL),
        ARRAY[]::TEXT[]
      ) AS agg_all_phones,
      COALESCE(
        ARRAY_AGG(DISTINCT kt.digits_phone) FILTER (WHERE kt.digits_phone IS NOT NULL),
        ARRAY[]::TEXT[]
      ) AS agg_digits_phones,
      ARRAY_AGG(DISTINCT kt.source_tag ORDER BY kt.source_tag) AS agg_sources,
      COUNT(*)::BIGINT AS agg_count,
      MIN(kt.event_at) AS agg_first_seen,
      MAX(kt.event_at) AS agg_last_seen
    FROM keyed_touchpoints kt
    WHERE kt.p_key IS NOT NULL
    GROUP BY kt.p_key
  ),
  enriched AS (
    SELECT
      a.p_key,
      a.agg_primary_name,
      ARRAY(
        SELECT nm FROM UNNEST(a.agg_all_names) AS nm
        WHERE LOWER(TRIM(nm)) != LOWER(TRIM(a.agg_primary_name))
      ) AS agg_alt_names,
      a.agg_email,
      a.agg_phone,
      a.agg_all_phones,
      a.agg_digits_phones,
      a.agg_sources,
      a.agg_count,
      a.agg_first_seen,
      a.agg_last_seen,
      EXISTS (
        SELECT 1 FROM contact_suppressions cs
        WHERE LOWER(TRIM(cs.email)) = a.agg_email
      ) AS agg_is_suppressed
    FROM aggregated a
  ),
  filtered AS (
    SELECT e.*
    FROM enriched e
    WHERE (
      v_clean_source = 'all'
      OR (v_clean_source = 'suppressed' AND e.agg_is_suppressed = TRUE)
      OR (v_clean_source = 'multi' AND e.agg_count > 1)
      OR v_clean_source = ANY(e.agg_sources)
    )
    AND (
      v_clean_search = ''
      OR LOWER(COALESCE(e.agg_primary_name, '')) LIKE '%' || v_clean_search || '%'
      OR EXISTS (
        SELECT 1 FROM UNNEST(e.agg_alt_names) AS an
        WHERE LOWER(an) LIKE '%' || v_clean_search || '%'
      )
      OR LOWER(COALESCE(e.agg_email, '')) LIKE '%' || v_clean_search || '%'
      OR LOWER(COALESCE(e.agg_phone, '')) LIKE '%' || v_clean_search || '%'
      OR EXISTS (
        SELECT 1 FROM UNNEST(e.agg_all_phones) AS ap
        WHERE LOWER(ap) LIKE '%' || v_clean_search || '%'
      )
      OR (
        LENGTH(v_digits_search) >= 4
        AND EXISTS (
          SELECT 1 FROM UNNEST(e.agg_digits_phones) AS dp
          WHERE dp LIKE '%' || v_digits_search || '%'
        )
      )
    )
  ),
  counted AS (
    SELECT COUNT(*)::BIGINT AS total_matching FROM filtered
  )
  SELECT
    f.p_key AS person_key,
    f.agg_primary_name AS primary_name,
    f.agg_alt_names AS alt_names,
    COALESCE(f.agg_email, '') AS primary_email,
    COALESCE(f.agg_phone, '') AS primary_phone,
    f.agg_all_phones AS all_phones,
    f.agg_sources AS source_tags,
    f.agg_count AS activity_count,
    f.agg_first_seen AS first_seen_at,
    f.agg_last_seen AS last_activity_at,
    f.agg_is_suppressed AS is_suppressed,
    c.total_matching AS total_count
  FROM filtered f
  CROSS JOIN counted c
  ORDER BY
    CASE WHEN p_sort = 'first_seen' THEN f.agg_first_seen END ASC,
    CASE WHEN p_sort = 'most_active' THEN f.agg_count END DESC,
    CASE WHEN p_sort = 'name' THEN LOWER(f.agg_primary_name) END ASC,
    CASE WHEN p_sort NOT IN ('first_seen', 'most_active', 'name') THEN f.agg_last_seen END DESC,
    f.agg_last_seen DESC
  LIMIT v_page_size
  OFFSET v_offset;
END;
$$;

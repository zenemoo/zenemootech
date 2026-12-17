-- Birthday Wishes Automation Schema & Ultra-Low-Egress RPC
-- 1. Single-row settings configuration
CREATE TABLE IF NOT EXISTS birthday_automation_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  sender_name TEXT NOT NULL DEFAULT 'Zenemoo Greetings',
  sender_email TEXT NOT NULL DEFAULT 'greetings@zenemoo.in',
  send_window_start_ist TEXT NOT NULL DEFAULT '00:30',
  send_window_end_ist TEXT NOT NULL DEFAULT '01:30',
  feb29_fallback TEXT NOT NULL DEFAULT '02-28',
  subject_template TEXT NOT NULL DEFAULT 'Happy Birthday, {first_name}! Today is your special day 🎂 — Zenemoo',
  message_template TEXT NOT NULL DEFAULT 'Wishing you a joyful birthday filled with happiness, good health, and wonderful memories! Thank you for being a valued part of the Zenemoo community — we wish you an amazing year ahead.',
  last_processed_ist_date TEXT DEFAULT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO birthday_automation_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- 2. Per-year delivery audit log (UNIQUE prevents duplicate wishes in the same year)
CREATE TABLE IF NOT EXISTS birthday_email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id TEXT NOT NULL,
  full_name TEXT DEFAULT '',
  email TEXT NOT NULL,
  sent_year INTEGER NOT NULL,
  sent_ist_date TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'sent', -- 'sent' | 'failed' | 'skipped_dnc'
  message_id TEXT DEFAULT '',
  error_message TEXT DEFAULT '',
  trigger_source TEXT NOT NULL DEFAULT 'cron', -- 'cron' | 'manual'
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT uq_birthday_email_reg_year UNIQUE (registration_id, sent_year)
);

CREATE INDEX IF NOT EXISTS idx_birthday_logs_sent_at ON birthday_email_logs(sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_birthday_logs_year_status ON birthday_email_logs(sent_year, status);

-- 3. Ultra-low-egress RPC returning ONLY today's matching birthday records
-- Includes ALL non-archived registered members (pending, verified, active, etc.).
CREATE OR REPLACE FUNCTION get_todays_birthday_candidates(
  p_month INT,
  p_day INT,
  p_year INT,
  p_include_feb29_on_feb28 BOOLEAN DEFAULT false
)
RETURNS TABLE (
  id TEXT,
  full_name TEXT,
  email TEXT,
  date_of_birth DATE,
  member_status TEXT,
  sent_status TEXT,
  sent_at TIMESTAMPTZ,
  error_message TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT
    tr.id::TEXT AS id,
    tr.full_name,
    tr.email,
    tr.date_of_birth,
    tr.status AS member_status,
    l.status AS sent_status,
    l.sent_at,
    l.error_message
  FROM talent_registrations tr
  LEFT JOIN birthday_email_logs l
    ON l.registration_id = tr.id::TEXT
    AND l.sent_year = p_year
  WHERE COALESCE(tr.is_archived, false) = false
    AND tr.date_of_birth IS NOT NULL
    AND tr.email IS NOT NULL
    AND TRIM(tr.email) <> ''
    AND (
      (EXTRACT(MONTH FROM tr.date_of_birth)::INT = p_month AND EXTRACT(DAY FROM tr.date_of_birth)::INT = p_day)
      OR (
        p_include_feb29_on_feb28 = true
        AND EXTRACT(MONTH FROM tr.date_of_birth)::INT = 2
        AND EXTRACT(DAY FROM tr.date_of_birth)::INT = 29
      )
    )
  ORDER BY tr.full_name ASC;
$$;

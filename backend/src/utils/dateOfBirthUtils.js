/**
 * Shared Date-of-Birth validation & Supabase schema-resilience helpers.
 * No minimum age restriction is enforced; any calendar-valid date from 1900 through today is accepted.
 */

const getMaxAllowedDobString = () => {
  const now = new Date();
  const utcToday = now.toISOString().slice(0, 10);
  try {
    const istToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
    return istToday > utcToday ? istToday : utcToday;
  } catch {
    return utcToday;
  }
};

/**
 * Validates and normalizes a YYYY-MM-DD date string.
 * Returns { value: string | null, empty?: boolean, error?: string }.
 */
export const normalizeValidDateOfBirth = (rawValue) => {
  if (rawValue === null || rawValue === undefined) {
    return { value: null, empty: true };
  }
  const trimmed = String(rawValue).trim();
  if (!trimmed) {
    return { value: null, empty: true };
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return { value: null, error: 'Please enter a valid date of birth (YYYY-MM-DD).' };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < 1900) {
    return { value: null, error: 'Please enter a valid birth year (1900 or later).' };
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() + 1 !== month ||
    utcDate.getUTCDate() !== day
  ) {
    return { value: null, error: 'The selected date of birth is not a valid calendar date.' };
  }

  if (trimmed > getMaxAllowedDobString()) {
    return { value: null, error: 'Date of birth cannot be in the future.' };
  }

  return { value: trimmed, empty: false };
};

/**
 * Detects Postgres / PostgREST errors caused by querying or writing `date_of_birth`
 * before the non-destructive SQL column migration has been executed.
 */
export const isMissingDateOfBirthColumnError = (err) => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  const details = String(err.details || '').toLowerCase();
  return (
    (code === '42703' || code === 'PGRST204' || msg.includes('schema cache') || msg.includes('does not exist')) &&
    (msg.includes('date_of_birth') || details.includes('date_of_birth'))
  );
};

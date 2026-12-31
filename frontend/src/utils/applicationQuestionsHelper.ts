/**
 * Shared utilities for matching submitted answers against opportunity custom_questions,
 * detecting newly added unanswered questions while locking previously submitted answers.
 */

export function normalizeQuestionKey(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/^[\s.\-•*]+/, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function isAnswerPresent(val: any): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'boolean') return true;
  if (Array.isArray(val)) return val.length > 0;
  return String(val).trim() !== '';
}

export function findAnswerForQuestion(
  answers: Record<string, any> | undefined | null,
  q: any,
  idx?: number
): { matchedKey?: string; value: any } {
  if (!answers || typeof answers !== 'object') {
    return { value: undefined };
  }

  const rawLabel = (q?.label && String(q.label).trim()) || '';
  const candidates = [
    rawLabel,
    q?.id,
    q?.key,
    idx !== undefined ? `q_${idx}` : '',
  ].filter(Boolean) as string[];

  for (const key of candidates) {
    if (answers[key] !== undefined && isAnswerPresent(answers[key])) {
      return { matchedKey: key, value: answers[key] };
    }
  }

  // Fallback 1: trimmed exact match
  if (rawLabel) {
    const exactTrimKey = Object.keys(answers).find(
      (k) => k.trim() === rawLabel && isAnswerPresent(answers[k])
    );
    if (exactTrimKey) {
      return { matchedKey: exactTrimKey, value: answers[exactTrimKey] };
    }
  }

  // Fallback 2: normalized fuzzy match (ignores minor leading punctuation like ". Have you..." vs "Have you...")
  const normTarget = normalizeQuestionKey(rawLabel);
  if (normTarget) {
    const fuzzyKey = Object.keys(answers).find(
      (k) => normalizeQuestionKey(k) === normTarget && isAnswerPresent(answers[k])
    );
    if (fuzzyKey) {
      return { matchedKey: fuzzyKey, value: answers[fuzzyKey] };
    }
  }

  return { value: undefined };
}

/**
 * Returns ONLY custom questions that the applicant has NOT answered yet.
 * Already-answered questions are omitted so prior answers remain read-only.
 */
export function getUnansweredQuestions(
  customQuestions: any[] | undefined | null,
  answers: Record<string, any> | undefined | null
): any[] {
  if (!Array.isArray(customQuestions) || customQuestions.length === 0) {
    return [];
  }
  return customQuestions.filter((q, idx) => {
    if (!q) return false;
    const match = findAnswerForQuestion(answers, q, idx);
    return !isAnswerPresent(match.value);
  });
}

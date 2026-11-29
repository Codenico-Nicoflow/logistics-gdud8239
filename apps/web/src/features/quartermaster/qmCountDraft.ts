/** An unsaved count, kept on the device so a phone call or a dropped tab does not cost an hour of counting. */
export type CountDraft = { counted: Record<string, string>; notes: Record<string, string>; remarks: string };

export const EMPTY_DRAFT: CountDraft = { counted: {}, notes: {}, remarks: '' };

const key = (scope: string): string => `qm-count-draft:${scope}`;

function isRecordOfStrings(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && Object.values(value).every((v) => typeof v === 'string');
}

export function loadCountDraft(scope: string): CountDraft {
  try {
    const raw = window.localStorage.getItem(key(scope));
    if (!raw) return EMPTY_DRAFT;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return EMPTY_DRAFT;
    const counted = 'counted' in parsed ? parsed.counted : null;
    const notes = 'notes' in parsed ? parsed.notes : null;
    const remarks = 'remarks' in parsed ? parsed.remarks : '';
    return {
      counted: isRecordOfStrings(counted) ? counted : {},
      notes: isRecordOfStrings(notes) ? notes : {},
      remarks: typeof remarks === 'string' ? remarks : '',
    };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveCountDraft(scope: string, draft: CountDraft): void {
  try {
    const empty = Object.keys(draft.counted).length === 0 && draft.remarks === '' && Object.keys(draft.notes).length === 0;
    if (empty) window.localStorage.removeItem(key(scope));
    else window.localStorage.setItem(key(scope), JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the count still works, it just is not kept.
  }
}

/** A quantity field's text as a count, or null while it is empty or not a whole number. */
export function countedValue(text: string | undefined): number | null {
  if (text === undefined || text.trim() === '') return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? n : null;
}

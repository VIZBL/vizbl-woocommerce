/**
 * Forms fed by server data (`values`) keep the fields the merchant is editing when that data
 * refreshes. React Hook Form applies a form's `resetOptions` to every `reset()` as well, so an
 * explicit reset (Discard, or the values just saved) has to say that it replaces the edits.
 *
 * Discard passes the stored values too: `reset()` with none resets the native form, whose reset
 * event is the one Discard handles, and that loops.
 */
export const KEEP_EDITS = { keepDirtyValues: true } as const;
export const REPLACE_EDITS = { keepDirtyValues: false } as const;

import type { DiffOptions } from '../shared/model';

/**
 * Default diff options used when the caller does not supply any.
 *
 * View-only toggles (diff-only mode, wrapping, ...) are intentionally NOT part
 * of `DiffOptions`; they belong to the UI state and never change the diff.
 */
export const DEFAULT_DIFF_OPTIONS: DiffOptions = {
  ignoreCase: false,
  ignoreWhitespace: false,
};

/** Fill in defaults for a possibly partial options object. */
export function resolveDiffOptions(options?: Partial<DiffOptions> | null): DiffOptions {
  return {
    ignoreCase: Boolean(options?.ignoreCase),
    ignoreWhitespace: Boolean(options?.ignoreWhitespace),
  };
}

/**
 * Process-wide configuration shared across main-process modules.
 *
 * Single source of truth for operation timeouts and window geometry so the
 * same value isn't re-declared in each file (see CLAUDE.md §KISS — one source
 * of truth for config).
 */

/**
 * Maximum time allowed for a single blocking operation: an HTTP request, an
 * individual screenshot capture, and the outer screenshot-capture wait. All
 * three historically hard-coded 15 000 ms independently.
 */
export const OPERATION_TIMEOUT_MS = 15_000

/** Background colour for every app/screenshot window (matches --color-bg-app). */
export const WINDOW_BG_COLOR = '#111827'

/** Minimum size a window (main or screenshot) can be resized to. */
export const WINDOW_MIN = { width: 800, height: 600 } as const

/** Default size of the screenshot-capture window. */
export const SCREENSHOT_WINDOW_SIZE = { width: 1280, height: 800 } as const

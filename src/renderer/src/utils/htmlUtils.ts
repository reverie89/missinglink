// Utility functions for HTML handling in the renderer

/**
 * Escapes HTML characters in a string so they display as text rather than being parsed as HTML
 */
export function escapeHtml(html: string): string {
  return html
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"')
    .replace(/'/g, '&#39;')
}

/**
 * Formats HTML for display with proper indentation
 */
export function formatHtmlForDisplay(html: string): string {
  // Basic indentation for common HTML structures
  return html
    .replace(/></g, '>\n<')  // Add newlines between tags
    .replace(/^\s+|\s+$/g, '')  // Trim whitespace
}

/**
 * Combines escaping and formatting for HTML display
 */
export function formatHtmlCode(html: string): string {
  if (!html) return ''
  const escaped = escapeHtml(html)
  return formatHtmlForDisplay(escaped)
}
// Small output-encoding helpers shared across the server.

/** Escapes text for use inside HTML (element content or a quoted attribute). */
export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/**
 * Makes a request-supplied value safe to put in a log line: line breaks (and the Unicode line
 * separators) are removed, so a crafted URL or header cannot start a forged log entry, and the
 * value is capped in length.
 */
export function forLog(value: unknown, max = 500): string {
    const text = String(value ?? "")
        .replace(/[\u2028\u2029]/g, "")
        .replace(/\n|\r/g, "");
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

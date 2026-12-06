import * as crypto from 'crypto';

/** Generates a 128-bit cryptographic nonce (32 hex chars) for Webview CSP headers. */
export function getNonce(): string {
    return crypto.randomBytes(16).toString('hex');
}

/** Escapes HTML special characters for safe interpolation inside Webview markup/attributes. */
export function escapeHtml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

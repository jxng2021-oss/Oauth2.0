export function stripTrailingSlash(url: string): string {
    return url.endsWith("/") ? url.slice(0, -1) : url;
}

// NEXT_PUBLIC_API_URL is set per-environment (Vercel project env vars); a stray
// trailing slash there previously produced double-slash request URLs (e.g.
// ".../server//users/me"), which browsers refuse to CORS-preflight-redirect.
export const API_BASE_URL = stripTrailingSlash(process.env.NEXT_PUBLIC_API_URL ?? "");

// Shared constants for OAuth-Client-scoped forms/detail views — consolidated here so the
// "new application" wizard's default-client step and the OAuth Client detail page's "OAuth"
// section render from one source instead of duplicating the list independently.

export const SCOPES: { value: string; label: string; desc: string }[] = [
    { value: "openid", label: "openid", desc: "Identity verification" },
    { value: "profile", label: "profile", desc: "Name and picture" },
    { value: "email", label: "email", desc: "Email address" },
    { value: "phone", label: "phone", desc: "Phone number" },
    { value: "address", label: "address", desc: "Postal address" },
    { value: "offline_access", label: "offline_access", desc: "Refresh tokens" },
    { value: "read", label: "read", desc: "Read user data" },
    { value: "write", label: "write", desc: "Write user data" },
];

export type Platform = "web" | "ios" | "android" | "desktop" | "other";

export const PLATFORMS: { value: Platform; label: string; desc: string; defaultName: string }[] = [
    { value: "web", label: "Web", desc: "Server-rendered or single-page web app", defaultName: "Web" },
    { value: "ios", label: "iOS", desc: "Native Apple app", defaultName: "iOS" },
    { value: "android", label: "Android", desc: "Native Android app", defaultName: "Android" },
    { value: "desktop", label: "Desktop", desc: "Native desktop app", defaultName: "Desktop" },
    { value: "other", label: "Other", desc: "CLI, IoT, or anything else", defaultName: "Other" },
];

export function platformLabel(platform: string): string {
    return PLATFORMS.find((p) => p.value === platform)?.label ?? platform;
}

// Display-only — grantTypes/responseTypes/tokenEndpointAuthMethod/pkceRequired are fixed at
// creation time by the backend (see clients/client.repository.ts::create) and aren't
// editable via the console yet.
export const GRANT_TYPE_LABELS: Record<string, string> = {
    AUTHORIZATION_CODE: "Authorization Code",
    REFRESH_TOKEN: "Refresh Token",
    CLIENT_CREDENTIALS: "Client Credentials",
    DEVICE_CODE: "Device Code",
};

export const RESPONSE_TYPE_LABELS: Record<string, string> = {
    CODE: "code",
};

export const TOKEN_ENDPOINT_AUTH_METHOD_LABELS: Record<string, string> = {
    CLIENT_SECRET_BASIC: "Client Secret Basic",
    CLIENT_SECRET_POST: "Client Secret Post",
    NONE: "None (public client)",
};

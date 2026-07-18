// Shared constants for OAuth-Client-scoped forms/detail views — consolidated here so the
// "new application" wizard's default-client step and the OAuth Client detail page's "OAuth"
// section render from one source instead of duplicating the list independently.

import { Globe, Smartphone, Monitor, Terminal, type LucideIcon } from "lucide-react";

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

// "Web" as a pill reads as a status, which it isn't — an icon + plain text reads as what it
// actually is (a fact about the client), matching the OAuth Client detail page's badge rules.
export const PLATFORM_ICONS: Record<string, LucideIcon> = {
    web: Globe,
    ios: Smartphone,
    android: Smartphone,
    desktop: Monitor,
    other: Terminal,
};

export function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

// Only ever called with a concrete value — a null lifetime means "platform default", which the
// API doesn't expose a number for (the default lives in a server env var, not in this
// response), so callers show a plain "Platform default" label instead of calling this.
export function formatDuration(seconds: number): string {
    if (seconds % 86400 === 0) {
        const days = seconds / 86400;
        return `${days} day${days !== 1 ? "s" : ""}`;
    }
    if (seconds % 3600 === 0) {
        const hours = seconds / 3600;
        return `${hours} hour${hours !== 1 ? "s" : ""}`;
    }
    if (seconds % 60 === 0) {
        const minutes = seconds / 60;
        return `${minutes} minute${minutes !== 1 ? "s" : ""}`;
    }
    return `${seconds} second${seconds !== 1 ? "s" : ""}`;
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

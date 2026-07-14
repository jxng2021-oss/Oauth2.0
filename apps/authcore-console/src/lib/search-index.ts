// Curated index of every real, currently navigable page/setting in the console — powers the
// global page/feature search in the dashboard header. Deliberately excludes anything not yet
// built (e.g. passkeys as a real feature) since there'd be nowhere for a match to actually go.

export interface SearchItem {
    label: string;
    // Kept short on purpose (~30 chars) — shown in full on one line, never truncated.
    description: string;
    keywords: string[];
    category: "Navigation" | "Application settings" | "Application data";
    // "global" items resolve to a fixed path. "application" items only make sense while a
    // specific application is open (/applications/[id]/...) and need that id substituted in.
    scope: "global" | "application";
    path: string | ((clientId: string) => string);
}

export const SEARCH_INDEX: SearchItem[] = [
    // ── Global ──
    {
        label: "Overview",
        description: "Stats across all applications",
        keywords: ["home", "dashboard", "stats"],
        category: "Navigation",
        scope: "global",
        path: "/overview",
    },
    {
        label: "Applications",
        description: "All apps in this workspace",
        keywords: ["apps", "clients", "projects"],
        category: "Navigation",
        scope: "global",
        path: "/applications",
    },
    {
        label: "Create application",
        description: "Register a new application",
        keywords: ["new", "add", "register", "app"],
        category: "Navigation",
        scope: "global",
        path: "/applications/new",
    },
    {
        label: "Organisations",
        description: "Manage your org and members",
        keywords: ["org", "team", "members"],
        category: "Navigation",
        scope: "global",
        path: "/organisations",
    },
    {
        label: "Docs",
        description: "SDK guides and examples",
        keywords: ["documentation", "sdk", "guide", "integration", "api reference"],
        category: "Navigation",
        scope: "global",
        path: "/docs",
    },
    {
        label: "Upgrade",
        description: "Plans and pricing",
        keywords: ["billing", "plan", "pricing", "subscription", "upgrade"],
        category: "Navigation",
        scope: "global",
        path: "/upgrade",
    },

    // ── Per-application settings (shown only while an application is open) ──
    {
        label: "General",
        description: "Name, description, logo",
        keywords: ["name", "logo", "description", "settings", "general"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}`,
    },
    {
        label: "Sign-in methods",
        description: "Email, phone, Google, GitHub",
        keywords: ["email", "phone", "username", "google", "github", "login methods"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}`,
    },
    {
        label: "Multi-factor authentication",
        description: "MFA for this application's users",
        keywords: ["mfa", "2fa", "two factor", "otp", "security"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}/security`,
    },
    {
        label: "OAuth provider credentials",
        description: "Bring your own Google/GitHub app",
        keywords: ["google", "github", "oauth", "social login", "bring your own"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}`,
    },
    {
        label: "OAuth Clients",
        description: "Web, iOS, Android clients",
        keywords: ["oauth", "clients", "platform", "client id", "client secret", "redirect uri"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}/oauth-clients`,
    },
    {
        label: "Create OAuth Client",
        description: "Register another platform",
        keywords: ["oauth", "new client", "platform", "web", "ios", "android"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}/oauth-clients/new`,
    },
    {
        label: "Appearance",
        description: "Theme for the hosted login UI",
        keywords: ["theme", "branding", "colors", "light", "dark"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}`,
    },

    // ── Per-application data/resources ──
    {
        label: "API keys",
        description: "Issue and revoke API keys",
        keywords: ["api", "keys", "tokens"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/api-keys`,
    },
    {
        label: "Create API key",
        description: "Issue a new API key",
        keywords: ["api", "new key", "generate"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/api-keys/new`,
    },
    {
        label: "Webhooks",
        description: "Event subscriptions",
        keywords: ["hooks", "events", "subscriptions"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/webhooks`,
    },
    {
        label: "Create webhook",
        description: "Subscribe a URL to events",
        keywords: ["hooks", "new webhook", "subscribe"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/webhooks/new`,
    },
    {
        label: "Signing keys",
        description: "JWKS keys and rotation status",
        keywords: ["jwks", "keys", "rotate", "rsa"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/signing-keys`,
    },
    {
        label: "Audit logs",
        description: "Activity for this application",
        keywords: ["logs", "activity", "events", "history"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/audit-logs`,
    },
    {
        label: "Usage & analytics",
        description: "Token issuance and traffic",
        keywords: ["usage", "analytics", "stats", "metrics", "traffic"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/usage`,
    },
    {
        label: "Users",
        description: "End users who authorized this app",
        keywords: ["users", "consents", "end users", "suspend"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/users`,
    },
    {
        label: "Passkeys",
        description: "Passkeys for this application's users",
        keywords: ["passkey", "webauthn", "biometric"],
        category: "Application settings",
        scope: "application",
        path: (id) => `/applications/${id}/security`,
    },
    {
        label: "Roles & Permissions",
        description: "Define roles and control what this application's users can access",
        keywords: ["roles", "permissions", "rbac", "access control", "identity"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/roles-permissions`,
    },
    {
        label: "Groups",
        description: "Organize this application's users and grant them roles together",
        keywords: ["groups", "teams", "identity"],
        category: "Application data",
        scope: "application",
        path: (id) => `/applications/${id}/groups`,
    },
];

// The docs site map. One list drives the sidebar, search, and previous/next links,
// so adding a page here is all it takes to make it findable.

export type DocLink = {
    title: string;
    href: string;
    description: string;
    // Extra words people might search for that aren't in the title or description.
    keywords?: string;
};

export type DocSection = {
    title: string;
    links: DocLink[];
};

export const NAV: DocSection[] = [
    {
        title: "Get started",
        links: [
            { title: "Introduction", href: "/introduction", description: "What AuthCore is, its parts, and how they fit around your app.", keywords: "overview what is oauth oidc identity provider" },
            { title: "Quickstart: Express", href: "/quickstart", description: "Add sign-in, sessions and protected routes to an Express app.", keywords: "install setup node express tutorial" },
            { title: "Register an application", href: "/applications", description: "Create an app in the console, pick a client type and add redirect URIs.", keywords: "client id secret confidential public redirect uri console" },
        ],
    },
    {
        title: "Concepts",
        links: [
            { title: "The sign-in flow", href: "/concepts/sign-in-flow", description: "Authorization Code + PKCE, step by step: who talks to whom, and why.", keywords: "authorize redirect callback code pkce state nonce consent how it works" },
            { title: "Tokens", href: "/concepts/tokens", description: "Access, ID and refresh tokens: what each is for, their claims, and rotation.", keywords: "jwt access token id token refresh token claims expiry rotation reuse detection" },
            { title: "Signing keys & JWKS", href: "/concepts/signing-keys", description: "Per-application RS256 keys, how they rotate, and how verification finds them.", keywords: "rs256 jwks kid rotation public key verify" },
            { title: "Workspaces & applications", href: "/concepts/workspaces", description: "How workspaces group applications, and what belongs to each.", keywords: "tenant workspace team organization" },
        ],
    },
    {
        title: "SDK · @authcore/sdk",
        links: [
            { title: "AuthCore client", href: "/sdk/client", description: "Constructor options and every method on the AuthCore class.", keywords: "new AuthCore config getAuthorizationUrl exchangeCodeForTokens verifyAccessToken refreshTokens getUserInfo" },
            { title: "Express middleware", href: "/sdk/middleware", description: "requireAuth, optionalAuth, scope, permission and role guards.", keywords: "requireAuth optionalAuth requireScope requirePermission requireRole bearer" },
            { title: "Sessions", href: "/sdk/sessions", description: "The encrypted session cookie, silent refresh, and logging out.", keywords: "establishSession destroySession logout cookie refresh revoke" },
            { title: "Errors", href: "/sdk/errors", description: "Every error class, its code, and the HTTP status it maps to.", keywords: "authcoreErrorHandler UnauthorizedError InvalidTokenError InsufficientScopeError" },
            { title: "Passport strategy", href: "/sdk/passport", description: "Use AuthCore through Passport if your app already does.", keywords: "passport AuthCoreStrategy express-session" },
        ],
    },
    {
        title: "Guides",
        links: [
            { title: "Roles & permissions", href: "/guides/roles-permissions", description: "Gate routes on the roles and permissions you define in the console.", keywords: "rbac effective access identity groups authorization" },
            { title: "Webhooks", href: "/guides/webhooks", description: "Receive signed events when users sign in, consent or are updated.", keywords: "events hmac signature verifyWebhook x-webhook-signature" },
        ],
    },
    {
        title: "Reference",
        links: [
            { title: "OAuth endpoints", href: "/reference/endpoints", description: "Every public OAuth / OIDC endpoint the AuthCore server exposes.", keywords: "authorize token userinfo revoke discovery well-known openid-configuration jwks api" },
            { title: "Troubleshooting", href: "/troubleshooting", description: "Common errors, what they mean, and how to fix them.", keywords: "error cors redirect_uri mismatch invalid_grant 401 403 debug" },
        ],
    },
];

export const ALL_LINKS: DocLink[] = NAV.flatMap((s) => s.links);

export function neighbours(href: string): { prev?: DocLink; next?: DocLink } {
    const i = ALL_LINKS.findIndex((l) => l.href === href);
    if (i < 0) return {};
    return { prev: ALL_LINKS[i - 1], next: ALL_LINKS[i + 1] };
}

export function sectionOf(href: string): string | undefined {
    return NAV.find((s) => s.links.some((l) => l.href === href))?.title;
}

export const CONSOLE_URL = (process.env.NEXT_PUBLIC_CONSOLE_URL ?? "http://localhost:3001").replace(/\/+$/, "");

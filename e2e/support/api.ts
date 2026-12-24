// A minimal API client for test setup (arranging state the browser test then exercises).
// It sends no Origin/Referer, so the server treats it as a non-browser client, exactly like the SDK
// or a backend would call it, and it keeps cookies in a small jar.
import crypto from "node:crypto";
import { Redis } from "ioredis";
import * as OTPAuth from "otpauth";
import { inbox, waitForCode } from "./mail";

export const API = process.env.API_URL ?? "http://localhost:4000";
export const ACCOUNTS = "http://localhost:3000";
export const HOSTED_UI = "http://localhost:3002";

export class ApiClient {
    private cookies = new Map<string, string>();

    async call<T = unknown>(
        method: string,
        path: string,
        body?: unknown,
        headers: Record<string, string> = {}
    ): Promise<T> {
        const res = await fetch(API + path, {
            method,
            headers: {
                ...(body === undefined ? {} : { "content-type": "application/json" }),
                ...(this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
                ...headers,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            redirect: "manual",
        });
        for (const c of res.headers.getSetCookie()) {
            const [pair] = c.split(";");
            const i = pair.indexOf("=");
            this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
        }
        const text = await res.text();
        const data = text ? JSON.parse(text) : undefined;
        if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
        return data as T;
    }
}

// A random password that satisfies the signup policy (length, entropy, and no runs like "abc",
// "987" or "aaaa"), so the form never blocks on an unlucky random value.
function strongPassword(): string {
    for (;;) {
        const p = `Corr3ct-Horse-${crypto.randomBytes(8).toString("base64url")}!`;
        let ok = !/(.)\1{3,}/.test(p);
        for (let i = 0; ok && i < p.length - 2; i++) {
            const [a, b, c] = [p.charCodeAt(i), p.charCodeAt(i + 1), p.charCodeAt(i + 2)];
            if ((b === a + 1 && c === b + 1) || (b === a - 1 && c === b - 1)) ok = false;
        }
        if (ok) return p;
    }
}

export type TestUser = { email: string; password: string; givenName: string; familyName: string; username: string };

export function newUser(label: string): TestUser {
    const tag = `${label}-${crypto.randomBytes(4).toString("hex")}`;
    return {
        email: `${tag}@example.test`,
        password: strongPassword(),
        givenName: "E2E",
        familyName: label,
        username: tag.replace(/[^a-z0-9]/gi, "").slice(0, 20),
    };
}

/** Creates a verified account through the real two-step signup (code delivered via Mailpit). */
export async function signUp(user: TestUser): Promise<ApiClient> {
    const api = new ApiClient();
    const mark = await inbox(user.email);
    await api.call("POST", "/users/signup/start", user);
    const code = await waitForCode(user.email, mark);
    await api.call("POST", "/users/signup/verify", { email: user.email, code });
    await api.call("POST", "/users/login", { email: user.email, password: user.password });
    return api;
}

/**
 * Enables TOTP MFA (email step-up, setup, confirm). Returns a function that resolves to the next
 * code the server will accept: the server refuses to accept the same code twice (replay
 * protection), so it waits for a fresh 30-second time step after the one used to enable MFA.
 */
export async function enableTotp(api: ApiClient, user: TestUser): Promise<() => Promise<string>> {
    const mark = await inbox(user.email);
    await api.call("POST", "/users/me/security-verification/request", { action: "mfa_enable" });
    const code = await waitForCode(user.email, mark);
    await api.call("POST", "/users/me/security-verification/confirm", { action: "mfa_enable", code });
    const { secret } = await api.call<{ secret: string }>("POST", "/users/me/mfa/setup");
    const totp = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30 });
    let lastUsed = totp.generate();
    await api.call("POST", "/users/me/mfa/enable", { totpCode: lastUsed });
    return async () => {
        while (totp.generate() === lastUsed) await new Promise((r) => setTimeout(r, 500));
        lastUsed = totp.generate();
        return lastUsed;
    };
}

/** Clears the per-IP/per-user rate-limit counters: every test runs from the same IP. */
export async function resetRateLimits(): Promise<void> {
    const redis = new Redis({
        host: "localhost",
        port: Number(process.env.CI_REDIS_PORT ?? 6379),
        lazyConnect: true,
        maxRetriesPerRequest: 1,
    });
    await redis.connect();
    const keys = await redis.keys("rl:*");
    if (keys.length) await redis.del(...keys);
    await redis.quit();
}

/**
 * Registers an application in a fresh workspace, as a developer would. PUBLIC = a browser/mobile
 * app (PKCE only, never gets refresh tokens); CONFIDENTIAL = a web app with a backend (PKCE +
 * client secret).
 */
export async function registerApp(
    developer: ApiClient,
    redirectUri: string,
    clientType: "PUBLIC" | "CONFIDENTIAL" = "PUBLIC",
    allowedScopes = "openid profile email offline_access"
) {
    const tag = crypto.randomBytes(3).toString("hex");
    const workspace = await developer.call<{ id: string }>("POST", "/workspaces", {
        name: `E2E ${tag}`,
        slug: `e2e-${tag}`,
    });
    const created = await developer.call<{
        application: { id: string; name: string };
        defaultClient: { clientId: string };
        clientSecret?: string;
    }>(
        "POST",
        "/applications",
        { name: `E2E App ${tag}`, clientType, platform: "web", allowedScopes, redirectUris: [redirectUri] },
        { "x-workspace-id": workspace.id }
    );
    return {
        name: created.application.name,
        applicationId: created.application.id,
        workspaceId: workspace.id,
        clientId: created.defaultClient.clientId,
        clientSecret: created.clientSecret,
    };
}

/** Adds another OAuth client to an existing application (same signing keys, separate credentials). */
export async function addClient(
    developer: ApiClient,
    app: { applicationId: string; workspaceId: string },
    opts: { redirectUri: string; clientType: "PUBLIC" | "CONFIDENTIAL"; allowedScopes: string }
) {
    const created = await developer.call<{ client: { clientId: string }; clientSecret?: string }>(
        "POST",
        `/applications/${app.applicationId}/oauth-clients`,
        {
            name: `Client ${crypto.randomBytes(2).toString("hex")}`,
            platform: "web",
            clientType: opts.clientType,
            allowedScopes: opts.allowedScopes,
            redirectUris: [opts.redirectUri],
        },
        { "x-workspace-id": app.workspaceId }
    );
    return { clientId: created.client.clientId, clientSecret: created.clientSecret };
}

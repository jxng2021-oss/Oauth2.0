import { API_BASE_URL } from "@/lib/api-url";

// hooks/use-api.ts
import axios from "axios";

axios.defaults.withCredentials = true;

// ✅ Create a SINGLE instance outside the hook
const apiInstance = axios.create({
    baseURL: API_BASE_URL,
    withCredentials: true,
    headers: {
        'x-app-type': 'console',  // Identify as console app
    },
});

// Every workspace-scoped endpoint (clients, api-keys, webhooks, audit logs) reads the
// active workspace from this header — kept in sync with localStorage by WorkspaceContext
// so this plain axios module (outside React) can still attach it to every request.
apiInstance.interceptors.request.use((config) => {
    if (typeof window !== "undefined") {
        const workspaceId = localStorage.getItem("activeWorkspaceId");
        if (workspaceId) {
            config.headers["x-workspace-id"] = workspaceId;
        }
    }
    return config;
});

// Double-submit-cookie CSRF defense (Finding API-01 / Ticket SEC-021 (21b)). The API lives on a
// different origin than this app, so document.cookie can never see the csrf_token cookie it
// sets — the token is instead learned from the x-csrf-token response header (present on every
// response, CORS-exposed) and echoed back as a request header on the next mutating call.
let csrfToken: string | null = null;

// Every response carries the token, error responses included, and every one that creates the
// csrf_token cookie also sets it. Learn it from both: a 401 (e.g. /users/me for a signed-out
// visitor) racing the first successful request could otherwise replace the cookie with a
// token this app never saw, and the next form submit failed with "CSRF token missing or invalid".
apiInstance.interceptors.response.use(
    (response) => {
        const token = response.headers["x-csrf-token"];
        if (token) csrfToken = token;
        return response;
    },
    (error) => {
        const token = error?.response?.headers?.["x-csrf-token"];
        if (token) csrfToken = token;
        return Promise.reject(error);
    }
);

apiInstance.interceptors.request.use((config) => {
    const method = (config.method ?? "get").toUpperCase();
    if (csrfToken && !["GET", "HEAD", "OPTIONS"].includes(method)) {
        config.headers = config.headers ?? {};
        config.headers["x-csrf-token"] = csrfToken;
    }
    return config;
});

// The CSRF token above is otherwise only learned as a side effect of AuthProvider's own
// GET /users/me — which is deliberately skipped while on /auth/login (to avoid a pointless
// auth check on a page whose whole point is that the visitor isn't authenticated yet). That
// left a real gap: a session whose very first request is the login POST itself (e.g. a fresh
// tab landing directly on /auth/login) had no token to attach and got rejected outright.
// This unconditional, side-effect-free bootstrap call runs once on module load — independent
// of route or auth state — specifically to prime the token before any form can be submitted.
if (typeof window !== "undefined") {
    apiInstance.get("/health").catch(() => {});
}

// ✅ Attach interceptor to the SINGLE instance
// The backend transparently refreshes the access token using the refresh-token
// cookie when needed, so a 401 here means the user is truly unauthenticated.
// Pages that are publicly browsable whether or not the visitor is signed in — every page
// still calls GET /users/me on mount (via AuthProvider) to check session state, and that
// 401 for a logged-out visitor must not force a redirect away from these.
const PUBLIC_PATH_PREFIXES = ["/auth/login", "/auth/signup", "/docs", "/upgrade"];

function isPublicPath(pathname: string): boolean {
    if (pathname === "/") return true;
    return PUBLIC_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

apiInstance.interceptors.response.use(
    (response) => response,
    async (error) => {

        if (typeof window !== 'undefined' && isPublicPath(window.location.pathname)) {
            return Promise.reject(error);
        }

        if (error.response?.status === 401) {
            window.location.href = "/auth/login";
        }

        return Promise.reject(error);
    }
);

// ✅ Return the same instance every time
export function useApi() {
    return apiInstance;
}

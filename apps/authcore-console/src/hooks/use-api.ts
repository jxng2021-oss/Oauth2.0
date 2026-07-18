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

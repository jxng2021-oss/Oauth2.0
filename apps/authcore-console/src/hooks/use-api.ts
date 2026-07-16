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
apiInstance.interceptors.response.use(
    (response) => response,
    async (error) => {

        if (typeof window !== 'undefined' && (window.location.pathname === '/auth/login' || window.location.pathname === '/')) {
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

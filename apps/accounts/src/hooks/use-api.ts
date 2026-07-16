import { API_BASE_URL } from "@/lib/api-url";

// hooks/use-api.ts
import axios from "axios";

axios.defaults.withCredentials = true;

// ✅ Create a SINGLE instance outside the hook
const apiInstance = axios.create({
    baseURL: API_BASE_URL,
    withCredentials: true,
    headers: {
        'x-app-type': 'accounts',  // Identify as console app
    },
});

// ✅ Attach interceptor to the SINGLE instance
// The backend transparently refreshes the access token using the refresh-token
// cookie when needed, so a 401 here means the user is truly unauthenticated.
apiInstance.interceptors.response.use(
    (response) => response,
    async (error) => {

        if (typeof window !== 'undefined' && window.location.pathname === '/auth/login') {
            return Promise.reject(error);
        }

        if (error.response?.status === 401) {

            const isOnProtectedPage = window.location.pathname !== '/' &&
                                      window.location.pathname !== '/auth/login';

            if (isOnProtectedPage) {
                window.location.href = "/auth/login";
            }
        }

        return Promise.reject(error);
    }
);

// ✅ Return the same instance every time
export function useApi() {
    return apiInstance;
}

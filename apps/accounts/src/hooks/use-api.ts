// hooks/use-api.ts
import axios from "axios";

axios.defaults.withCredentials = true;

// Queue for requests while refreshing
let isRefreshing = false;
let failedQueue: Array<{
    resolve: (value: unknown) => void;
    reject: (reason?: unknown) => void;
}> = [];

const processQueue = (error: any = null) => {
    failedQueue.forEach(promise => {
        if (error) {
            promise.reject(error);
        } else {
            promise.resolve(null);
        }
    });
    failedQueue = [];
};

// ✅ Create a SINGLE instance outside the hook
const apiInstance = axios.create({
    baseURL: process.env.NEXT_PUBLIC_API_URL,
    withCredentials: true,
    headers: {
        'x-app-type': 'accounts',  // Identify as console app
    },
});

// ✅ Attach interceptor to the SINGLE instance
// hooks/use-api.ts

apiInstance.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;

        if (typeof window !== 'undefined' && window.location.pathname === '/auth/login') {
            return Promise.reject(error);
        }
        
        
        // ✅ Remove hasValidRefreshToken check
        // Always try to refresh on 401 (let the backend decide)
        if (error.response?.status === 401 && !originalRequest._retry) {
            
            if (isRefreshing) {
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                }).then(() => {
                    return apiInstance(originalRequest);
                });
            }

            originalRequest._retry = true;
            isRefreshing = true;

            try {
                console.log("🔄 Refreshing token...");
                const refreshRes = await axios.post(
                    `${process.env.NEXT_PUBLIC_API_URL}/users/refresh-token`,
                    {},
                    { withCredentials: true }
                );
                console.log("✅ Refresh response:", refreshRes.status);
                
                processQueue();
                console.log("🔄 Retrying original request:", originalRequest.url);
                const retryResult = await apiInstance(originalRequest);
                console.log("✅ Retry successful:", retryResult.status);
                return retryResult;
            } catch (refreshError: any) {
                console.log("❌ Refresh or retry failed:", refreshError);
                processQueue(refreshError);
                
                // ✅ Only redirect if refresh fails with 403 (invalid/expired refresh token)
                const isOnProtectedPage = window.location.pathname !== '/' && 
                                          window.location.pathname !== '/auth/login';
                
                if (isOnProtectedPage && (refreshError.response?.status === 403 || refreshError.response?.status === 400)) {
                    window.location.href = "/auth/login";
                }
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }
        
        return Promise.reject(error);
    }
);

// ✅ Return the same instance every time
export function useApi() {
    return apiInstance;
}
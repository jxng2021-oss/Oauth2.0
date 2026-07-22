"use client"

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react"
import { useRouter } from "next/navigation";
import { useApi } from "@/hooks/use-api";
import { loginWithPasskey as loginWithPasskeyRequest } from "@/lib/passkey";
import { API_BASE_URL } from "@/lib/api-url";


export interface AuthUser {
    id: string;
    email: string;
    username: string;
    givenName: string | null;
    familyName: string | null;
    picture: string | null;
    role: string;
    mfaEnabled: boolean;
    emailVerified: boolean;
}

interface AuthContextValue {
    user: AuthUser | null;
    loading: boolean;
    login: (email: string, password: string) => Promise<{ mfaRequired: boolean; userId?: string; challengeToken?: string; hasPasskey?: boolean }>;
    loginWithPasskey: () => Promise<void>;
    logout: () => void;
    refreshUser: (skipPathCheck?: boolean) => Promise<void>;
    logoutOnLanding: (skipPathCheck?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);


export function AuthProvider({ children }: { children: ReactNode }) {

    const router = useRouter();
    const [user, setUser] = useState<AuthUser | null>(null);
    const [loading, setLoading] = useState(true);
    const api = useApi();

    // Fetch user with automatic refresh on 401
    const fetchUser = useCallback(async (skipPathCheck = false): Promise<AuthUser | null> => {

        if (!skipPathCheck && typeof window !== 'undefined') {
        const pathname = window.location.pathname;
        if (pathname === '/auth/login') {
            return null;
        }
    }

        try {
            const res = await api.get(
                `${API_BASE_URL}/users/me`,
                { withCredentials: true }
            );
            setUser(res.data);
            return res.data;
        } catch (error: any) {
            // Other error or refresh failed
            setUser(null);
            return null;
        }
    }, [api]);

    // Restore session on mount
    useEffect(() => {
        const restoreSession = async () => {
            setLoading(true);
            await fetchUser();  // ✅ No try-catch needed since fetchUser doesn't throw
            setLoading(false);
        };
        restoreSession();
    }, [fetchUser]);


    const login = async (email: string, password: string) => {
        const res = await api.post(
            `${API_BASE_URL}/users/login`,
            { email, password },
            { withCredentials: true }
        );

        if (res.data.mfaRequired) {
            return { mfaRequired: true, userId: res.data.userId as string, challengeToken: res.data.challengeToken as string, hasPasskey: !!res.data.hasPasskey };
        }

        // Fetch user after successful login (cookies are already set)
        const userData = await fetchUser(true);

        return { mfaRequired: false };
    };

    // Passkey login bypasses the separate password+TOTP MFA step entirely — the passkey itself
    // (device possession + biometric/PIN) is already a strong two-factor-equivalent.
    const loginWithPasskey = async () => {
        await loginWithPasskeyRequest(api);
        await fetchUser(true);
    };

    const logout = useCallback(async () => {
        try {
            await api.post(
                `${API_BASE_URL}/users/logout`,
                {},
                { withCredentials: true }
            );
        } catch (error) {
            // Ignore logout errors
        }
        setUser(null);
        window.location.href = "/";
    }, [router]);

    const logoutOnLanding = useCallback(async () => {

        try {
            await api.post(
                `${API_BASE_URL}/users/logout`,
                {},
                { withCredentials: true }
            );
        } catch (error) {
            // Ignore logout errors
        }
        setUser(null);
    }, [router])

    const refreshUser = useCallback(async (skipPathCheck = false) => {
        await fetchUser(skipPathCheck);
    }, [fetchUser]);


    return (
        <AuthContext.Provider
        value={{ user, loading, login, loginWithPasskey, logout, refreshUser, logoutOnLanding }}
        >
        {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    
    const ctx = useContext(AuthContext);

    if (!ctx) throw new Error("useAuth must be used within AuthProvider");
    return ctx;
}
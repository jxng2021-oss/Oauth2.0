"use client";

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useApi } from "@/hooks/use-api";
import { API_BASE_URL } from "@/lib/api-url";

export interface AdminAuthUser {
    id: string;
    email: string;
    username: string;
    givenName: string | null;
    familyName: string | null;
    picture: string | null;
}

export interface AdminRoleSummary {
    id: string;
    name: string;
    description: string | null;
}

interface AuthContextValue {
    user: AdminAuthUser | null;
    roles: AdminRoleSummary[];
    permissions: string[];
    loading: boolean;
    // Authenticated as a real AuthCore user, but holds zero internal admin roles.
    isAuthenticatedNonAdmin: boolean;
    hasPermission: (name: string) => boolean;
    login: (
        email: string,
        password: string
    ) => Promise<{ mfaRequired: boolean; userId?: string; challengeToken?: string; hasPasskey?: boolean }>;
    verifyMfa: (userId: string, totpCode: string, challengeToken: string) => Promise<void>;
    logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const router = useRouter();
    const api = useApi();

    const [user, setUser] = useState<AdminAuthUser | null>(null);
    const [roles, setRoles] = useState<AdminRoleSummary[]>([]);
    const [permissions, setPermissions] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [isAuthenticatedNonAdmin, setIsAuthenticatedNonAdmin] = useState(false);

    const fetchSession = useCallback(
        async (skipPathCheck = false) => {
            if (!skipPathCheck && typeof window !== "undefined" && window.location.pathname === "/auth/login") {
                return;
            }

            try {
                // Finding SESSION-02 (part 2) / Ticket SEC-046 — the admin app's access/refresh
                // cookies are now Path-scoped to /internal-admin, so this must call the
                // /internal-admin/auth alias rather than the shared /users/me (which the browser
                // would no longer attach the admin cookie to).
                const userRes = await api.get(`${API_BASE_URL}/internal-admin/auth/me`);
                setUser(userRes.data);

                try {
                    const adminRes = await api.get(`${API_BASE_URL}/internal-admin/me`);
                    setRoles(adminRes.data.roles);
                    setPermissions(adminRes.data.permissions);
                    setIsAuthenticatedNonAdmin(false);
                } catch {
                    // Valid AuthCore account, but no internal admin role granted.
                    setRoles([]);
                    setPermissions([]);
                    setIsAuthenticatedNonAdmin(true);
                }
            } catch {
                setUser(null);
                setRoles([]);
                setPermissions([]);
                setIsAuthenticatedNonAdmin(false);
            }
        },
        [api]
    );

    useEffect(() => {
        (async () => {
            setLoading(true);
            await fetchSession();
            setLoading(false);
        })();
    }, [fetchSession]);

    const login = async (email: string, password: string) => {
        const res = await api.post(`${API_BASE_URL}/internal-admin/auth/login`, { email, password });

        if (res.data.mfaRequired) {
            return {
                mfaRequired: true,
                userId: res.data.userId as string,
                challengeToken: res.data.challengeToken as string,
                hasPasskey: !!res.data.hasPasskey,
            };
        }

        await fetchSession(true);
        return { mfaRequired: false };
    };

    const verifyMfa = async (userId: string, totpCode: string, challengeToken: string) => {
        await api.post(`${API_BASE_URL}/internal-admin/auth/verify-mfa`, { userId, totpCode, challengeToken });
        await fetchSession(true);
    };

    const logout = useCallback(async () => {
        try {
            await api.post(`${API_BASE_URL}/internal-admin/auth/logout`, {});
        } catch {
            // Ignore logout errors
        }
        setUser(null);
        setRoles([]);
        setPermissions([]);
        router.push("/auth/login");
    }, [router, api]);

    const hasPermission = useCallback((name: string) => permissions.includes(name), [permissions]);

    return (
        <AuthContext.Provider
            value={{
                user,
                roles,
                permissions,
                loading,
                isAuthenticatedNonAdmin,
                hasPermission,
                login,
                verifyMfa,
                logout,
            }}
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

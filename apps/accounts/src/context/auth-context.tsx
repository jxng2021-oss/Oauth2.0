"use client"

import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from "react"
import { useRouter } from "next/navigation";
import axios from "axios"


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

interface AuthTokens {
    accessToken: string;
    refreshToken: string;
}

interface AuthContextValue {
    user: AuthUser | null;
    tokens: AuthTokens | null;
    loading: boolean;
    login: (email: string, password: string) => Promise<{ mfaRequired: boolean; userId?: string }>;
    logout: () => void;
    setSession: (user: AuthUser, tokens: AuthTokens) => void;
    refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = "authcore_tokens";

const refreshAccessToken = async (): Promise<string | null> => {

    const stored = localStorage.getItem(TOKEN_KEY);

    if (!stored) return null;

    try {
        const { refreshToken } = JSON.parse(stored);
        
        const res = await axios.post(
            `${process.env.NEXT_PUBLIC_API_URL}/users/refresh-token`,
            { refresh_token: refreshToken }
        );
        
        const newTokens = {
            accessToken: res.data.access_token,
            refreshToken: res.data.refresh_token
        };
        
        localStorage.setItem(TOKEN_KEY, JSON.stringify(newTokens));
        return newTokens.accessToken;
        
    } catch (error) {
        localStorage.removeItem(TOKEN_KEY);
        return null;
    }
}

export function AuthProvider({ children }: { children: ReactNode }) {

    const router = useRouter();
    const [user, setUser] = useState<AuthUser | null>(null);
    const [tokens, setTokens] = useState<AuthTokens | null>(null);
    const [loading, setLoading] = useState(true);

    // restore session on mount
    useEffect(() => {
        
        const restoreSession = async () => {

            const stored = localStorage.getItem(TOKEN_KEY);

            if (stored) {

                try {

                    const parsed = JSON.parse(stored) as AuthTokens;
                    setTokens(parsed);
                    await fetchUser(parsed.accessToken);  // ← Wait for this to complete
                } catch (error) {
                    console.error("Failed to restore session:", error);
                    localStorage.removeItem(TOKEN_KEY);
                    setUser(null);
                    setTokens(null);
                }
            }
            setLoading(false);
        };
        restoreSession();
    }, []);

    const fetchUser = async (accessToken: string, retried = false) => {

        try {

            const res = await axios.get(
                `${process.env.NEXT_PUBLIC_API_URL}/users/me`,
                { headers: { Authorization: `Bearer ${accessToken}` } }
            );

            setUser(res.data as AuthUser);
        } catch (error: any) {
            
            if (error.response?.status === 401 && !retried) {

                const newToken = await refreshAccessToken();

                if (newToken) {
                    // update tokens in state
                    const stored = localStorage.getItem(TOKEN_KEY);

                    if (stored) {
                        setTokens(JSON.parse(stored));
                    }

                    return fetchUser(newToken, true);
                }
            }

            // Refresh failed or other error
            localStorage.removeItem(TOKEN_KEY);
            setUser(null);
            setTokens(null);
            throw error;
        }
    };

    const login = async (email: string, password: string) => {

        const res = await axios.post(
            `${process.env.NEXT_PUBLIC_API_URL}/users/login`,
            { email, password }
        );

        if (res.data.mfaRequired) {
            return { mfaRequired: true, userId: res.data.userId as string };
        }

        const newTokens: AuthTokens = {
            accessToken: res.data.accessToken as string,
            refreshToken: res.data.refreshToken as string,
        };

        localStorage.setItem(TOKEN_KEY, JSON.stringify(newTokens));
        setTokens(newTokens);
        setUser(res.data.user as AuthUser);

        return { mfaRequired: false };
    };

    const logout = useCallback(() => {
        
        if (tokens?.accessToken) {
            axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/users/logout`, 
                {},
                { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
            )
            .catch(() => {});
        }

        localStorage.removeItem(TOKEN_KEY);
        setUser(null);
        setTokens(null);
        router.push("/auth/login");
    }, [tokens, router]);

    const setSession = (newUser: AuthUser, newTokens: AuthTokens) => {

        localStorage.setItem(TOKEN_KEY, JSON.stringify(newTokens));
        setTokens(newTokens);
        setUser(newUser);
    };

    const refreshUser = async () => {

        if (tokens?.accessToken) {
            await fetchUser(tokens?.accessToken);
        }
    };

    return (
        <AuthContext.Provider
        value={{ user, tokens, loading, login, logout, setSession, refreshUser }}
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
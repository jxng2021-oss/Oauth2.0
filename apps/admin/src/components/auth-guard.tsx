"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { Skeleton } from "@/components/ui/skeleton";

export function AuthGuard({ children }: { children: React.ReactNode }) {
    const { user, loading, isAuthenticatedNonAdmin, logout } = useAuth();
    const router = useRouter();

    useEffect(() => {
        if (loading) return;
        if (!user) router.push("/auth/login");
    }, [user, loading, router]);

    if (loading) {
        return (
            <div className="flex-1 min-h-screen p-8">
                <Skeleton className="h-6 w-48 mb-6" />
                <Skeleton className="h-20 w-full rounded-xl mb-4" />
                <Skeleton className="h-24 w-full rounded-xl mb-4" />
                <Skeleton className="h-24 w-full rounded-xl" />
            </div>
        );
    }

    if (!user) return null;

    // A real AuthCore account, just not one with any internal admin role — never let them
    // see any Admin app content, per instructions.md's "Only authenticated AuthCore
    // administrators with valid internal permissions may access it."
    if (isAuthenticatedNonAdmin) {
        return (
            <div className="min-h-screen flex items-center justify-center p-8">
                <div className="card p-6 max-w-sm text-center">
                    <h1 className="text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Access denied
                    </h1>
                    <p className="text-xs mb-4" style={{ color: "var(--text-secondary)" }}>
                        Your AuthCore account does not have any internal administrator role.
                    </p>
                    <button onClick={logout} className="btn-secondary">
                        Sign out
                    </button>
                </div>
            </div>
        );
    }

    return <>{children}</>;
}

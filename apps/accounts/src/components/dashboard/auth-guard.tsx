"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { Skeleton } from "@/components/ui/skeleton";

export function AuthGuard({ children }: { children: React.ReactNode }) {
    const { user, loading } = useAuth();
    const router = useRouter();

    useEffect(() => {
        if (!loading && !user) {
            router.push("/auth/login");
        }
    }, [user, loading, router]);

    if (loading) {
        return (
            <div className="flex-1 min-h-screen" style={{ padding: 32 }}>
                <Skeleton className="h-6 w-48 mb-8" />
                <Skeleton className="h-32 w-full rounded-xl mb-4" />
                <Skeleton className="h-32 w-full rounded-xl mb-4" />
                <Skeleton className="h-24 w-2/3 rounded-xl" />
            </div>
        );
    }

    if (!user) return null;

    return <>{children}</>;
}

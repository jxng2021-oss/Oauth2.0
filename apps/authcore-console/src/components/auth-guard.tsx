"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { Skeleton } from "@/components/ui/skeleton";

export function AuthGuard({ children }: { children: React.ReactNode }) {
    const { user, loading } = useAuth();
    const router = useRouter();
    const pathname = usePathname();

    useEffect(() => {
        if (loading) return;

        if (!user) {
            router.push("/auth/login");
            return;
        }

        // First-time (or not-yet-finished) users get routed through onboarding before they
        // can reach any other authenticated page.
        if (!user.onboardingCompletedAt && pathname !== "/onboarding") {
            router.push("/onboarding");
        }
    }, [user, loading, pathname, router]);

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
    return <>{children}</>;
}

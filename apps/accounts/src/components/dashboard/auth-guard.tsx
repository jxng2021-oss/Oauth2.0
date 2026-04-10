"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/hooks/use-auth"
import { Loader2 } from "lucide-react"

export function AuthGuard({ children }: { children: React.ReactNode }) {

    const { user, loading } = useAuth();
    const router = useRouter();

    useEffect(() => {
        
        if (!loading && !user) {
            router.push("/auth/login");
        }
    }, [user, loading, router])

    if (loading) {
        return (
        <div
            className="flex-1 flex items-center justify-center min-h-screen"
            style={{ color: "rgba(255,255,255,0.3)" }}
        >
            <Loader2 size={20} className="animate-spin" />
        </div>
        );
    }

    if (!user) return null;

    return <>{children}</>
}
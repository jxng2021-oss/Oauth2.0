"use client";

// The only auth-aware bits of the landing page. Same logic as before the redesign:
// signed in → "Open console" (/overview); signed out → "Start building" (/auth/signup).

import Link from "next/link";
import type { ReactNode } from "react";
import { useAuth } from "@/hooks/use-auth";

export function usePrimaryCta() {
    const { user } = useAuth();
    return user
        ? { href: "/overview", label: "Open console", short: "Console", signedIn: true }
        : { href: "/auth/signup", label: "Start building", short: "Get started", signedIn: false };
}

export function PrimaryCta({
    className,
    short = false,
    children,
}: {
    className?: string;
    short?: boolean;
    children?: ReactNode;
}) {
    const cta = usePrimaryCta();
    return (
        <Link href={cta.href} className={className}>
            {short ? cta.short : cta.label}
            {children}
        </Link>
    );
}

/** Rendered only for signed-out visitors, like the original page. */
export function SignInLink({ className }: { className?: string }) {
    const { user } = useAuth();
    if (user) return null;
    return (
        <Link href="/auth/login" className={className}>
            Sign in
        </Link>
    );
}

"use client"

import Link from "next/link"
import { ConsoleLogo } from "./console-logo"

// Full-viewport takeover shown when a request the page depends on comes back 403 — most
// commonly requireApplication rejecting a cross-tenant access attempt (Finding TENANT-01 /
// Ticket SEC-001). Deliberately doesn't reuse the dashboard sidebar/header chrome: a 403 means
// the viewer has no legitimate reason to be looking at this resource at all, so the page should
// read as "you don't belong here," not as a normal dashboard screen with an empty content area —
// styled after GitHub's own 403/404 treatment (plain top bar, centered code + message, no nav).
export function ForbiddenPage({
    message = "You don't have permission to view this application.",
}: {
    message?: string;
}) {
    return (
        <div
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 100,
                background: "var(--color-canvas)",
                display: "flex",
                flexDirection: "column",
            }}
        >
            <div
                className="shrink-0 flex items-center h-14 px-4 md:px-6"
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
            >
                <Link href="/overview" className="flex items-center">
                    <ConsoleLogo size="sm" />
                </Link>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center px-4 text-center">
                <p
                    className="font-semibold"
                    style={{
                        fontSize: "clamp(64px, 12vw, 120px)",
                        lineHeight: 1,
                        color: "var(--color-ink)",
                        letterSpacing: "-0.03em",
                    }}
                >
                    403
                </p>
                <h1
                    className="text-[22px] font-medium tracking-tight mt-4 mb-2"
                    style={{ color: "var(--color-ink)" }}
                >
                    Forbidden
                </h1>
                <p className="text-sm max-w-sm mb-6" style={{ color: "var(--color-body)" }}>
                    {message}
                </p>
                <Link href="/overview" className="btn-secondary" style={{ width: "auto", padding: "10px 20px" }}>
                    Back to dashboard
                </Link>
            </div>
        </div>
    );
}

"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { useAppSummary } from "@/lib/app-summary";

export default function ApplicationLayout({ children }: { children: React.ReactNode }) {
    const params = useParams();
    const pathname = usePathname();
    const applicationId = params.id as string;
    const app = useAppSummary(applicationId);

    // The configuration page has its own detailed deactivation card (with reactivate/delete
    // actions) — this banner is only for the other sub-pages, which just need a pointer back.
    const isMainApplicationPage = pathname === `/applications/${applicationId}`;
    const showBanner = !!app && !app.isActive && !isMainApplicationPage;

    return (
        <>
            {showBanner && (
                <div className="px-4 md:px-8 pt-5 mx-auto w-full" style={{ maxWidth: 1160 }}>
                    <div
                        role="status"
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl px-4 py-3"
                        style={{
                            background: "var(--color-warning-bg)",
                            border: "1px solid var(--color-warning-border)",
                        }}
                    >
                        <div className="flex items-center gap-2.5 min-w-0">
                            <AlertTriangle
                                size={15}
                                style={{ color: "var(--color-warning-text)" }}
                                className="shrink-0"
                            />
                            <p className="text-[13px]" style={{ color: "var(--color-body)" }}>
                                <strong style={{ color: "var(--color-ink)", fontWeight: 500 }}>{app!.name}</strong> is
                                deactivated. Sign-ins are paused until it&apos;s reactivated.
                            </p>
                        </div>
                        <Link href={`/applications/${applicationId}`} className="btn-secondary btn-sm shrink-0">
                            Go to configuration
                        </Link>
                    </div>
                </div>
            )}
            {children}
        </>
    );
}

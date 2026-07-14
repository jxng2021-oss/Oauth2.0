"use client"

import { useEffect, useState } from "react"
import { useParams, usePathname, useRouter } from "next/navigation"
import { AlertTriangle } from "lucide-react"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface ApplicationStatus {
    name: string;
    isActive: boolean;
}

export default function ApplicationLayout({ children }: { children: React.ReactNode }) {

    const params = useParams();
    const pathname = usePathname();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string;

    const [application, setApplication] = useState<ApplicationStatus | null>(null);

    useEffect(() => {

        if (!user) return;

        api.get<ApplicationStatus>(`/applications/${applicationId}`)
            .then((res) => setApplication(res.data))
            .catch(() => {});
    }, [applicationId, user]);

    // The main application page has its own detailed deactivation card (with reactivate/delete
    // actions) — this banner is only for the other sub-pages, which just need a pointer back.
    const isMainApplicationPage = pathname === `/applications/${applicationId}`;
    const showBanner = !!application && !application.isActive && !isMainApplicationPage;

    return (
        <>
        {showBanner && (
            <div className="px-7 pt-7">
                <div
                    className="card p-4 flex items-center justify-between gap-3"
                    style={{ background: "var(--warning-bg)", borderColor: "var(--warning)" }}
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <AlertTriangle size={15} style={{ color: "var(--warning)" }} className="shrink-0" />
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Application has been deactivated - {" "}
                            <strong style={{ color: "var(--text-primary)" }}>{application!.name}</strong> will temporarily
                            stop data collection until the application is reactivated.
                        </p>
                    </div>
                    <button
                        onClick={() => router.push(`/applications/${applicationId}`)}
                        className="btn-secondary shrink-0"
                        style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                        Go to configuration
                    </button>
                </div>
            </div>
        )}
        {children}
        </>
    );
}

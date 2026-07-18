"use client"

import { useState, useEffect } from "react"
import { Plus, AppWindow, ExternalLink } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import Link from "next/link"

interface Application {
    id: string;
    name: string;
    description: string | null;
    logoUri: string | null;
    isActive: boolean;
    deactivatedAt: string | null;
    createdAt: string;
    oauthClientCount: number;
    missingOAuthProviders: string[];
}

const RETENTION_DAYS = 30;

function daysLeft(deactivatedAt: string): number {
    const deadline = new Date(deactivatedAt).getTime() + RETENTION_DAYS * 86400000;
    return Math.max(0, Math.ceil((deadline - Date.now()) / 86400000));
}

function timeAgo(date: string) {

    const days = Math.floor((Date.now() - new Date(date).getTime()) / 86400000);

    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days}d ago`;

    return `${Math.floor(days / 30)}mo ago`;
}

export default function ApplicationsPage() {

    const { user } = useAuth();
    const api = useApi();

    const [applications, setApplications] = useState<Application[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {

        if (!user) return;

        api.get<Application[]>("/applications/mine")
            .then((res) => setApplications(res.data))
            .finally(() => setLoading(false));
    }, [user]);

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-7">
            <div>
                <h1
                className="text-lg font-semibold mb-0.5"
                style={{ color: "var(--text-primary)" }}
                >
                Applications
                </h1>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {applications.length} application{applications.length !== 1 ? "s" : ""} registered
                </p>
            </div>
            <Link href="/applications/new" className="btn-primary">
                <Plus size={14} />
                New Application
            </Link>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                <div
                    key={i}
                    className="h-20 rounded-xl animate-pulse"
                    style={{ background: "var(--color-surface-card)" }}
                />
                ))}
            </div>
            ) : applications.length === 0 ? (
            <div
                className="card p-14 text-center"
            >
                <AppWindow
                size={28}
                className="mx-auto mb-3"
                style={{ color: "var(--color-hairline)" }}
                />
                <p
                className="text-sm font-medium mb-1"
                style={{ color: "var(--text-secondary)" }}
                >
                No applications yet
                </p>
                <p
                className="text-xs mb-4"
                style={{ color: "var(--text-tertiary)" }}
                >
                Create your first application to start building
                </p>
                <Link href="/applications/new" className="btn-primary">
                <Plus size={13} />
                Create application
                </Link>
            </div>
            ) : (
            <div className="space-y-2">
                {applications.map((app, i) => (
                <Link
                    key={app.id}
                    href={`/applications/${app.id}`}
                    className="card p-4 flex items-center justify-between gap-4 transition-colors"
                    style={{ animationDelay: `${i * 0.04}s`, textDecoration: "none" }}
                    onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = "var(--border-strong)";
                    e.currentTarget.style.background = "var(--color-surface-soft)";
                    }}
                    onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = "var(--border)";
                    e.currentTarget.style.background = "var(--bg-surface)";
                    }}
                >
                    <div className="flex items-center gap-3">
                    <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-sm font-semibold shrink-0 overflow-hidden"
                        style={{
                        background: "var(--color-surface-card)",
                        color: "var(--accent)",
                        }}
                    >
                        {app.logoUri ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={app.logoUri} alt="" className="w-full h-full object-cover" />
                        ) : (
                        app.name[0]?.toUpperCase()
                        )}
                    </div>
                    <div>
                        <p
                        className="text-sm font-medium mb-0.5"
                        style={{ color: "var(--text-primary)" }}
                        >
                        {app.name}
                        </p>
                        <p
                        className="text-xs"
                        style={{ color: "var(--text-tertiary)" }}
                        >
                        {app.description ?? "No description"}
                        </p>
                    </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                    <span className="badge badge-gray">
                        {app.oauthClientCount} OAuth client{app.oauthClientCount !== 1 ? "s" : ""}
                    </span>
                    <span className={`badge ${app.isActive ? "badge-green" : "badge-amber"}`}>
                        {app.isActive ? "Active" : "Deactivated"}
                    </span>
                    {app.isActive && app.missingOAuthProviders.length > 0 && (
                        <span
                            className="badge badge-amber"
                            title={`Missing provider credentials for: ${app.missingOAuthProviders.join(", ")}`}
                        >
                            Incomplete
                        </span>
                    )}
                    {!app.isActive && app.deactivatedAt && (
                        <span className="text-xs" style={{ color: "var(--warning)" }}>
                        {daysLeft(app.deactivatedAt)}d until deletion
                        </span>
                    )}
                    <span
                        className="text-xs"
                        style={{ color: "var(--text-tertiary)" }}
                    >
                        {timeAgo(app.createdAt)}
                    </span>
                    <ExternalLink
                        size={12}
                        style={{ color: "var(--text-tertiary)" }}
                    />
                    </div>
                </Link>
                ))}
            </div>
            )}
        </div>
        </AuthGuard>
    );
}

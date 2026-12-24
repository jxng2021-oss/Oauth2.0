"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { Plus, AppWindow, Search, AlertTriangle, ArrowUpRight } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Section, EmptyState, Status } from "@/components/ui/page";
import { AppIcon } from "@/components/ui/app-icon";
import { timeAgo } from "@/lib/format";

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

type Filter = "all" | "active" | "deactivated";

export default function ApplicationsPage() {
    const { user } = useAuth();
    const api = useApi();

    const [applications, setApplications] = useState<Application[]>([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<Filter>("all");

    useEffect(() => {
        if (!user) return;
        api.get<Application[]>("/applications/mine")
            .then((res) => setApplications(res.data))
            .finally(() => setLoading(false));
    }, [user]);

    const counts = {
        all: applications.length,
        active: applications.filter((a) => a.isActive).length,
        deactivated: applications.filter((a) => !a.isActive).length,
    };

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return applications.filter(
            (a) =>
                (filter === "all" || (filter === "active" ? a.isActive : !a.isActive)) &&
                (!q || a.name.toLowerCase().includes(q) || (a.description ?? "").toLowerCase().includes(q))
        );
    }, [applications, query, filter]);

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="Applications"
                    description="Each application has its own users, sign-in methods, OAuth clients and signing keys."
                    actions={
                        <Link href="/applications/new" className="btn-primary">
                            <Plus size={15} /> New application
                        </Link>
                    }
                />

                {loading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {[1, 2, 3].map((i) => (
                            <div
                                key={i}
                                className="h-[148px] rounded-xl animate-pulse"
                                style={{ background: "var(--color-surface-soft)" }}
                            />
                        ))}
                    </div>
                ) : applications.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={AppWindow}
                            title="No applications yet"
                            description="Create your first application to get a client ID, configure sign-in and start authenticating users."
                            action={
                                <Link href="/applications/new" className="btn-primary">
                                    <Plus size={15} /> Create application
                                </Link>
                            }
                        />
                    </Section>
                ) : (
                    <>
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                            <div
                                className="flex p-0.5 rounded-lg w-fit"
                                style={{
                                    background: "var(--color-surface-soft)",
                                    border: "1px solid var(--color-hairline)",
                                }}
                            >
                                {(["all", "active", "deactivated"] as Filter[]).map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setFilter(f)}
                                        aria-pressed={filter === f}
                                        className="px-3 py-1.5 rounded-md text-xs capitalize transition-colors"
                                        style={{
                                            background: filter === f ? "var(--color-panel)" : "transparent",
                                            color: filter === f ? "var(--color-ink)" : "var(--color-muted)",
                                            boxShadow: filter === f ? "0 0 0 1px var(--color-hairline)" : undefined,
                                        }}
                                    >
                                        {f}{" "}
                                        <span
                                            className="mono ml-1"
                                            style={{ color: "var(--color-muted-soft)", fontSize: 10.5 }}
                                        >
                                            {counts[f]}
                                        </span>
                                    </button>
                                ))}
                            </div>
                            <div className="relative">
                                <Search
                                    size={14}
                                    className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                                    style={{ color: "var(--color-muted)" }}
                                />
                                <input
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                    placeholder="Filter applications"
                                    aria-label="Filter applications"
                                    className="input-base text-[13px] w-full sm:w-64"
                                    style={{ paddingLeft: 32, minHeight: 34, paddingTop: 6, paddingBottom: 6 }}
                                />
                            </div>
                        </div>

                        {visible.length === 0 ? (
                            <Section>
                                <EmptyState
                                    compact
                                    icon={Search}
                                    title="No matching applications"
                                    description="Try a different name or filter."
                                />
                            </Section>
                        ) : (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                                {visible.map((app) => {
                                    const incomplete = app.isActive && app.missingOAuthProviders.length > 0;
                                    return (
                                        <Link
                                            key={app.id}
                                            href={`/applications/${app.id}`}
                                            className="card card-interactive group p-4 flex flex-col gap-3"
                                            style={{ opacity: app.isActive ? 1 : 0.85 }}
                                        >
                                            <div className="flex items-start gap-3">
                                                <AppIcon name={app.name} logoUri={app.logoUri} size={38} />
                                                <div className="min-w-0 flex-1">
                                                    <div
                                                        className="text-sm truncate"
                                                        style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                                    >
                                                        {app.name}
                                                    </div>
                                                    <p
                                                        className="text-xs mt-0.5 line-clamp-2"
                                                        style={{ color: "var(--color-muted)", lineHeight: 1.5 }}
                                                    >
                                                        {app.description || "No description"}
                                                    </p>
                                                </div>
                                                <ArrowUpRight
                                                    size={14}
                                                    className="opacity-0 group-hover:opacity-100 transition-opacity shrink-0"
                                                    style={{ color: "var(--color-muted)" }}
                                                />
                                            </div>

                                            {incomplete && (
                                                <div
                                                    className="flex items-center gap-2 text-xs rounded-lg px-2.5 py-1.5"
                                                    style={{
                                                        background: "var(--color-warning-bg)",
                                                        color: "var(--color-warning-text)",
                                                    }}
                                                    title={`Missing provider credentials for: ${app.missingOAuthProviders.join(", ")}`}
                                                >
                                                    <AlertTriangle size={12} className="shrink-0" />
                                                    <span className="truncate">
                                                        Missing credentials: {app.missingOAuthProviders.join(", ")}
                                                    </span>
                                                </div>
                                            )}

                                            <div
                                                className="flex items-center justify-between gap-2 pt-3 mt-auto"
                                                style={{ borderTop: "1px solid var(--color-hairline-soft)" }}
                                            >
                                                {app.isActive ? (
                                                    <Status tone="lime">Active</Status>
                                                ) : (
                                                    <Status tone="amber">
                                                        Deactivated
                                                        {app.deactivatedAt
                                                            ? ` · ${daysLeft(app.deactivatedAt)}d until deletion`
                                                            : ""}
                                                    </Status>
                                                )}
                                                <span
                                                    className="text-xs mono"
                                                    style={{ color: "var(--color-muted-soft)" }}
                                                >
                                                    {app.oauthClientCount} client{app.oauthClientCount !== 1 ? "s" : ""}{" "}
                                                    · {timeAgo(app.createdAt)}
                                                </span>
                                            </div>
                                        </Link>
                                    );
                                })}
                            </div>
                        )}
                    </>
                )}
            </Page>
        </AuthGuard>
    );
}

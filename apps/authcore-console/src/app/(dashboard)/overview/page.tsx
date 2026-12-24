"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { AppWindow, Link2, Activity, ArrowRight, Plus, BookOpen, ScrollText, Rocket } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { useWorkspace } from "@/context/workspace-context";
import { Page, PageHeader, Section, StatCard, EmptyState, Status } from "@/components/ui/page";
import { AppIcon } from "@/components/ui/app-icon";
import { timeAgo } from "@/lib/format";
import { docs } from "@/lib/links";

interface Client {
    id: string;
    name: string;
    logoUri: string | null;
    oauthClientCount: number;
    isActive: boolean;
    createdAt: string;
}

interface AuditLog {
    id: string;
    action: string;
    status: string;
    createdAt: string;
}

const ACTION_LABELS: Record<string, string> = {
    CLIENT_CREATED: "Client registered",
    CLIENT_UPDATED: "Client updated",
    CLIENT_DELETED: "Client deleted",
    CLIENT_SECRET_ROTATED: "Secret rotated",
    TOKEN_ISSUED: "Token issued",
    LOGIN: "Signed in",
};

function humanize(action: string) {
    return (
        ACTION_LABELS[action] ??
        action
            .toLowerCase()
            .replace(/_/g, " ")
            .replace(/^\w/, (c) => c.toUpperCase())
    );
}

function greeting() {
    const h = new Date().getHours();
    return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function SkeletonRows({ n = 4 }: { n?: number }) {
    return (
        <div className="flex flex-col gap-2">
            {Array.from({ length: n }).map((_, i) => (
                <div
                    key={i}
                    className="h-10 rounded-lg animate-pulse"
                    style={{ background: "var(--color-surface-soft)" }}
                />
            ))}
        </div>
    );
}

export default function OverviewPage() {
    const { user } = useAuth();
    const { active } = useWorkspace();
    const api = useApi();

    const [clients, setClients] = useState<Client[]>([]);
    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!user) return;
        Promise.all([api.get<Client[]>("/applications/mine"), api.get<AuditLog[]>("/audit/mine")])
            .then(([c, a]) => {
                setClients(c.data);
                setLogs(a.data.slice(0, 8));
            })
            .finally(() => setLoading(false));
    }, [user]);

    const activeClients = clients.filter((c) => c.isActive).length;
    const oauthTotal = clients.reduce((sum, c) => sum + c.oauthClientCount, 0);
    const failures = logs.filter((l) => l.status !== "SUCCESS").length;
    const firstName = user?.givenName || user?.username;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    eyebrow={active ? `Workspace · ${active.name}` : "Workspace"}
                    title={firstName ? `${greeting()}, ${firstName}` : "Overview"}
                    description="Everything running in this workspace at a glance."
                    actions={
                        <Link href="/applications/new" className="btn-primary">
                            <Plus size={15} /> New application
                        </Link>
                    }
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
                    <StatCard
                        label="Applications"
                        icon={AppWindow}
                        accent
                        value={loading ? "—" : clients.length}
                        hint={loading ? " " : `${activeClients} active · ${clients.length - activeClients} deactivated`}
                    />
                    <StatCard
                        label="OAuth clients"
                        icon={Link2}
                        value={loading ? "—" : oauthTotal}
                        hint="Across all applications"
                    />
                    <StatCard
                        label="Recent events"
                        icon={Activity}
                        value={loading ? "—" : logs.length}
                        hint={loading ? " " : failures ? `${failures} failed` : "All succeeded"}
                    />
                </div>

                {!loading && clients.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={Rocket}
                            title="Create your first application"
                            description="An application holds its own users, sign-in methods, OAuth clients and keys. Most products need just one."
                            action={
                                <div className="flex flex-wrap gap-2 justify-center">
                                    <Link href="/applications/new" className="btn-primary">
                                        <Plus size={15} /> New application
                                    </Link>
                                    <a
                                        href={docs("/quickstart")}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="btn-secondary"
                                    >
                                        <BookOpen size={14} /> Read the quickstart
                                    </a>
                                </div>
                            }
                        />
                    </Section>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4">
                        <Section
                            title="Applications"
                            actions={
                                <Link
                                    href="/applications"
                                    className="inline-flex items-center gap-1 text-xs hover:text-[var(--color-ink)]"
                                    style={{ color: "var(--color-muted)" }}
                                >
                                    View all <ArrowRight size={12} />
                                </Link>
                            }
                            bodyClassName="p-2"
                        >
                            {loading ? (
                                <div className="p-3">
                                    <SkeletonRows />
                                </div>
                            ) : (
                                <div className="flex flex-col">
                                    {clients.slice(0, 6).map((client) => (
                                        <Link
                                            key={client.id}
                                            href={`/applications/${client.id}`}
                                            className="group flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-[var(--color-surface-soft)]"
                                        >
                                            <AppIcon name={client.name} logoUri={client.logoUri} size={30} />
                                            <div className="min-w-0 flex-1">
                                                <div
                                                    className="text-[13px] truncate"
                                                    style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                                >
                                                    {client.name}
                                                </div>
                                                <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                                                    {client.oauthClientCount} OAuth client
                                                    {client.oauthClientCount === 1 ? "" : "s"} · created{" "}
                                                    {timeAgo(client.createdAt)}
                                                </div>
                                            </div>
                                            <Status tone={client.isActive ? "lime" : "amber"}>
                                                {client.isActive ? "Active" : "Deactivated"}
                                            </Status>
                                            <ArrowRight
                                                size={14}
                                                className="opacity-0 group-hover:opacity-100 transition-opacity"
                                                style={{ color: "var(--color-muted)" }}
                                            />
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </Section>

                        <Section
                            title="Recent activity"
                            description="Latest events across the workspace"
                            bodyClassName="p-2"
                        >
                            {loading ? (
                                <div className="p-3">
                                    <SkeletonRows />
                                </div>
                            ) : logs.length === 0 ? (
                                <EmptyState
                                    compact
                                    icon={ScrollText}
                                    title="No activity yet"
                                    description="Sign-ins, token issues and config changes show up here."
                                />
                            ) : (
                                <ol className="relative px-3 py-1">
                                    {logs.map((log, i) => (
                                        <li key={log.id} className="relative flex items-start gap-3 py-2">
                                            {i < logs.length - 1 && (
                                                <span
                                                    aria-hidden
                                                    className="absolute"
                                                    style={{
                                                        left: 3.5,
                                                        top: 18,
                                                        bottom: -8,
                                                        width: 1,
                                                        background: "var(--color-hairline)",
                                                    }}
                                                />
                                            )}
                                            <span
                                                className="status-dot mt-1.5 shrink-0"
                                                style={{
                                                    background:
                                                        log.status === "SUCCESS"
                                                            ? "var(--color-success)"
                                                            : "var(--color-error)",
                                                }}
                                            />
                                            <span className="flex-1 text-[13px]" style={{ color: "var(--color-body)" }}>
                                                {humanize(log.action)}
                                            </span>
                                            <span
                                                className="text-xs mono shrink-0"
                                                style={{ color: "var(--color-muted-soft)" }}
                                            >
                                                {timeAgo(log.createdAt)}
                                            </span>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </Section>
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6">
                    {[
                        {
                            title: "Quickstart",
                            body: "Add sign-in to an Express app in five minutes.",
                            href: docs("/quickstart"),
                        },
                        {
                            title: "How sign-in works",
                            body: "The authorization code flow, step by step.",
                            href: docs("/concepts/sign-in-flow"),
                        },
                        {
                            title: "Roles & permissions",
                            body: "Gate routes with roles your users carry in their token.",
                            href: docs("/guides/roles-permissions"),
                        },
                    ].map((card) => (
                        <a
                            key={card.title}
                            href={card.href}
                            target="_blank"
                            rel="noreferrer"
                            className="card card-interactive p-4 group"
                        >
                            <div className="flex items-center justify-between">
                                <span className="text-[13px]" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                                    {card.title}
                                </span>
                                <span
                                    aria-hidden
                                    className="text-xs transition-transform group-hover:translate-x-0.5"
                                    style={{ color: "var(--accent)" }}
                                >
                                    ↗
                                </span>
                            </div>
                            <p className="text-xs mt-1.5" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                                {card.body}
                            </p>
                        </a>
                    ))}
                </div>
            </Page>
        </AuthGuard>
    );
}

"use client"

import { useState, useEffect } from "react"
import { AppWindow, Key, ScrollText, ArrowRight } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import Link from "next/link"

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

function timeAgo(date: string) {

    const diff = Date.now() - new Date(date).getTime();
    const mins = Math.floor(diff / 60000);

    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;

    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;

    return `${Math.floor(hours / 24)}d ago`;
}

export default function OverviewPage() {

    const { user } = useAuth();
    const api = useApi();

    const [clients, setClients] = useState<Client[]>([]);
    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {

        if (!user) return;

        Promise.all([
            api.get<Client[]>("/applications/mine"),
            api.get<AuditLog[]>("/audit/mine"),
        ])
        .then(([c, a]) => {
            setClients(c.data);
            setLogs(a.data.slice(0, 8));
        })
        .finally(() => setLoading(false));
    }, [user]);

    const activeClients = clients.filter((c) => c.isActive).length;

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-7">
            <h1
                className="text-lg font-semibold mb-0.5"
                style={{ color: "var(--text-primary)" }}
            >
                Overview
            </h1>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                AuthCore Console · {user?.email}
            </p>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
            {[
                {
                icon: <AppWindow size={14} style={{ color: "var(--accent)" }} />,
                label: "Applications",
                value: loading ? "—" : String(clients.length),
                sub: `${activeClients} active`,
                },
                {
                icon: <Key size={14} style={{ color: "var(--accent)" }} />,
                label: "OAuth clients",
                value: loading ? "—" : String(clients.reduce((sum, c) => sum + c.oauthClientCount, 0)),
                sub: "across all applications",
                },
                {
                icon: <ScrollText size={14} style={{ color: "var(--accent)" }} />,
                label: "Recent events",
                value: loading ? "—" : String(logs.length),
                sub: "last 50 entries",
                },
            ].map((s, i) => (
                <div
                key={i}
                className="card p-4 fade-up"
                style={{ animationDelay: `${i * 0.05}s` }}
                >
                <div className="flex items-center gap-2 mb-3">
                    {s.icon}
                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {s.label}
                    </span>
                </div>
                <p
                    className="text-2xl font-semibold mb-0.5"
                    style={{ color: "var(--text-primary)" }}
                >
                    {s.value}
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                    {s.sub}
                </p>
                </div>
            ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Recent clients */}
            <div className="card p-5 fade-up-1">
                <div className="flex items-center justify-between mb-4">
                <h2
                    className="text-xs font-medium"
                    style={{ color: "var(--text-secondary)" }}
                >
                    Recent applications
                </h2>
                <Link
                    href="/applications"
                    className="flex items-center gap-1 text-xs transition-colors"
                    style={{ color: "var(--accent)" }}
                >
                    View all <ArrowRight size={11} />
                </Link>
                </div>
                {loading ? (
                <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                    <div
                        key={i}
                        className="h-8 rounded-lg animate-pulse"
                        style={{ background: "var(--color-surface-card)" }}
                    />
                    ))}
                </div>
                ) : clients.length === 0 ? (
                <div className="text-center py-6">
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                    No applications yet
                    </p>
                    <Link
                    href="/applications/new"
                    className="text-xs mt-2 inline-block"
                    style={{ color: "var(--accent)" }}
                    >
                    Create your first application →
                    </Link>
                </div>
                ) : (
                <div className="space-y-1">
                    {clients.slice(0, 5).map((client) => (
                    <Link
                        key={client.id}
                        href={`/applications/${client.id}`}
                        className="flex items-center justify-between px-2 py-2 rounded-lg transition-colors"
                        style={{ color: "inherit" }}
                        onMouseEnter={(e) => {
                        e.currentTarget.style.background =
                            "var(--color-surface-soft)";
                        }}
                        onMouseLeave={(e) => {
                        e.currentTarget.style.background = "transparent";
                        }}
                    >
                        <div className="flex items-center gap-2.5">
                        <div
                            className="w-6 h-6 rounded flex items-center justify-center text-xs font-semibold overflow-hidden"
                            style={{
                            background: "var(--color-surface-card)",
                            color: "var(--accent)",
                            }}
                        >
                            {client.logoUri ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={client.logoUri} alt="" className="w-full h-full object-cover" />
                            ) : (
                            client.name[0]?.toUpperCase()
                            )}
                        </div>
                        <span
                            className="text-xs"
                            style={{ color: "var(--text-primary)" }}
                        >
                            {client.name}
                        </span>
                        </div>
                        <span
                        className={`badge ${
                            client.isActive ? "badge-green" : "badge-red"
                        }`}
                        >
                        {client.isActive ? "Active" : "Inactive"}
                        </span>
                    </Link>
                    ))}
                </div>
                )}
            </div>

            {/* Recent activity */}
            <div className="card p-5 fade-up-2">
                <div className="flex items-center justify-between mb-4">
                <h2
                    className="text-xs font-medium"
                    style={{ color: "var(--text-secondary)" }}
                >
                    Recent activity
                </h2>
                </div>
                {loading ? (
                <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                    <div
                        key={i}
                        className="h-8 rounded-lg animate-pulse"
                        style={{ background: "var(--color-surface-card)" }}
                    />
                    ))}
                </div>
                ) : logs.length === 0 ? (
                <p className="text-xs text-center py-6" style={{ color: "var(--text-tertiary)" }}>
                    No activity yet
                </p>
                ) : (
                <div className="space-y-1">
                    {logs.map((log) => (
                    <div
                        key={log.id}
                        className="flex items-center justify-between px-2 py-2 rounded-lg"
                    >
                        <div className="flex items-center gap-2">
                        <div
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{
                            background:
                                log.status === "SUCCESS"
                                ? "var(--success)"
                                : "var(--danger)",
                            }}
                        />
                        <span
                            className="text-xs"
                            style={{ color: "var(--text-secondary)" }}
                        >
                            {ACTION_LABELS[log.action] ?? log.action}
                        </span>
                        </div>
                        <span
                        className="text-xs"
                        style={{ color: "var(--text-tertiary)" }}
                        >
                        {timeAgo(log.createdAt)}
                        </span>
                    </div>
                    ))}
                </div>
                )}
            </div>
            </div>
        </div>
        </AuthGuard>
    );
}
"use client"

import { useState, useEffect } from "react"
import { Search, Filter, Loader2 } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface AuditLog {
    id: string;
    action: string;
    status: string;
    ip: string | null;
    userAgent: string | null;
    createdAt: string;
    details: Record<string, unknown> | null;
    user: { email: string; username: string } | null;
    client: { name: string; id: string } | null;
}

const ACTION_LABELS: Record<string, string> = {
    LOGIN: "Sign in",
    FAILED_LOGIN: "Failed sign-in",
    TOKEN_ISSUED: "Token issued",
    TOKEN_REFRESHED: "Token refreshed",
    TOKEN_REVOKED: "Token revoked",
    AUTH_CODE_GENERATED: "Auth code generated",
    CONSENT_GRANTED: "Consent granted",
    CONSENT_REVOKED: "Consent revoked",
    MFA_SETUP: "MFA setup",
    MFA_ENABLED: "MFA enabled",
    MFA_DISABLED: "MFA disabled",
    MFA_VERIFIED: "MFA verified",
    MFA_FAILED: "MFA failed",
    CLIENT_REGISTERED: "Client registered",
    CLIENT_UPDATED: "Client updated",
    CLIENT_SECRET_ROTATED: "Secret rotated",
    PASSWORD_CHANGED: "Password changed",
    PASSWORD_RESET_REQUESTED: "Password reset requested",
    PASSWORD_RESET_COMPLETED: "Password reset completed",
    KEY_ROTATED: "Key rotated",
    RATE_LIMIT_EXCEEDED: "Rate limit exceeded",
    ACCOUNT_LOCKED: "Account locked",
    ACCOUNT_UNLOCKED: "Account unlocked",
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

export default function AuditLogsPage() {

    const { user } = useAuth();
    const api = useApi();

    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"all" | "success" | "failure">("all");
    
    useEffect(() => {
        if (!user) return;

        const endpoint = user.role === "ADMIN" ? "/audit" : "/audit/mine";

        api.get<AuditLog[]>(endpoint, { params: { limit: 100 }})
            .then((res) => setLogs(res.data))
            .finally(() => setLoading(false))
    }, [user]);

    const filtered = logs.filter((log) => {

        const matchSearch = search === "" ||
            log.action.toLowerCase().includes(search.toLowerCase()) ||
            log.user?.email.toLowerCase().includes(search.toLowerCase()) ||
            log.client?.name.toLowerCase().includes(search.toLowerCase()) ||
            (ACTION_LABELS[log.action] ?? "")
                .toLowerCase()
                .includes(search.toLowerCase());

        const matchStatus = statusFilter === "all" || log.status === statusFilter;

        return matchSearch && matchStatus;
    });

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
            <div>
                <h1
                className="text-lg font-semibold mb-0.5"
                style={{ color: "var(--text-primary)" }}
                >
                Audit Logs
                </h1>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {filtered.length} event{filtered.length !== 1 ? "s" : ""}
                {user?.role !== "ADMIN" && " from your account"}
                </p>
            </div>
            </div>

            {/* Filters */}
            <div className="flex gap-2 mb-4">
            <div className="relative flex-1 max-w-xs">
                <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--text-tertiary)" }}
                />
                <input
                type="text"
                className="input-base pl-8"
                placeholder="Search events..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                />
            </div>
            <div className="flex gap-1">
                {(["all", "success", "failure"] as const).map((s) => (
                <button
                    key={s}
                    onClick={() => setStatusFilter(s)}
                    className="text-xs px-3 py-2 rounded-lg transition-colors capitalize"
                    style={{
                    background:
                        statusFilter === s
                        ? s === "failure"
                            ? "rgba(248,113,113,0.1)"
                            : s === "success"
                            ? "rgba(52,211,153,0.1)"
                            : "rgba(255,255,255,0.06)"
                        : "transparent",
                    border: `1px solid ${
                        statusFilter === s
                        ? s === "failure"
                            ? "rgba(248,113,113,0.2)"
                            : s === "success"
                            ? "rgba(52,211,153,0.2)"
                            : "var(--border-strong)"
                        : "var(--border)"
                    }`,
                    color:
                        statusFilter === s
                        ? s === "failure"
                            ? "var(--danger)"
                            : s === "success"
                            ? "var(--success)"
                            : "var(--text-primary)"
                        : "var(--text-secondary)",
                    }}
                >
                    {s}
                </button>
                ))}
            </div>
            </div>

            {/* Table */}
            <div className="card overflow-hidden">
            {loading ? (
                <div className="flex items-center justify-center py-12">
                <Loader2 size={16} className="animate-spin" style={{ color: "var(--text-tertiary)" }} />
                </div>
            ) : filtered.length === 0 ? (
                <div className="text-center py-12">
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                    No events found
                </p>
                </div>
            ) : (
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                    <tr style={{ borderBottom: "1px solid var(--border)" }}>
                    {["Event", "Status", "User", "Client", "Time"].map((h) => (
                        <th
                        key={h}
                        className="text-left px-4 py-2.5 text-xs font-medium"
                        style={{ color: "var(--text-tertiary)" }}
                        >
                        {h}
                        </th>
                    ))}
                    </tr>
                </thead>
                <tbody>
                    {filtered.map((log, i) => (
                    <tr
                        key={log.id}
                        style={{
                        borderBottom:
                            i < filtered.length - 1
                            ? "1px solid var(--border)"
                            : "none",
                        }}
                        onMouseEnter={(e) => {
                        e.currentTarget.style.background =
                            "rgba(255,255,255,0.02)";
                        }}
                        onMouseLeave={(e) => {
                        e.currentTarget.style.background = "transparent";
                        }}
                    >
                        <td className="px-4 py-2.5">
                        <span
                            className="text-xs"
                            style={{ color: "var(--text-primary)" }}
                        >
                            {ACTION_LABELS[log.action] ?? log.action}
                        </span>
                        </td>
                        <td className="px-4 py-2.5">
                        <span
                            className={`badge ${
                            log.status === "success" ? "badge-green" : "badge-red"
                            }`}
                        >
                            {log.status}
                        </span>
                        </td>
                        <td className="px-4 py-2.5">
                        <span
                            className="text-xs"
                            style={{ color: "var(--text-secondary)" }}
                        >
                            {log.user?.email ?? "—"}
                        </span>
                        </td>
                        <td className="px-4 py-2.5">
                        <span
                            className="text-xs"
                            style={{ color: "var(--text-secondary)" }}
                        >
                            {log.client?.name ?? "—"}
                        </span>
                        </td>
                        <td className="px-4 py-2.5">
                        <span
                            className="text-xs"
                            style={{ color: "var(--text-tertiary)" }}
                        >
                            {timeAgo(log.createdAt)}
                        </span>
                        </td>
                    </tr>
                    ))}
                </tbody>
                </table>
            )}
            </div>
        </div>
        </AuthGuard>
    );
}
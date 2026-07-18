"use client"

import { useState, useEffect, useMemo } from "react"
import { useParams } from "next/navigation"
import { Search, Loader2, X, ChevronLeft, ChevronRight, Eye, ScrollText } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { platformLabel } from "@/lib/oauth-client-options"

interface AuditLog {
    id: string;
    category: string;
    severity: string;
    action: string;
    status: "SUCCESS" | "FAILURE" | "PENDING";
    ip: string | null;
    userAgent: string | null;
    createdAt: string;
    metadata: Record<string, unknown> | null;
    actor: { email: string; username: string | null } | null;
    targetUser: { email: string; username: string | null } | null;
    oauthClient: { id: string; name: string; platform: string } | null;
    resourceType: string | null;
    resourceId: string | null;
    resourceName: string | null;
    correlationId: string | null;
}

const ACTION_LABELS: Record<string, string> = {
    LOGIN: "Sign in",
    FAILED_LOGIN: "Failed sign-in",
    TOKEN_ISSUED: "Token issued",
    TOKEN_REFRESHED: "Token refreshed",
    TOKEN_REVOKED: "Token revoked",
    TOKEN_REUSE_DETECTED: "Refresh token reuse detected",
    SESSION_REVOKED: "Session revoked",
    AUTH_CODE_GENERATED: "Auth code generated",
    CONSENT_GRANTED: "Consent granted",
    CONSENT_REVOKED: "Consent revoked",
    CONSENT_SUSPENDED: "Consent suspended",
    CONSENT_UNSUSPENDED: "Consent unsuspended",
    CONSENT_DELETED: "Consent deleted",
    MFA_SETUP: "MFA setup",
    MFA_ENABLED: "MFA enabled",
    MFA_DISABLED: "MFA disabled",
    MFA_VERIFIED: "MFA verified",
    MFA_FAILED: "MFA failed",
    PASSKEY_REGISTERED: "Passkey registered",
    PASSKEY_REMOVED: "Passkey removed",
    MFA_ENROLLMENT_REQUIRED: "MFA enrollment required",
    PASSKEY_ENROLLMENT_REQUIRED: "Passkey enrollment required",
    PASSKEY_VERIFIED: "Passkey verified",
    PASSKEY_FAILED: "Passkey verification failed",
    SECURITY_ENROLLMENT_SKIPPED: "Optional enrollment skipped",
    APPLICATION_SECURITY_POLICY_UPDATED: "Security policy updated",
    CLIENT_CREATED: "Application registered",
    CLIENT_UPDATED: "Application updated",
    CLIENT_DELETED: "Application deactivated",
    CLIENT_SECRET_ROTATED: "Secret rotated",
    WEBHOOK_CREATED: "Webhook created",
    WEBHOOK_UPDATED: "Webhook updated",
    WEBHOOK_DELETED: "Webhook deleted",
    API_KEY_CREATED: "API key created",
    API_KEY_REVOKED: "API key revoked",
    SIGNING_KEY_ROTATED: "Signing key rotated",
    RATE_LIMIT_EXCEEDED: "Rate limit exceeded",
    ROLE_CREATED: "Role created",
    ROLE_UPDATED: "Role updated",
    ROLE_ARCHIVED: "Role archived",
    ROLE_UNARCHIVED: "Role unarchived",
    ROLE_DELETED: "Role deleted",
    PERMISSION_CREATED: "Permission created",
    PERMISSION_UPDATED: "Permission updated",
    PERMISSION_DELETED: "Permission deleted",
    ROLE_PERMISSION_ASSIGNED: "Permission attached to role",
    ROLE_PERMISSION_REMOVED: "Permission removed from role",
    GROUP_CREATED: "Group created",
    GROUP_UPDATED: "Group updated",
    GROUP_ARCHIVED: "Group archived",
    GROUP_UNARCHIVED: "Group unarchived",
    GROUP_DELETED: "Group deleted",
    GROUP_MEMBER_ADDED: "Member added to group",
    GROUP_MEMBER_REMOVED: "Member removed from group",
    GROUP_ROLE_ASSIGNED: "Role assigned to group",
    GROUP_ROLE_REMOVED: "Role removed from group",
    USER_ROLE_ASSIGNED: "Role assigned to user",
    USER_ROLE_REMOVED: "Role removed from user",
};

function actionLabel(action: string): string {
    return ACTION_LABELS[action] ?? action.replaceAll("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
}

function formatDateTime(date: string): string {
    return new Date(date).toLocaleString(undefined, {
        month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
    });
}

function timeAgo(date: string): string {
    const diff = Date.now() - new Date(date).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}

function statusBadge(status: AuditLog["status"]) {
    if (status === "SUCCESS") return <span className="badge badge-green">Success</span>;
    if (status === "FAILURE") return <span className="badge badge-red">Failure</span>;
    return <span className="badge badge-gray">Pending</span>;
}

const ITEMS_PER_PAGE = 10;

export default function ApplicationAuditLogsPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"all" | "SUCCESS" | "FAILURE">("all");
    const [actionFilter, setActionFilter] = useState<string>("all");
    const [currentPage, setCurrentPage] = useState(1);
    const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);

    useEffect(() => {
        if (!user) return;

        api.get<AuditLog[]>("/audit/mine", { params: { applicationId, limit: 200 } })
            .then((res) => setLogs(res.data))
            .finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    const availableActions = useMemo(() => {
        const actions = new Set(logs.map((l) => l.action));
        return Array.from(actions).sort();
    }, [logs]);

    const filteredLogs = useMemo(() => {
        return logs.filter((log) => {
            const matchSearch = search === "" ||
                actionLabel(log.action).toLowerCase().includes(search.toLowerCase()) ||
                (log.actor?.email ?? "").toLowerCase().includes(search.toLowerCase()) ||
                (log.resourceName ?? "").toLowerCase().includes(search.toLowerCase()) ||
                (log.ip ?? "").toLowerCase().includes(search.toLowerCase());
            const matchStatus = statusFilter === "all" || log.status === statusFilter;
            const matchAction = actionFilter === "all" || log.action === actionFilter;
            return matchSearch && matchStatus && matchAction;
        });
    }, [logs, search, statusFilter, actionFilter]);

    useEffect(() => {
        setCurrentPage(1);
    }, [search, statusFilter, actionFilter]);

    const totalPages = Math.max(1, Math.ceil(filteredLogs.length / ITEMS_PER_PAGE));
    const paginatedLogs = filteredLogs.slice(
        (currentPage - 1) * ITEMS_PER_PAGE,
        currentPage * ITEMS_PER_PAGE
    );

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="mb-6">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Audit Logs
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                Security events and activity across every OAuth client under this application.
                </p>
            </div>

            {/* Search */}
            <div className="relative mb-3">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-tertiary)" }} />
                <input
                    type="text"
                    className="input-base pl-8!"
                    placeholder="Search by event, actor, resource, or IP…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                />
            </div>

            {/* Filters */}
            <div className="flex items-center gap-4 mb-4 flex-wrap">
                <div className="flex items-center gap-1.5">
                    <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>Status</span>
                    {(["all", "SUCCESS", "FAILURE"] as const).map((s) => (
                        <button
                            key={s}
                            onClick={() => setStatusFilter(s)}
                            className="text-xs px-2.5 py-1 rounded-lg transition-colors capitalize"
                            style={{
                                background: statusFilter === s ? "var(--color-surface-card)" : "transparent",
                                border: `1px solid ${statusFilter === s ? "var(--color-ink)" : "var(--border)"}`,
                                color: statusFilter === s ? "var(--text-primary)" : "var(--text-secondary)",
                            }}
                        >
                            {s === "all" ? "All" : s.toLowerCase()}
                        </button>
                    ))}
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>Event</span>
                    <select
                        value={actionFilter}
                        onChange={(e) => setActionFilter(e.target.value)}
                        className="text-xs px-2.5 py-1 rounded-lg"
                        style={{ border: "1px solid var(--border)", background: "var(--color-canvas)", color: "var(--text-secondary)" }}
                    >
                        <option value="all">All events</option>
                        {availableActions.map((a) => (
                            <option key={a} value={a}>{actionLabel(a)}</option>
                        ))}
                    </select>
                </div>
            </div>

            {/* Table */}
            <div className="card overflow-hidden">
                {loading ? (
                    <div className="flex items-center justify-center py-16">
                        <Loader2 size={20} className="animate-spin" style={{ color: "var(--text-tertiary)" }} />
                    </div>
                ) : filteredLogs.length === 0 ? (
                    <div className="p-14 text-center">
                        <ScrollText size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            No events found
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            {logs.length === 0 ? "No activity yet for this application." : "Try adjusting your search or filters."}
                        </p>
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table style={{ width: "100%", borderCollapse: "collapse" }}>
                            <thead>
                                <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                    {["Event", "Status", "Actor", "Client", "Platform", "IP", "Time", ""].map((h) => (
                                        <th key={h} className="text-left px-4 py-2.5 text-xs font-medium" style={{ color: "var(--text-tertiary)" }}>
                                            {h}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedLogs.map((log) => (
                                    <tr key={log.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                        <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-primary)" }}>
                                            {actionLabel(log.action)}
                                        </td>
                                        <td className="px-4 py-2.5">
                                            {statusBadge(log.status)}
                                        </td>
                                        <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                                            {log.actor?.email || "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                                            {log.oauthClient?.name || "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                                            {log.oauthClient?.platform ? platformLabel(log.oauthClient.platform) : "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-xs mono" style={{ color: "var(--text-tertiary)" }}>
                                            {log.ip || "—"}
                                        </td>
                                        <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-tertiary)" }} title={new Date(log.createdAt).toLocaleString()}>
                                            {timeAgo(log.createdAt)}
                                        </td>
                                        <td className="px-4 py-2.5 text-right">
                                            <button
                                                onClick={() => setSelectedLog(log)}
                                                className="flex items-center gap-1 text-xs px-2 py-1 rounded-lg transition-colors ml-auto"
                                                style={{ color: "var(--text-secondary)" }}
                                            >
                                                <Eye size={12} />
                                                View
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {!loading && filteredLogs.length > 0 && (
                    <div className="flex items-center justify-between px-4 py-3" style={{ borderTop: "1px solid var(--border)" }}>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            Showing {((currentPage - 1) * ITEMS_PER_PAGE) + 1}–{Math.min(currentPage * ITEMS_PER_PAGE, filteredLogs.length)} of {filteredLogs.length}
                        </p>
                        <div className="flex items-center gap-1">
                            <button
                                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                disabled={currentPage === 1}
                                className="btn-icon-circular disabled:opacity-30"
                                aria-label="Previous page"
                            >
                                <ChevronLeft size={14} />
                            </button>
                            <span className="text-xs px-2" style={{ color: "var(--text-secondary)" }}>
                                Page {currentPage} of {totalPages}
                            </span>
                            <button
                                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                disabled={currentPage === totalPages}
                                className="btn-icon-circular disabled:opacity-30"
                                aria-label="Next page"
                            >
                                <ChevronRight size={14} />
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>

        {/* Detail modal */}
        {selectedLog && (
            <div
                onClick={() => setSelectedLog(null)}
                className="fixed inset-0 z-50 flex items-center justify-center p-4"
                style={{ background: "rgba(0,0,0,0.6)" }}
            >
                <div
                    onClick={(e) => e.stopPropagation()}
                    className="card w-full max-w-lg max-h-[85vh] overflow-y-auto"
                    style={{ padding: 20 }}
                >
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                            {actionLabel(selectedLog.action)}
                        </h2>
                        <button onClick={() => setSelectedLog(null)} style={{ color: "var(--text-tertiary)" }}>
                            <X size={16} />
                        </button>
                    </div>

                    <div className="space-y-3">
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Status</span>
                            {statusBadge(selectedLog.status)}
                        </div>
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Category</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.category}</span>
                        </div>
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Severity</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.severity}</span>
                        </div>
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Actor</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.actor?.email ?? "—"}</span>
                        </div>
                        {selectedLog.oauthClient && (
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>OAuth Client</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.oauthClient.name}</span>
                            </div>
                        )}
                        {selectedLog.targetUser && (
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Target user</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.targetUser.email}</span>
                            </div>
                        )}
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Resource</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>
                                {selectedLog.resourceType ? `${selectedLog.resourceType} — ` : ""}{selectedLog.resourceName ?? selectedLog.resourceId ?? "—"}
                            </span>
                        </div>
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>IP address</span>
                            <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.ip ?? "—"}</code>
                        </div>
                        <div className="py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs block mb-1" style={{ color: "var(--text-secondary)" }}>User agent</span>
                            <span className="text-xs break-all" style={{ color: "var(--text-primary)" }}>{selectedLog.userAgent ?? "—"}</span>
                        </div>
                        {selectedLog.correlationId && (
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Correlation ID</span>
                                <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>{selectedLog.correlationId}</code>
                            </div>
                        )}
                        <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Timestamp</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>{formatDateTime(selectedLog.createdAt)}</span>
                        </div>
                        {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 && (
                            <div className="py-2">
                                <span className="text-xs block mb-1.5" style={{ color: "var(--text-secondary)" }}>Metadata</span>
                                <pre
                                    className="text-xs p-3 rounded-lg overflow-x-auto"
                                    style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
                                >
                                    {JSON.stringify(selectedLog.metadata, null, 2)}
                                </pre>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        )}
        </AuthGuard>
    );
}

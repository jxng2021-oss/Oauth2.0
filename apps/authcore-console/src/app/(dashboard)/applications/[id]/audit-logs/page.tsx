"use client";

import { useState, useEffect, useMemo } from "react";
import { useParams } from "next/navigation";
import { ChevronLeft, ChevronRight, ScrollText, Search } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { platformLabel } from "@/lib/oauth-client-options";
import {
    Page,
    PageHeader,
    Section,
    EmptyState,
    TableCard,
    Status,
    SkeletonList,
    SearchInput,
    Segmented,
} from "@/components/ui/page";
import { Drawer, DrawerRow } from "@/components/ui/drawer";
import { formatDateTime, timeAgo } from "@/lib/format";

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
    return (
        ACTION_LABELS[action] ??
        action
            .replaceAll("_", " ")
            .toLowerCase()
            .replace(/^./, (c) => c.toUpperCase())
    );
}

function statusBadge(status: AuditLog["status"]) {
    if (status === "SUCCESS") return <Status tone="green">Success</Status>;
    if (status === "FAILURE") return <Status tone="red">Failure</Status>;
    return <Status tone="gray">Pending</Status>;
}

const ITEMS_PER_PAGE = 15;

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
            const matchSearch =
                search === "" ||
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
    const paginatedLogs = filteredLogs.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

    const failures = logs.filter((l) => l.status === "FAILURE").length;

    return (
        <AuthGuard>
            <Page width="wide">
                <PageHeader
                    title="Audit logs"
                    description="Security events and configuration changes across every OAuth client in this application. Showing the latest 200."
                />

                {loading ? (
                    <SkeletonList rows={6} height={40} />
                ) : logs.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={ScrollText}
                            title="No activity yet"
                            description="Sign-ins, token issues, consent and configuration changes will be recorded here."
                        />
                    </Section>
                ) : (
                    <TableCard
                        toolbar={
                            <>
                                <SearchInput
                                    value={search}
                                    onChange={setSearch}
                                    placeholder="Search event, actor, resource or IP"
                                    className="w-full md:w-80"
                                />
                                <Segmented
                                    value={statusFilter}
                                    onChange={setStatusFilter}
                                    options={[
                                        { value: "all", label: "All" },
                                        { value: "SUCCESS", label: "Success" },
                                        {
                                            value: "FAILURE",
                                            label: (
                                                <>
                                                    Failure
                                                    {failures ? (
                                                        <span
                                                            className="mono ml-1"
                                                            style={{ color: "var(--color-error-text)" }}
                                                        >
                                                            {failures}
                                                        </span>
                                                    ) : null}
                                                </>
                                            ),
                                        },
                                    ]}
                                />
                                <select
                                    value={actionFilter}
                                    onChange={(e) => setActionFilter(e.target.value)}
                                    className="select-base"
                                    aria-label="Filter by event"
                                >
                                    <option value="all">All events</option>
                                    {availableActions.map((a) => (
                                        <option key={a} value={a}>
                                            {actionLabel(a)}
                                        </option>
                                    ))}
                                </select>
                            </>
                        }
                        footer={
                            filteredLogs.length > 0 && (
                                <div className="flex items-center justify-between gap-3">
                                    <span>
                                        {(currentPage - 1) * ITEMS_PER_PAGE + 1}–
                                        {Math.min(currentPage * ITEMS_PER_PAGE, filteredLogs.length)} of{" "}
                                        {filteredLogs.length}
                                    </span>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                            disabled={currentPage === 1}
                                            className="btn-ghost btn-sm disabled:opacity-30"
                                            aria-label="Previous page"
                                        >
                                            <ChevronLeft size={14} />
                                        </button>
                                        <span className="mono px-1">
                                            {currentPage} / {totalPages}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                            disabled={currentPage === totalPages}
                                            className="btn-ghost btn-sm disabled:opacity-30"
                                            aria-label="Next page"
                                        >
                                            <ChevronRight size={14} />
                                        </button>
                                    </div>
                                </div>
                            )
                        }
                    >
                        {filteredLogs.length === 0 ? (
                            <EmptyState
                                compact
                                icon={Search}
                                title="No events match"
                                description="Try adjusting your search or filters."
                            />
                        ) : (
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Event</th>
                                        <th>Status</th>
                                        <th>Actor</th>
                                        <th className="hidden md:table-cell">Client</th>
                                        <th className="hidden xl:table-cell">IP</th>
                                        <th className="text-right">Time</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {paginatedLogs.map((log) => (
                                        <tr
                                            key={log.id}
                                            onClick={() => setSelectedLog(log)}
                                            className="cursor-pointer"
                                            title="View details"
                                        >
                                            <td style={{ color: "var(--color-ink)" }}>{actionLabel(log.action)}</td>
                                            <td>{statusBadge(log.status)}</td>
                                            <td className="text-xs truncate max-w-[220px]">
                                                {log.actor?.email || "—"}
                                            </td>
                                            <td className="hidden md:table-cell text-xs">
                                                {log.oauthClient ? (
                                                    <>
                                                        <div>{log.oauthClient.name}</div>
                                                        <div style={{ color: "var(--color-muted)" }}>
                                                            {platformLabel(log.oauthClient.platform)}
                                                        </div>
                                                    </>
                                                ) : (
                                                    "—"
                                                )}
                                            </td>
                                            <td
                                                className="hidden xl:table-cell mono text-xs"
                                                style={{ color: "var(--color-muted)" }}
                                            >
                                                {log.ip || "—"}
                                            </td>
                                            <td
                                                className="text-right text-xs mono whitespace-nowrap"
                                                style={{ color: "var(--color-muted)" }}
                                                title={formatDateTime(log.createdAt)}
                                            >
                                                {timeAgo(log.createdAt)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </TableCard>
                )}
            </Page>

            {selectedLog && (
                <Drawer
                    title={actionLabel(selectedLog.action)}
                    subtitle={
                        <span className="inline-flex items-center gap-3">
                            {statusBadge(selectedLog.status)}{" "}
                            <span className="mono">{formatDateTime(selectedLog.createdAt)}</span>
                        </span>
                    }
                    onClose={() => setSelectedLog(null)}
                >
                    <DrawerRow label="Category">{selectedLog.category}</DrawerRow>
                    <DrawerRow label="Severity">{selectedLog.severity}</DrawerRow>
                    <DrawerRow label="Actor">{selectedLog.actor?.email ?? "—"}</DrawerRow>
                    {selectedLog.oauthClient && (
                        <DrawerRow label="OAuth client">
                            {selectedLog.oauthClient.name} · {platformLabel(selectedLog.oauthClient.platform)}
                        </DrawerRow>
                    )}
                    {selectedLog.targetUser && (
                        <DrawerRow label="Target user">{selectedLog.targetUser.email}</DrawerRow>
                    )}
                    <DrawerRow label="Resource">
                        {selectedLog.resourceType ? `${selectedLog.resourceType} · ` : ""}
                        {selectedLog.resourceName ?? selectedLog.resourceId ?? "—"}
                    </DrawerRow>
                    <DrawerRow label="IP address">
                        <code className="mono text-xs">{selectedLog.ip ?? "—"}</code>
                    </DrawerRow>
                    {selectedLog.correlationId && (
                        <DrawerRow label="Correlation ID">
                            <code className="mono text-xs">{selectedLog.correlationId}</code>
                        </DrawerRow>
                    )}
                    <div className="py-3" style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                        <div className="text-xs mb-1" style={{ color: "var(--color-muted)" }}>
                            User agent
                        </div>
                        <div className="text-xs break-all mono" style={{ color: "var(--color-body)" }}>
                            {selectedLog.userAgent ?? "—"}
                        </div>
                    </div>
                    {selectedLog.metadata && Object.keys(selectedLog.metadata).length > 0 && (
                        <div className="pt-4">
                            <div className="eyebrow mb-2">Metadata</div>
                            <pre
                                className="mono text-xs p-3 rounded-lg overflow-x-auto"
                                style={{
                                    background: "var(--color-surface-soft)",
                                    border: "1px solid var(--color-hairline)",
                                    color: "var(--color-body)",
                                    lineHeight: 1.6,
                                }}
                            >
                                {JSON.stringify(selectedLog.metadata, null, 2)}
                            </pre>
                        </div>
                    )}
                </Drawer>
            )}
        </AuthGuard>
    );
}

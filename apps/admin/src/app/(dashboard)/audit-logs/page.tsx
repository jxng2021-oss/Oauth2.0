"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface AuditLogRow {
    id: string;
    action?: string;
    event?: string;
    status?: string;
    outcome?: string;
    actor: { id: string; email: string } | null;
    targetUser: { id: string; email: string } | null;
    ip: string | null;
    createdAt: string;
}

export default function AuditLogsPage() {
    const api = useApi();
    const [tab, setTab] = useState<"platform" | "admin">("platform");
    const [logs, setLogs] = useState<AuditLogRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);

    useEffect(() => {
        const endpoint = tab === "platform" ? "/internal-admin/audit-logs" : "/internal-admin/admin-audit-logs";
        api.get(endpoint, { params: { page, limit: 10 } })
            .then((res) => {
                setLogs(res.data.logs);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    }, [api, page, tab]);

    return (
        <div className="p-7 fade-up">
            <PageHeader
                title="Audit Logs"
                description="Platform-wide account and console activity, plus internal admin activity."
            />

            <div className="flex gap-1 mb-4" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                {(["platform", "admin"] as const).map((t) => (
                    <button
                        key={t}
                        onClick={() => {
                            setTab(t);
                            setPage(1);
                        }}
                        className="px-3 py-2 text-xs font-medium"
                        style={{
                            color: tab === t ? "var(--text-primary)" : "var(--text-tertiary)",
                            borderBottom: tab === t ? "2px solid var(--color-ink)" : "2px solid transparent",
                        }}
                    >
                        {t === "platform" ? "Platform Activity" : "Admin Activity"}
                    </button>
                ))}
            </div>

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Action
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Actor
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Status
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                IP
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                When
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {logs.map((l) => {
                            const outcome = l.status ?? l.outcome ?? "";
                            return (
                                <tr key={l.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                    <td className="p-3 mono" style={{ color: "var(--text-primary)" }}>
                                        {l.action ?? l.event}
                                    </td>
                                    <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                        {l.actor?.email ?? "—"}
                                    </td>
                                    <td className="p-3">
                                        <span
                                            className={outcome === "SUCCESS" ? "badge badge-green" : "badge badge-red"}
                                        >
                                            {outcome}
                                        </span>
                                    </td>
                                    <td className="p-3 mono" style={{ color: "var(--text-tertiary)" }}>
                                        {l.ip ?? "—"}
                                    </td>
                                    <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                        {new Date(l.createdAt).toLocaleString()}
                                    </td>
                                </tr>
                            );
                        })}
                        {logs.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No entries found.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {pagination && <Pagination info={pagination} onChange={setPage} />}
        </div>
    );
}

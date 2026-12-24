"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface SessionRow {
    id: string;
    ipAddress: string | null;
    userAgent: string | null;
    lastActiveAt: string;
    user: { id: string; email: string };
}

export default function SessionsPage() {
    const api = useApi();
    const { hasPermission } = useAuth();
    const [sessions, setSessions] = useState<SessionRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);

    const load = () => {
        api.get("/internal-admin/sessions", { params: { page, limit: 50 } })
            .then((res) => {
                setSessions(res.data.sessions);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    };

    useEffect(load, [api, page]);

    const revoke = async (id: string) => {
        await api.delete(`/internal-admin/sessions/${id}`);
        load();
    };

    return (
        <div className="p-7 fade-up">
            <PageHeader title="Sessions" description="Every active session across every account on the platform." />

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Account
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                IP
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Last active
                            </th>
                            {hasPermission("authcore.sessions.revoke") && <th className="p-3" />}
                        </tr>
                    </thead>
                    <tbody>
                        {sessions.map((s) => (
                            <tr key={s.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3" style={{ color: "var(--text-primary)" }}>
                                    {s.user.email}
                                </td>
                                <td className="p-3 mono" style={{ color: "var(--text-tertiary)" }}>
                                    {s.ipAddress ?? "—"}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                    {new Date(s.lastActiveAt).toLocaleString()}
                                </td>
                                {hasPermission("authcore.sessions.revoke") && (
                                    <td className="p-3">
                                        <button
                                            className="btn-danger"
                                            style={{ padding: "4px 10px" }}
                                            onClick={() => revoke(s.id)}
                                        >
                                            Revoke
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                        {sessions.length === 0 && (
                            <tr>
                                <td colSpan={4} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No active sessions.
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

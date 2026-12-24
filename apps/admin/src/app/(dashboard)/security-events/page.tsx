"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface SecurityEventRow {
    id: string;
    action: string;
    severity: string;
    actor: { id: string; email: string } | null;
    ip: string | null;
    createdAt: string;
}

export default function SecurityEventsPage() {
    const api = useApi();
    const [events, setEvents] = useState<SecurityEventRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);

    useEffect(() => {
        api.get("/internal-admin/security-events", { params: { page, limit: 50 } })
            .then((res) => {
                setEvents(res.data.events);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    }, [api, page]);

    return (
        <div className="p-7 fade-up">
            <PageHeader
                title="Security Events"
                description="Failed logins, account lockouts, token reuse, and other security-relevant activity."
            />

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Event
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Severity
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Account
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
                        {events.map((e) => (
                            <tr key={e.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3 mono" style={{ color: "var(--text-primary)" }}>
                                    {e.action}
                                </td>
                                <td className="p-3">
                                    <span
                                        className={
                                            e.severity === "CRITICAL"
                                                ? "badge badge-red"
                                                : e.severity === "WARNING"
                                                  ? "badge badge-amber"
                                                  : "badge badge-gray"
                                        }
                                    >
                                        {e.severity}
                                    </span>
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {e.actor?.email ?? "—"}
                                </td>
                                <td className="p-3 mono" style={{ color: "var(--text-tertiary)" }}>
                                    {e.ip ?? "—"}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                    {new Date(e.createdAt).toLocaleString()}
                                </td>
                            </tr>
                        ))}
                        {events.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No security events found.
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

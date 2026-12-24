"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface ApplicationRow {
    id: string;
    name: string;
    isActive: boolean;
    createdAt: string;
    owner: { id: string; email: string };
    _count: { oauthClients: number };
}

export default function ApplicationsPage() {
    const api = useApi();
    const [applications, setApplications] = useState<ApplicationRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");

    useEffect(() => {
        api.get("/internal-admin/applications", { params: { page, limit: 20, search: search || undefined } })
            .then((res) => {
                setApplications(res.data.applications);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    }, [api, page, search]);

    return (
        <div className="p-7 fade-up">
            <PageHeader title="Applications" description="Every developer application registered on the platform." />

            <input
                type="text"
                placeholder="Search by name…"
                className="input-base mb-4 max-w-sm"
                value={search}
                onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                }}
            />

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Name
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Owner
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                OAuth Clients
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Status
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {applications.map((a) => (
                            <tr key={a.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3">
                                    <Link
                                        href={`/applications/${a.id}`}
                                        style={{ color: "var(--text-primary)" }}
                                        className="font-medium hover:underline"
                                    >
                                        {a.name}
                                    </Link>
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {a.owner.email}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {a._count.oauthClients}
                                </td>
                                <td className="p-3">
                                    <span className={a.isActive ? "badge badge-green" : "badge badge-red"}>
                                        {a.isActive ? "Active" : "Disabled"}
                                    </span>
                                </td>
                            </tr>
                        ))}
                        {applications.length === 0 && (
                            <tr>
                                <td colSpan={4} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No applications found.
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

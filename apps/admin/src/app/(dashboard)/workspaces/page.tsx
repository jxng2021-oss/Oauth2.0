"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface WorkspaceRow {
    id: string;
    name: string;
    slug: string;
    stage: string;
    createdAt: string;
    owner: { id: string; email: string };
    _count: { applications: number };
}

export default function WorkspacesPage() {
    const api = useApi();
    const { hasPermission } = useAuth();
    const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");

    const load = () => {
        api.get("/internal-admin/workspaces", { params: { page, limit: 20, search: search || undefined } })
            .then((res) => {
                setWorkspaces(res.data.workspaces);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    };

    useEffect(load, [api, page, search]);

    const remove = async (id: string) => {
        if (!confirm("Delete this workspace? It must have no applications left.")) return;
        try {
            await api.delete(`/internal-admin/workspaces/${id}`);
            load();
        } catch {
            alert("Could not delete workspace — it may still contain applications.");
        }
    };

    return (
        <div className="p-7 fade-up">
            <PageHeader title="Workspaces" description="Every developer workspace on the platform." />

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
                                Applications
                            </th>
                            {hasPermission("authcore.workspaces.delete") && <th className="p-3" />}
                        </tr>
                    </thead>
                    <tbody>
                        {workspaces.map((w) => (
                            <tr key={w.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3" style={{ color: "var(--text-primary)" }}>
                                    {w.name}{" "}
                                    <span className="mono" style={{ color: "var(--text-tertiary)" }}>
                                        ({w.slug})
                                    </span>
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {w.owner.email}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {w._count.applications}
                                </td>
                                {hasPermission("authcore.workspaces.delete") && (
                                    <td className="p-3">
                                        <button
                                            className="btn-danger"
                                            style={{ padding: "4px 10px" }}
                                            onClick={() => remove(w.id)}
                                        >
                                            Delete
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                        {workspaces.length === 0 && (
                            <tr>
                                <td colSpan={4} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No workspaces found.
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

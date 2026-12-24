"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface OAuthClientRow {
    id: string;
    name: string;
    clientId: string;
    enabled: boolean;
    clientType: string;
    application: { id: string; name: string };
}

export default function OAuthClientsPage() {
    const api = useApi();
    const { hasPermission } = useAuth();
    const [clients, setClients] = useState<OAuthClientRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);

    const load = () => {
        api.get("/internal-admin/oauth-clients", { params: { page, limit: 20 } })
            .then((res) => {
                setClients(res.data.clients);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    };

    useEffect(load, [api, page]);

    const toggle = async (id: string, enable: boolean) => {
        await api.post(`/internal-admin/oauth-clients/${id}/${enable ? "enable" : "disable"}`);
        load();
    };

    return (
        <div className="p-7 fade-up">
            <PageHeader
                title="OAuth Clients"
                description="Every OAuth client credential registered across all applications."
            />

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Client
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Application
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Type
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Status
                            </th>
                            {hasPermission("authcore.oauth_clients.update") && <th className="p-3" />}
                        </tr>
                    </thead>
                    <tbody>
                        {clients.map((c) => (
                            <tr key={c.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3">
                                    <div style={{ color: "var(--text-primary)" }}>{c.name}</div>
                                    <div className="mono" style={{ color: "var(--text-tertiary)" }}>
                                        {c.clientId}
                                    </div>
                                </td>
                                <td className="p-3">
                                    <Link
                                        href={`/applications/${c.application.id}`}
                                        className="hover:underline"
                                        style={{ color: "var(--text-secondary)" }}
                                    >
                                        {c.application.name}
                                    </Link>
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {c.clientType}
                                </td>
                                <td className="p-3">
                                    <span className={c.enabled ? "badge badge-green" : "badge badge-gray"}>
                                        {c.enabled ? "Enabled" : "Disabled"}
                                    </span>
                                </td>
                                {hasPermission("authcore.oauth_clients.update") && (
                                    <td className="p-3">
                                        <button
                                            className="btn-secondary"
                                            style={{ padding: "4px 10px" }}
                                            onClick={() => toggle(c.id, !c.enabled)}
                                        >
                                            {c.enabled ? "Disable" : "Enable"}
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                        {clients.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No OAuth clients found.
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

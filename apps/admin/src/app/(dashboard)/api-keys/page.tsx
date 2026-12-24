"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface ApiKeyRow {
    id: string;
    name: string;
    keyPrefix: string;
    revokedAt: string | null;
    lastUsedAt: string | null;
    owner: { id: string; email: string };
    oauthClient: { name: string; application: { name: string } };
}

export default function ApiKeysPage() {
    const api = useApi();
    const [keys, setKeys] = useState<ApiKeyRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);

    const load = () => {
        api.get("/internal-admin/api-keys", { params: { page, limit: 50 } })
            .then((res) => {
                setKeys(res.data.keys);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    };

    useEffect(load, [api, page]);

    const revoke = async (id: string) => {
        await api.post(`/internal-admin/api-keys/${id}/revoke`);
        load();
    };

    return (
        <div className="p-7 fade-up">
            <PageHeader title="API Keys" description="Every API key issued across the platform." />

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Key
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Owner
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Application
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Status
                            </th>
                            <th className="p-3" />
                        </tr>
                    </thead>
                    <tbody>
                        {keys.map((k) => (
                            <tr key={k.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3" style={{ color: "var(--text-primary)" }}>
                                    {k.name}{" "}
                                    <span className="mono" style={{ color: "var(--text-tertiary)" }}>
                                        {k.keyPrefix}…
                                    </span>
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {k.owner.email}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {k.oauthClient.application.name}
                                </td>
                                <td className="p-3">
                                    <span className={k.revokedAt ? "badge badge-gray" : "badge badge-green"}>
                                        {k.revokedAt ? "Revoked" : "Active"}
                                    </span>
                                </td>
                                <td className="p-3">
                                    {!k.revokedAt && (
                                        <button
                                            className="btn-danger"
                                            style={{ padding: "4px 10px" }}
                                            onClick={() => revoke(k.id)}
                                        >
                                            Revoke
                                        </button>
                                    )}
                                </td>
                            </tr>
                        ))}
                        {keys.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No API keys found.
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

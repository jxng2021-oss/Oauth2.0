"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

interface SigningKeyRow {
    id: string;
    kid: string;
    algorithm: string;
    isActive: boolean;
    createdAt: string;
    oauthClient: { id: string; name: string; application: { id: string; name: string } };
}

export default function SigningKeysPage() {
    const api = useApi();
    const { hasPermission } = useAuth();
    const [keys, setKeys] = useState<SigningKeyRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);
    const [busy, setBusy] = useState(false);

    const load = () => {
        api.get("/internal-admin/signing-keys", { params: { page, limit: 50 } })
            .then((res) => {
                setKeys(res.data.keys);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    };

    useEffect(load, [api, page]);

    const rotateAll = async () => {
        if (
            !confirm("Rotate signing keys for every OAuth client? Old keys stay valid until their overlap window ends.")
        )
            return;
        setBusy(true);
        try {
            await api.post("/internal-admin/signing-keys/rotate-all");
            load();
        } finally {
            setBusy(false);
        }
    };

    const rotateOne = async (oauthClientId: string) => {
        setBusy(true);
        try {
            await api.post(`/internal-admin/signing-keys/${oauthClientId}/rotate`);
            load();
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="p-7 fade-up">
            <PageHeader
                title="Signing Keys"
                description="RS256 keys used to sign tokens for every OAuth client."
                action={
                    hasPermission("authcore.signing_keys.rotate") && (
                        <button className="btn-secondary" disabled={busy} onClick={rotateAll}>
                            Rotate All Keys
                        </button>
                    )
                }
            />

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Key ID
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Application
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Algorithm
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Status
                            </th>
                            {hasPermission("authcore.signing_keys.rotate") && <th className="p-3" />}
                        </tr>
                    </thead>
                    <tbody>
                        {keys.map((k) => (
                            <tr key={k.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3 mono" style={{ color: "var(--text-primary)" }}>
                                    {k.kid}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {k.oauthClient.application.name} / {k.oauthClient.name}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {k.algorithm}
                                </td>
                                <td className="p-3">
                                    <span className={k.isActive ? "badge badge-green" : "badge badge-gray"}>
                                        {k.isActive ? "Active" : "Retired"}
                                    </span>
                                </td>
                                {hasPermission("authcore.signing_keys.rotate") && (
                                    <td className="p-3">
                                        {k.isActive && (
                                            <button
                                                className="btn-secondary"
                                                style={{ padding: "4px 10px" }}
                                                disabled={busy}
                                                onClick={() => rotateOne(k.oauthClient.id)}
                                            >
                                                Rotate
                                            </button>
                                        )}
                                    </td>
                                )}
                            </tr>
                        ))}
                        {keys.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No signing keys found.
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

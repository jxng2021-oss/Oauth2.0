"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Plus, KeyRound, ShieldOff } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import Link from "next/link";
import {
    Page,
    PageHeader,
    Section,
    EmptyState,
    TableCard,
    Status,
    SkeletonList,
    InlineConfirm,
} from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { formatDate, timeAgo } from "@/lib/format";

interface ApiKey {
    id: string;
    name: string;
    description: string | null;
    keyPrefix: string;
    status: "ACTIVE" | "REVOKED" | "EXPIRED";
    lastUsedAt: string | null;
    expiresAt: string | null;
    createdAt: string;
    client: { id: string; name: string; platform: string };
}

function statusBadge(status: ApiKey["status"]) {
    if (status === "ACTIVE") return <Status tone="lime">Active</Status>;
    if (status === "REVOKED") return <Status tone="red">Revoked</Status>;
    return <Status tone="amber">Expired</Status>;
}

export default function ApplicationApiKeysPage() {
    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [keys, setKeys] = useState<ApiKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [revoking, setRevoking] = useState<string | null>(null);
    const [confirmingId, setConfirmingId] = useState<string | null>(null);

    const fetchKeys = () => {
        return api.get<ApiKey[]>(`/applications/${applicationId}/api-keys`).then((res) => setKeys(res.data));
    };

    useEffect(() => {
        if (!user) return;

        fetchKeys().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    const revokeKey = async (key: ApiKey) => {
        setRevoking(key.id);

        try {
            await api.delete(`/clients/${key.client.id}/api-keys/${key.id}`);
            await fetchKeys();
        } finally {
            setRevoking(null);
            setConfirmingId(null);
        }
    };

    const newHref = `/applications/${applicationId}/api-keys/new`;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="API keys"
                    description="Keys let scripts and pipelines call the AuthCore Management API. Each one belongs to an OAuth client."
                    actions={
                        <Link href={newHref} className="btn-primary">
                            <Plus size={15} /> New API key
                        </Link>
                    }
                />

                {loading ? (
                    <SkeletonList rows={3} height={56} />
                ) : keys.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={KeyRound}
                            title="No API keys yet"
                            description="Create a key to let scripts and pipelines call the AuthCore Management API."
                            action={
                                <Link href={newHref} className="btn-primary">
                                    <Plus size={15} /> New API key
                                </Link>
                            }
                        />
                    </Section>
                ) : (
                    <TableCard footer={`${keys.filter((k) => k.status === "ACTIVE").length} active of ${keys.length}`}>
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Key</th>
                                    <th>Client</th>
                                    <th>Status</th>
                                    <th className="hidden md:table-cell">Last used</th>
                                    <th className="hidden lg:table-cell">Expires</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {keys.map((key) => (
                                    <tr key={key.id}>
                                        <td>
                                            <div style={{ color: "var(--color-ink)", fontWeight: 500 }}>{key.name}</div>
                                            <code className="mono text-xs" style={{ color: "var(--color-muted)" }}>
                                                {key.keyPrefix}
                                                {"•".repeat(10)}
                                            </code>
                                            {key.description && (
                                                <div
                                                    className="text-xs mt-0.5 max-w-sm truncate"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {key.description}
                                                </div>
                                            )}
                                        </td>
                                        <td>
                                            <Badge>{key.client.name}</Badge>
                                        </td>
                                        <td>{statusBadge(key.status)}</td>
                                        <td className="hidden md:table-cell text-xs">
                                            {key.lastUsedAt ? timeAgo(key.lastUsedAt) : "Never"}
                                        </td>
                                        <td
                                            className="hidden lg:table-cell text-xs"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {key.expiresAt ? formatDate(key.expiresAt) : "Never"}
                                        </td>
                                        <td className="text-right">
                                            {key.status === "ACTIVE" && (
                                                <InlineConfirm
                                                    confirming={confirmingId === key.id}
                                                    busy={revoking === key.id}
                                                    label="Revoke"
                                                    icon={<ShieldOff size={13} />}
                                                    prompt="Revoke this key?"
                                                    busyLabel="Revoking…"
                                                    onAsk={() => setConfirmingId(key.id)}
                                                    onConfirm={() => revokeKey(key)}
                                                    onCancel={() => setConfirmingId(null)}
                                                />
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableCard>
                )}
            </Page>
        </AuthGuard>
    );
}

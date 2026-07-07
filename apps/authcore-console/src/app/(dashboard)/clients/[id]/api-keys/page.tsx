"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { Plus, KeyRound, ShieldOff } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import Link from "next/link"

interface ApiKey {
    id: string;
    name: string;
    description: string | null;
    keyPrefix: string;
    status: "ACTIVE" | "REVOKED" | "EXPIRED";
    lastUsedAt: string | null;
    expiresAt: string | null;
    createdAt: string;
}

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function timeAgo(date: string): string {

    const diff = Date.now() - new Date(date).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    return formatDate(date);
}

function statusBadge(status: ApiKey["status"]) {

    if (status === "ACTIVE") return <span className="badge badge-green">Active</span>;
    if (status === "REVOKED") return <span className="badge badge-red">Revoked</span>;
    return <span className="badge" style={{ background: "var(--warning-bg)", color: "var(--warning)", border: "1px solid var(--warning)" }}>Expired</span>;
}

export default function ClientApiKeysPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const clientId = params.id as string;

    const [keys, setKeys] = useState<ApiKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [revoking, setRevoking] = useState<string | null>(null);
    const [confirmingId, setConfirmingId] = useState<string | null>(null);

    const fetchKeys = () => {
        return api.get<ApiKey[]>(`/clients/${clientId}/api-keys`).then((res) => setKeys(res.data));
    };

    useEffect(() => {

        if (!user) return;

        fetchKeys().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, clientId]);

    const revokeKey = async (id: string) => {

        setRevoking(id);

        try {
            await api.delete(`/clients/${clientId}/api-keys/${id}`);
            await fetchKeys();
        } finally {
            setRevoking(null);
            setConfirmingId(null);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-7">
            <div>
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                API Keys
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                Manage API keys used to securely access the AuthCore Management API for this application.
                </p>
            </div>
            <Link href={`/clients/${clientId}/api-keys/new`} className="btn-primary">
                <Plus size={14} />
                Create API Key
            </Link>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                <div key={i} className="h-24 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : keys.length === 0 ? (
            <div className="card p-14 text-center">
                <KeyRound size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No API keys yet
                </p>
                <p className="text-xs mb-4" style={{ color: "var(--text-tertiary)" }}>
                Create a key to let scripts and pipelines call the AuthCore Management API
                </p>
                <Link href={`/clients/${clientId}/api-keys/new`} className="btn-primary">
                <Plus size={13} />
                Create API Key
                </Link>
            </div>
            ) : (
            <div className="space-y-2">
                {keys.map((key) => (
                <div key={key.id} className="card p-4">
                    <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                        >
                        <KeyRound size={15} />
                        </div>
                        <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                            <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                            {key.name}
                            </p>
                            {statusBadge(key.status)}
                        </div>
                        {key.description && (
                            <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                            {key.description}
                            </p>
                        )}
                        <code className="mono text-xs" style={{ color: "var(--text-tertiary)" }}>
                            {key.keyPrefix}{"*".repeat(16)}
                        </code>
                        </div>
                    </div>

                    {key.status === "ACTIVE" && (
                        confirmingId === key.id ? (
                        <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Revoke this key?</span>
                            <button
                            onClick={() => revokeKey(key.id)}
                            disabled={revoking === key.id}
                            className="text-xs px-3 py-1.5 rounded-lg"
                            style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}
                            >
                            {revoking === key.id ? "Revoking…" : "Confirm"}
                            </button>
                            <button onClick={() => setConfirmingId(null)} className="text-xs px-2 py-1.5" style={{ color: "var(--text-secondary)" }}>
                            Cancel
                            </button>
                        </div>
                        ) : (
                        <button
                            onClick={() => setConfirmingId(key.id)}
                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg shrink-0 transition-colors"
                            style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                            onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--danger)"; e.currentTarget.style.color = "var(--danger)"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                        >
                            <ShieldOff size={12} />
                            Revoke
                        </button>
                        )
                    )}
                    </div>

                    <div className="flex items-center gap-4 mt-3 pt-3 text-xs" style={{ borderTop: "1px solid var(--color-hairline-soft)", color: "var(--text-tertiary)" }}>
                    <span>Created {formatDate(key.createdAt)}</span>
                    <span>Last used {key.lastUsedAt ? timeAgo(key.lastUsedAt) : "Never"}</span>
                    <span>Expires {key.expiresAt ? formatDate(key.expiresAt) : "Never"}</span>
                    </div>
                </div>
                ))}
            </div>
            )}
        </div>
        </AuthGuard>
    );
}

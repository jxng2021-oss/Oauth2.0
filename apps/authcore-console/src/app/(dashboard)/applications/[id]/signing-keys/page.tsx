"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { KeySquare, Copy, Check } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface SigningKey {
    kid: string;
    status: "active" | "deprecated" | "expired" | "inactive";
    createdAt: string;
    activeUntil: string | null;
    expiresAt: string | null;
    client: { id: string; name: string; platform: string };
}

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// "in 3 days" / "3 days ago" / "today", relative to now.
function relativeCountdown(date: string): string {

    const diffMs = new Date(date).getTime() - Date.now();
    const days = Math.round(Math.abs(diffMs) / 86400000);

    if (days === 0) return "today";
    return diffMs > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : `${days} day${days === 1 ? "" : "s"} ago`;
}

function statusBadge(status: SigningKey["status"]) {

    if (status === "active") return <span className="badge badge-green">Active</span>;
    if (status === "deprecated") return <span className="badge" style={{ background: "var(--warning-bg)", color: "var(--warning)", border: "1px solid var(--warning)" }}>Deprecated</span>;
    if (status === "expired") return <span className="badge badge-red">Expired</span>;
    return <span className="badge badge-gray">Inactive</span>;
}

export default function ApplicationSigningKeysPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [keys, setKeys] = useState<SigningKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [copied, setCopied] = useState<string | null>(null);

    useEffect(() => {

        if (!user) return;

        api.get<{ keys: SigningKey[] }>(`/applications/${applicationId}/signing-keys`)
            .then((res) => setKeys(res.data.keys))
            .finally(() => setLoading(false));
    }, [user, applicationId]);

    const copy = async (text: string) => {
        await navigator.clipboard.writeText(text);
        setCopied(text);
        setTimeout(() => setCopied(null), 2000);
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-7">
            <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Signing Keys
            </h1>
            <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                The RSA keys AuthCore uses to sign and verify tokens for each OAuth client under this application,
                exposed publicly via each client&apos;s JWKS endpoint.
            </p>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2].map((i) => (
                <div key={i} className="h-16 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : keys.length === 0 ? (
            <div className="card p-14 text-center">
                <KeySquare size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No signing keys yet
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                This application has no users yet. A signing key is created automatically the first
                time someone signs in through one of its OAuth clients.
                </p>
            </div>
            ) : (
            <div className="space-y-2">
                {keys.map((key) => (
                <div key={key.kid} className="card p-4">
                    <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                        >
                        <KeySquare size={15} />
                        </div>
                        <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                            <code className="mono text-xs truncate" style={{ color: "var(--text-primary)" }}>
                            {key.kid}
                            </code>
                            {statusBadge(key.status)}
                            <span className="badge badge-gray">{key.client.name}</span>
                        </div>
                        <button onClick={() => copy(key.kid)} className="flex items-center gap-1 text-xs" style={{ color: "var(--text-tertiary)" }}>
                            {copied === key.kid
                                ? <><Check size={11} style={{ color: "var(--success)" }} /> Copied</>
                                : <><Copy size={11} /> Copy key ID</>}
                        </button>
                        </div>
                    </div>
                    </div>

                    <div className="flex items-center gap-4 mt-3 pt-3 text-xs" style={{ borderTop: "1px solid var(--color-hairline-soft)", color: "var(--text-tertiary)" }}>
                    <span>Created {formatDate(key.createdAt)}</span>
                    <span>
                        {key.activeUntil
                            ? `${key.status === "active" ? "Deprecates" : "Deprecated"} ${relativeCountdown(key.activeUntil)}`
                            : "No deprecation window"}
                    </span>
                    <span>
                        {key.expiresAt
                            ? `${key.status === "expired" ? "Expired" : "Expires"} ${relativeCountdown(key.expiresAt)}`
                            : "No expiry set"}
                    </span>
                    </div>
                </div>
                ))}
            </div>
            )}
        </div>
        </AuthGuard>
    );
}

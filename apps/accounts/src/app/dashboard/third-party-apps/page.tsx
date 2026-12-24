"use client";

import { useState, useEffect } from "react";
import { AppWindow, Trash2, Loader2, ExternalLink } from "lucide-react";
import { AuthGuard } from "@/components/dashboard/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";

interface Consent {
    id: string;
    scopes: string;
    createdAt: string;
    clientId: string;
    client: {
        id: string;
        name: string;
        websiteUri: string | null;
    };
}

const SCOPE_LABELS: Record<string, string> = {
    openid: "Identity verification",
    profile: "Profile information",
    email: "Email address",
    offline_access: "Stay signed in",
    read: "Read access",
    write: "Write access",
};

function timeAgo(date: string): string {
    const diff = Date.now() - new Date(date).getTime();
    const days = Math.floor(diff / 86400000);

    if (days === 0) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days} days ago`;

    const months = Math.floor(days / 30);
    return `${months} month${months > 1 ? "s" : ""} ago`;
}

export default function ThirdPartyAppsPage() {
    const { user } = useAuth();
    const api = useApi();

    const [consents, setConsents] = useState<Consent[]>([]);
    const [loading, setLoading] = useState(true);
    const [revoking, setRevoking] = useState<string | null>(null);
    const [error, setError] = useState("");

    useEffect(() => {
        if (!user) return;

        api.get<Consent[]>("/users/me/consents")
            .then((res) => setConsents(res.data))
            .catch(() => setError("Failed to load connected apps"))
            .finally(() => setLoading(false));
    }, [user]);

    const revokeConsent = async (consentId: string, clientId: string) => {
        setRevoking(consentId);

        try {
            await api.delete(`/users/me/consents/${clientId}`);
            setConsents((prev) => prev.filter((c) => c.id !== consentId));
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to revoke access");
            }
        } finally {
            setRevoking(null);
        }
    };

    return (
        <AuthGuard>
            <div className="flex-1 p-8 max-w-2xl animate-fade-up">
                <div className="mb-8">
                    <h1 className="text-2xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Third-party apps & services
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Apps and services that have been granted access to your AuthCore account
                    </p>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                {loading ? (
                    <div className="space-y-3">
                        {[1, 2].map((i) => (
                            <div
                                key={i}
                                className="h-24 rounded-xl animate-pulse"
                                style={{ background: "var(--color-hairline-soft)" }}
                            />
                        ))}
                    </div>
                ) : consents.length === 0 ? (
                    <div className="card-mockup p-10 text-center">
                        <AppWindow size={28} className="mx-auto mb-3" style={{ color: "var(--color-muted-soft)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            No connected apps
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            Apps you authorise with AuthCore will appear here
                        </p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {consents.map((consent) => (
                            <div key={consent.id} className="card-mockup p-5">
                                <div className="flex items-start justify-between mb-3">
                                    <div className="flex items-center gap-3">
                                        <div
                                            className="w-9 h-9 rounded-lg flex items-center justify-center text-sm font-semibold"
                                            style={{
                                                background: "var(--color-surface-card)",
                                                color: "var(--accent)",
                                            }}
                                        >
                                            {consent.client.name[0]?.toUpperCase()}
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-1.5">
                                                <p
                                                    className="text-sm font-medium"
                                                    style={{ color: "var(--text-primary)" }}
                                                >
                                                    {consent.client.name}
                                                </p>
                                                {consent.client.websiteUri && (
                                                    <a
                                                        href={consent.client.websiteUri}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                    >
                                                        <ExternalLink
                                                            size={11}
                                                            style={{ color: "var(--text-tertiary)" }}
                                                        />
                                                    </a>
                                                )}
                                            </div>
                                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                Granted {timeAgo(consent.createdAt)}
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => revokeConsent(consent.id, consent.clientId)}
                                        disabled={revoking === consent.id}
                                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors"
                                        style={{
                                            border: "1px solid #fecaca",
                                            color: "var(--color-error)",
                                        }}
                                        onMouseEnter={(e) => {
                                            e.currentTarget.style.background = "var(--color-error-bg)";
                                        }}
                                        onMouseLeave={(e) => {
                                            e.currentTarget.style.background = "transparent";
                                        }}
                                    >
                                        {revoking === consent.id ? (
                                            <Loader2 size={11} className="animate-spin" />
                                        ) : (
                                            <Trash2 size={11} />
                                        )}
                                        Revoke
                                    </button>
                                </div>

                                {/* Scopes */}
                                <div className="flex flex-wrap gap-1.5">
                                    {consent.scopes.split(" ").map((scope) => (
                                        <span key={scope} className="badge-pill badge-gray">
                                            {SCOPE_LABELS[scope] ?? scope}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </AuthGuard>
    );
}

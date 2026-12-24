"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Check, Loader2, ShieldAlert } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

const SCOPE_META: Record<string, { label: string; description: string }> = {
    openid: {
        label: "Identity verification",
        description: "Confirm who you are",
    },
    profile: {
        label: "Profile information",
        description: "Your name and profile picture",
    },
    email: {
        label: "Email address",
        description: "Your verified email address",
    },
    phone: {
        label: "Phone number",
        description: "Your verified phone number",
    },
    offline_access: {
        label: "Stay signed in",
        description: "Access your data while you're not using the app",
    },
    read: {
        label: "Read access",
        description: "Read your account data",
    },
    write: {
        label: "Write access",
        description: "Modify your account data",
    },
};

function OAuthConsentForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const logoUri = searchParams.get("logo_uri") ?? "";
    let scope = searchParams.get("scope") ?? "";

    if (!scope) {
        scope = "openid profile email";
    }

    const requestedScopes = scope.split(" ").filter(Boolean);
    const [approvedScopes, setApprovedScopes] = useState<Set<string>>(new Set(requestedScopes));

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const toggleScope = (s: string) => {
        if (s === "openid") return; // openid is always required
        setApprovedScopes((prev) => {
            const next = new Set(prev);
            if (next.has(s)) next.delete(s);
            else next.add(s);
            return next;
        });
    };

    const handleApprove = async () => {
        setLoading(true);
        setError("");

        try {
            // The acting user is determined server-side from the caller's own session/
            // access-token cookie — this endpoint no longer trusts a client-supplied user_id
            // (see docs/security/OAUTH-OIDC-SECURITY-REVIEW.md Finding OAUTH-01).
            const res = await axios.post(
                `${API_BASE_URL}/oauth/consent`,
                {
                    session_id: sessionId,
                    approved_scopes: Array.from(approvedScopes).join(" "),
                },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Something went wrong");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    };

    const handleDeny = async () => {
        setLoading(true);
        setError("");

        try {
            const res = await axios.post(
                `${API_BASE_URL}/oauth/deny`,
                { session_id: sessionId },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Something went wrong");
            } else {
                setError("Something went wrong");
            }
            setLoading(false);
        }
    };

    return (
        <div className="w-full max-w-120 animate-fade-up">
            <div className="glass-card p-8">
                {logoUri && (
                    <div className="flex items-center justify-center gap-2.5 mb-6">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={logoUri} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
                        <span className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                            {clientName}
                        </span>
                    </div>
                )}

                {/* App requesting access */}
                <div className="text-center mb-6">
                    <div
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-3"
                        style={{
                            background: "var(--color-surface-soft)",
                            border: "1px solid var(--color-hairline)",
                        }}
                    >
                        <ShieldAlert size={12} style={{ color: "var(--color-ink)" }} />
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Permission request
                        </span>
                    </div>
                    <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        <span style={{ color: "var(--text-primary)" }}>{clientName}</span> wants access
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Review and approve the permissions below
                    </p>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                {/* Scope list */}
                <div className="space-y-2 mb-6">
                    {requestedScopes.map((s) => {
                        const meta = SCOPE_META[s] ?? { label: s, description: "" };
                        const isApproved = approvedScopes.has(s);
                        const isRequired = s === "openid";

                        return (
                            <button
                                key={s}
                                type="button"
                                onClick={() => toggleScope(s)}
                                className="w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all"
                                style={{
                                    background: isApproved ? "var(--color-surface-soft)" : "var(--color-canvas)",
                                    border: `1px solid ${isApproved ? "var(--color-ink)" : "var(--border)"}`,
                                    cursor: isRequired ? "default" : "pointer",
                                }}
                            >
                                <div
                                    className="w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all"
                                    style={{
                                        background: isApproved ? "var(--color-ink)" : "transparent",
                                        border: `1.5px solid ${isApproved ? "var(--color-ink)" : "var(--border)"}`,
                                    }}
                                >
                                    {isApproved && <Check size={11} color="white" strokeWidth={3} />}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                        {meta.label}
                                        {isRequired && (
                                            <span
                                                className="ml-1.5 text-xs font-normal"
                                                style={{ color: "var(--text-tertiary)" }}
                                            >
                                                required
                                            </span>
                                        )}
                                    </p>
                                    <p className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
                                        {meta.description}
                                    </p>
                                </div>
                            </button>
                        );
                    })}
                </div>

                {/* Actions */}
                <div className="space-y-2">
                    <button
                        onClick={handleApprove}
                        className="btn-primary flex items-center justify-center gap-2"
                        disabled={loading}
                    >
                        {loading && <Loader2 size={14} className="animate-spin" />}
                        {loading ? "Authorizing..." : `Allow ${clientName}`}
                    </button>
                    <button onClick={handleDeny} className="btn-ghost w-full" disabled={loading}>
                        Deny access
                    </button>
                </div>
            </div>

            <p className="text-center text-xs mt-4" style={{ color: "var(--text-tertiary)" }}>
                You can revoke access at any time from your AuthCore account
            </p>

            <div className="flex items-center justify-center gap-1.5 mt-4">
                <AuthCoreLogo size="sm" iconOnly />
                <p className="text-center text-xs" style={{ color: "var(--text-tertiary)" }}>
                    Secured by AuthCore
                </p>
            </div>
        </div>
    );
}

export default function OAuthConsentPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen flex items-center justify-center p-4">
                    <div className="w-full max-w-120">
                        <div className="glass-card p-8">
                            <div className="flex justify-center mb-6">
                                <Skeleton className="h-10 w-10 rounded-full" />
                            </div>
                            <div className="flex flex-col items-center mb-6">
                                <Skeleton className="h-4 w-56 mb-3" />
                                <Skeleton className="h-3 w-40" />
                            </div>
                            <div className="space-y-2 mb-6">
                                <Skeleton className="h-14 w-full rounded-xl" />
                                <Skeleton className="h-14 w-full rounded-xl" />
                                <Skeleton className="h-14 w-full rounded-xl" />
                            </div>
                            <div className="space-y-2">
                                <Skeleton className="h-10 w-full rounded-md" />
                                <Skeleton className="h-10 w-full rounded-md" />
                            </div>
                        </div>
                    </div>
                </div>
            }
        >
            <OAuthConsentForm />
        </Suspense>
    );
}

"use client"

import { useState, Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { Check, Loader2, ShieldAlert } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import axios from "axios"

const SCOPE_META: Record<string, { label: string, description: string}> = {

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
    const userId = searchParams.get("user_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    let scope = searchParams.get("scope") ?? "";

    if (!scope) {
        scope = "openid profile email";
    }

    const requestedScopes = scope.split(" ").filter(Boolean);
    const [approvedScopes, setApprovedScopes] = useState<Set<string>>(new Set(requestedScopes));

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

            const res = await axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/oauth/consent`,
                {
                    session_id: sessionId,
                    user_id: userId,
                    approved_scopes: Array.from(approvedScopes).join(" "),
                }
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

            const res = await axios.post(`${process.env.NEXT_PUBLIC_API_URL}/oauth/deny`,
                { session_id: sessionId }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Something went wrong");
            } else {
                setError("Something went wrong")
            }
            setLoading(false);
        }
    };

    return (
        <div className="w-full max-w-120 animate-fade-up">
        <div className="glass-card p-8">
            <div className="flex justify-center mb-6">
            <AuthCoreLogo size="md" />
            </div>

            {/* App requesting access */}
            <div className="text-center mb-6">
            <div
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-3"
                style={{
                background: "rgba(99, 102, 241, 0.08)",
                border: "1px solid rgba(99, 102, 241, 0.15)",
                }}
            >
                <ShieldAlert size={12} style={{ color: "var(--accent)" }} />
                <span className="text-xs" style={{ color: "var(--accent)" }}>
                Permission request
                </span>
            </div>
            <h1
                className="text-lg font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                <span style={{ color: "var(--accent)" }}>{clientName}</span> wants
                access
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
                    background: isApproved
                        ? "rgba(99, 102, 241, 0.08)"
                        : "rgba(255,255,255,0.03)",
                    border: `1px solid ${
                        isApproved
                        ? "rgba(99, 102, 241, 0.2)"
                        : "var(--border)"
                    }`,
                    cursor: isRequired ? "default" : "pointer",
                    }}
                >
                    <div
                    className="w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-all"
                    style={{
                        background: isApproved ? "var(--accent)" : "transparent",
                        border: `1.5px solid ${
                        isApproved ? "var(--accent)" : "var(--border)"
                        }`,
                    }}
                    >
                    {isApproved && <Check size={11} color="white" strokeWidth={3} />}
                    </div>
                    <div className="flex-1 min-w-0">
                    <p
                        className="text-sm font-medium"
                        style={{ color: "var(--text-primary)" }}
                    >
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
                    <p
                        className="text-xs truncate"
                        style={{ color: "var(--text-secondary)" }}
                    >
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
            <button
                onClick={handleDeny}
                className="btn-ghost w-full"
                disabled={loading}
            >
                Deny access
            </button>
            </div>
        </div>

        <p
            className="text-center text-xs mt-4"
            style={{ color: "var(--text-tertiary)" }}
        >
            You can revoke access at any time from your AuthCore account
        </p>
        </div>
    );
}

export default function OAuthConsentPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center p-4">
                <Loader2 size={32} className="animate-spin text-indigo-500" />
            </div>
        }>
            <OAuthConsentForm />
        </Suspense>
    );
}
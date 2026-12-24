"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, ShieldCheck, KeyRound } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

function OAuthSecurityPromptForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const userId = searchParams.get("user_id") ?? "";
    const feature = (searchParams.get("feature") ?? "mfa") as "mfa" | "passkey";
    const clientName = searchParams.get("client_name") ?? "An application";
    const scope = searchParams.get("scope") ?? "";
    const appearance = searchParams.get("appearance") ?? "light";
    const logoUri = searchParams.get("logo_uri") ?? "";

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const featureLabel = feature === "mfa" ? "Two-factor authentication" : "Passkeys";
    const Icon = feature === "mfa" ? ShieldCheck : KeyRound;

    const enrollHref = `/security/enroll?session_id=${sessionId}&user_id=${userId}&feature=${feature}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}&appearance=${appearance}&logo_uri=${encodeURIComponent(logoUri)}`;

    const handleSkip = async () => {
        setLoading(true);
        setError("");

        try {
            const res = await axios.post(
                `${API_BASE_URL}/oauth/security/skip`,
                { session_id: sessionId, user_id: userId, feature },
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

                <div className="flex justify-center mb-5">
                    <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center"
                        style={{
                            background: "var(--color-surface-soft)",
                            border: "1px solid var(--color-hairline)",
                        }}
                    >
                        <Icon size={22} style={{ color: "var(--color-ink)" }} />
                    </div>
                </div>

                <div className="text-center mb-6">
                    <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        {featureLabel} is available
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        {featureLabel} has been introduced for{" "}
                        <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                            {clientName}
                        </span>
                        . Would you like to set it up now? You can always do this later from your account settings.
                    </p>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                <div className="space-y-2">
                    <button
                        onClick={() => router.push(enrollHref)}
                        className="btn-primary flex items-center justify-center gap-2"
                        disabled={loading}
                    >
                        Set up now
                    </button>
                    <button
                        onClick={handleSkip}
                        className="btn-ghost w-full flex items-center justify-center gap-2"
                        disabled={loading}
                    >
                        {loading && <Loader2 size={14} className="animate-spin" />}
                        {loading ? "Skipping..." : "Skip for now"}
                    </button>
                </div>
            </div>

            <div className="flex items-center justify-center gap-1.5 mt-4">
                <AuthCoreLogo size="sm" iconOnly />
                <p className="text-center text-xs" style={{ color: "var(--text-tertiary)" }}>
                    Secured by AuthCore
                </p>
            </div>
        </div>
    );
}

export default function OAuthSecurityPromptPage() {
    return (
        <Suspense
            fallback={
                <div className="min-h-screen flex items-center justify-center p-4">
                    <div className="w-full max-w-120">
                        <div className="glass-card p-8">
                            <div className="flex justify-center mb-6">
                                <Skeleton className="h-10 w-10 rounded-full" />
                            </div>
                            <div className="flex justify-center mb-5">
                                <Skeleton className="h-12 w-12 rounded-2xl" />
                            </div>
                            <div className="flex flex-col items-center mb-6">
                                <Skeleton className="h-4 w-48 mb-3" />
                                <Skeleton className="h-3 w-56" />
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
            <OAuthSecurityPromptForm />
        </Suspense>
    );
}

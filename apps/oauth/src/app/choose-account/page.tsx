"use client";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, User } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

interface SsoAccount {
    userId: string;
    email: string;
    givenName: string | null;
    familyName: string | null;
    picture: string | null;
}

function accountDisplayName(account: SsoAccount): string {
    const name = [account.givenName, account.familyName].filter(Boolean).join(" ");
    return name || account.email;
}

function ChooseAccountForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const scope = searchParams.get("scope") ?? "";
    const signInMethods = searchParams.get("sign_in_methods") ?? "email";
    const logoUri = searchParams.get("logo_uri") ?? "";

    const [accounts, setAccounts] = useState<SsoAccount[] | null>(null);
    const [selectingUserId, setSelectingUserId] = useState<string | null>(null);
    const [requestError, setError] = useState("");
    const error = sessionId ? requestError : "Invalid authorization request, missing session";

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    useEffect(() => {
        if (!sessionId) return; // shown via `error` above

        axios
            .get(`${API_BASE_URL}/oauth/sso/accounts`, { withCredentials: true })
            .then((res) => setAccounts(res.data.accounts))
            .catch(() => setError("Couldn't load your accounts. Please sign in again."));
    }, [sessionId]);

    const handleSelect = async (userId: string) => {
        setSelectingUserId(userId);
        setError("");

        try {
            const res = await axios.post(
                `${API_BASE_URL}/oauth/sso/select`,
                { session_id: sessionId, user_id: userId },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Something went wrong");
            } else {
                setError("Something went wrong");
            }
            setSelectingUserId(null);
        }
    };

    const useAnotherAccountHref = `/login?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}&sign_in_methods=${encodeURIComponent(signInMethods)}&appearance=${searchParams.get("appearance") ?? "light"}&logo_uri=${encodeURIComponent(logoUri)}`;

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

                <div className="text-center mb-6">
                    <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Choose an account
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        to continue to{" "}
                        <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                            {clientName}
                        </span>
                    </p>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                <div className="space-y-2 mb-4">
                    {accounts === null && !error && (
                        <>
                            <Skeleton className="h-16 w-full rounded-xl" />
                            <Skeleton className="h-16 w-full rounded-xl" />
                        </>
                    )}

                    {accounts?.map((account) => (
                        <button
                            key={account.userId}
                            type="button"
                            onClick={() => handleSelect(account.userId)}
                            disabled={selectingUserId !== null}
                            className="w-full flex items-center gap-3 p-3 rounded-xl text-left transition-all"
                            style={{
                                background: "var(--color-canvas)",
                                border: "1px solid var(--border)",
                                opacity: selectingUserId && selectingUserId !== account.userId ? 0.5 : 1,
                            }}
                        >
                            <div
                                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 overflow-hidden"
                                style={{ background: "var(--color-surface-soft)" }}
                            >
                                {account.picture ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={account.picture}
                                        alt=""
                                        referrerPolicy="no-referrer"
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <User size={18} style={{ color: "var(--text-tertiary)" }} />
                                )}
                            </div>
                            <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate" style={{ color: "var(--text-primary)" }}>
                                    {accountDisplayName(account)}
                                </p>
                                <p className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
                                    {account.email}
                                </p>
                            </div>
                            {selectingUserId === account.userId && (
                                <Loader2
                                    size={16}
                                    className="animate-spin shrink-0"
                                    style={{ color: "var(--text-tertiary)" }}
                                />
                            )}
                        </button>
                    ))}
                </div>

                <a
                    href={useAnotherAccountHref}
                    className="w-full flex items-center gap-3 p-3 rounded-xl transition-all"
                    style={{ border: "1px solid var(--border)" }}
                >
                    <div
                        className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-soft)" }}
                    >
                        <User size={18} style={{ color: "var(--text-tertiary)" }} />
                    </div>
                    <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                        Use another account
                    </p>
                </a>
            </div>

            <div className="flex items-center justify-center gap-1.5 mt-4">
                <AuthCoreLogo size="sm" iconOnly />
                <p className="text-center text-xs" style={{ color: "var(--text-tertiary)" }}>
                    Secured by AuthCore · Your credentials are never shared
                </p>
            </div>
        </div>
    );
}

export default function ChooseAccountPage() {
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
                                <Skeleton className="h-4 w-48 mb-3" />
                                <Skeleton className="h-3 w-40" />
                            </div>
                            <div className="space-y-2">
                                <Skeleton className="h-16 w-full rounded-xl" />
                                <Skeleton className="h-16 w-full rounded-xl" />
                            </div>
                        </div>
                    </div>
                </div>
            }
        >
            <ChooseAccountForm />
        </Suspense>
    );
}

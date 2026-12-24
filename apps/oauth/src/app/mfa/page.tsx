"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, ShieldCheck } from "lucide-react";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

function OAuthMfaForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const userId = searchParams.get("user_id") ?? "";
    const challengeToken = searchParams.get("challenge_token") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const logoUri = searchParams.get("logo_uri") ?? "";

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
    // Lets someone who's lost their authenticator device continue with one of the one-time
    // backup codes shown when MFA was first enabled, instead of a TOTP code.
    const [useBackupCode, setUseBackupCode] = useState(false);
    const [backupCode, setBackupCode] = useState("");

    useEffect(() => {
        inputRefs.current[0]?.focus();
    }, []);

    const handleDigitChange = (index: number, value: string) => {
        if (!/^\d*$/.test(value)) return;

        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);
        setDigits(newDigits);

        if (value && index < 5) {
            inputRefs.current[index + 1]?.focus();
        }

        // Auto submit when all 6 filled
        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) handleVerify({ totpCode: code });
        }
    };

    const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
        if (e.key === "Backspace" && !digits[index] && index > 0) {
            inputRefs.current[index - 1]?.focus();
        }
    };

    const handlePaste = (e: React.ClipboardEvent) => {
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (pasted.length === 6) {
            setDigits(pasted.split(""));
            handleVerify({ totpCode: pasted });
        }
    };

    const handleVerify = async (credential: { totpCode?: string; backupCode?: string }) => {
        setLoading(true);
        setError("");

        try {
            const mfaRes = await axios.post(
                `${API_BASE_URL}/users/verify-mfa`,
                { userId, ...credential, sessionId, challengeToken },
                { withCredentials: true } // required to receive the session/access-token cookies, and to send the csrf_token cookie back on this mutating request
            );

            // The acting user is determined server-side from this Bearer token (or the
            // access-token cookie /users/verify-mfa just set) — not from a client-supplied
            // user_id (see docs/security/OAUTH-OIDC-SECURITY-REVIEW.md Finding OAUTH-01).
            const callbackRes = await axios.post(
                `${API_BASE_URL}/oauth/callback`,
                { session_id: sessionId },
                {
                    headers: { Authorization: `Bearer ${mfaRes.data.accessToken}` },
                    withCredentials: true, // required to receive the authcore_sso_session cookie cross-origin
                }
            );

            router.push(callbackRes.data.redirect);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Invalid code. Try again");
            } else {
                setError("Something went wrong");
            }

            setDigits(["", "", "", "", "", ""]);
            setBackupCode("");
            inputRefs.current[0]?.focus();
        } finally {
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
                        <ShieldCheck size={22} style={{ color: "var(--color-ink)" }} />
                    </div>
                </div>

                <div className="text-center mb-6">
                    <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Two-factor authentication
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        {useBackupCode ? (
                            <>
                                Enter one of your saved backup codes to continue to{" "}
                                <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                                    {clientName}
                                </span>
                            </>
                        ) : (
                            <>
                                Enter the 6-digit code from your authenticator app to continue to{" "}
                                <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                                    {clientName}
                                </span>
                            </>
                        )}
                    </p>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                {useBackupCode ? (
                    <div className="mb-6">
                        <input
                            type="text"
                            autoFocus
                            autoCapitalize="off"
                            autoCorrect="off"
                            placeholder="Backup code"
                            value={backupCode}
                            onChange={(e) => setBackupCode(e.target.value.trim())}
                            disabled={loading}
                            className="input-base text-center text-lg font-semibold tracking-widest"
                        />
                    </div>
                ) : (
                    /* OTP Input */
                    <div className="flex gap-2 justify-center mb-6" onPaste={handlePaste}>
                        {digits.map((digit, i) => (
                            <input
                                key={i}
                                ref={(el) => {
                                    inputRefs.current[i] = el;
                                }}
                                type="text"
                                inputMode="numeric"
                                maxLength={1}
                                value={digit}
                                onChange={(e) => handleDigitChange(i, e.target.value)}
                                onKeyDown={(e) => handleKeyDown(i, e)}
                                disabled={loading}
                                className="w-11 h-12 text-center text-lg font-semibold rounded-xl transition-all"
                                style={{
                                    background: "var(--color-canvas)",
                                    border: `1px solid ${digit ? "var(--color-ink)" : "var(--color-hairline)"}`,
                                    color: "var(--text-primary)",
                                    outline: "none",
                                    boxShadow: digit ? "0 0 0 3px var(--accent-glow)" : "none",
                                }}
                            />
                        ))}
                    </div>
                )}

                <button
                    onClick={() =>
                        useBackupCode ? handleVerify({ backupCode }) : handleVerify({ totpCode: digits.join("") })
                    }
                    className="btn-primary flex items-center justify-center gap-2"
                    disabled={loading || (useBackupCode ? backupCode.length === 0 : digits.join("").length !== 6)}
                >
                    {loading && <Loader2 size={14} className="animate-spin" />}
                    {loading ? "Verifying..." : "Verify"}
                </button>
                <button
                    type="button"
                    onClick={() => {
                        setUseBackupCode(!useBackupCode);
                        setError("");
                        setDigits(["", "", "", "", "", ""]);
                        setBackupCode("");
                    }}
                    className="w-full text-center text-xs mt-4"
                    style={{ color: "var(--text-tertiary)" }}
                >
                    {useBackupCode ? "Use your authenticator app instead" : "Use a backup code instead"}
                </button>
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

export default function OAuthMfaPage() {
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
                            <div className="flex gap-2 justify-center mb-6">
                                <Skeleton className="h-12 w-11 rounded-xl" />
                                <Skeleton className="h-12 w-11 rounded-xl" />
                                <Skeleton className="h-12 w-11 rounded-xl" />
                                <Skeleton className="h-12 w-11 rounded-xl" />
                                <Skeleton className="h-12 w-11 rounded-xl" />
                                <Skeleton className="h-12 w-11 rounded-xl" />
                            </div>
                            <Skeleton className="h-10 w-full rounded-md" />
                        </div>
                    </div>
                </div>
            }
        >
            <OAuthMfaForm />
        </Suspense>
    );
}

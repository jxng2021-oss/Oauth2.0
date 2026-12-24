"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, ShieldCheck, KeyRound } from "lucide-react";
import { startAuthentication } from "@simplewebauthn/browser";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

function OAuthSecurityVerifyForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const userId = searchParams.get("user_id") ?? "";
    const feature = (searchParams.get("feature") ?? "mfa") as "mfa" | "passkey";
    const clientName = searchParams.get("client_name") ?? "An application";
    const logoUri = searchParams.get("logo_uri") ?? "";
    const availableMethods = (searchParams.get("available_methods") ?? "").split(",").filter(Boolean);

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    // Passkey is offered whenever the user has one enrolled, regardless of which feature
    // triggered this step — a passkey verification satisfies MFA too (see
    // security-policy.service.ts's passkey-satisfies-MFA rule).
    const hasPasskeyOption = availableMethods.includes("passkey");
    const [mode, setMode] = useState<"passkey" | "totp" | "backup_code">(hasPasskeyOption ? "passkey" : "totp");

    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);

    // ── TOTP / backup code ──
    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    const [backupCode, setBackupCode] = useState("");
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    useEffect(() => {
        if (mode === "totp") inputRefs.current[0]?.focus();
    }, [mode]);

    const handleDigitChange = (index: number, value: string) => {
        if (!/^\d*$/.test(value)) return;

        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);
        setDigits(newDigits);

        if (value && index < 5) inputRefs.current[index + 1]?.focus();

        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) verifyTotp(code);
        }
    };

    const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
        if (e.key === "Backspace" && !digits[index] && index > 0) inputRefs.current[index - 1]?.focus();
    };

    const handlePaste = (e: React.ClipboardEvent) => {
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (pasted.length === 6) {
            setDigits(pasted.split(""));
            verifyTotp(pasted);
        }
    };

    const verifyTotp = async (totpCode: string) => {
        setLoading(true);
        setError("");

        try {
            const res = await axios.post(
                `${API_BASE_URL}/oauth/security/verify/mfa`,
                {
                    session_id: sessionId,
                    user_id: userId,
                    totpCode,
                },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err)
                    ? (err.response?.data?.message ?? "Invalid code. Try again")
                    : "Something went wrong"
            );
            setDigits(["", "", "", "", "", ""]);
            inputRefs.current[0]?.focus();
        } finally {
            setLoading(false);
        }
    };

    const verifyBackupCode = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        try {
            const res = await axios.post(
                `${API_BASE_URL}/oauth/security/verify/mfa`,
                {
                    session_id: sessionId,
                    user_id: userId,
                    backupCode,
                },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err)
                    ? (err.response?.data?.message ?? "Invalid backup code")
                    : "Something went wrong"
            );
        } finally {
            setLoading(false);
        }
    };

    // ── Passkey ──
    const verifyPasskey = async () => {
        setLoading(true);
        setError("");

        try {
            const { data } = await axios.post(
                `${API_BASE_URL}/oauth/security/verify/passkey/start`,
                {
                    session_id: sessionId,
                    user_id: userId,
                },
                { withCredentials: true }
            );

            const response = await startAuthentication({ optionsJSON: data.options });

            const res = await axios.post(
                `${API_BASE_URL}/oauth/security/verify/passkey/confirm`,
                {
                    session_id: sessionId,
                    user_id: userId,
                    stateId: data.stateId,
                    response,
                },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err)
                    ? (err.response?.data?.message ?? "Passkey verification failed")
                    : "Passkey verification was cancelled or failed"
            );
        } finally {
            setLoading(false);
        }
    };

    const canOfferTotp = availableMethods.includes("totp") || feature === "mfa";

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
                        style={{ background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}
                    >
                        {mode === "passkey" ? (
                            <KeyRound size={22} style={{ color: "var(--color-ink)" }} />
                        ) : (
                            <ShieldCheck size={22} style={{ color: "var(--color-ink)" }} />
                        )}
                    </div>
                </div>

                <div className="text-center mb-6">
                    <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        {mode === "passkey"
                            ? "Verify with your passkey"
                            : mode === "backup_code"
                              ? "Enter a backup code"
                              : "Two-factor authentication"}
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        {mode === "passkey" ? (
                            <>
                                Use your device&apos;s fingerprint, face, or screen lock to continue to{" "}
                                <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                                    {clientName}
                                </span>
                            </>
                        ) : mode === "backup_code" ? (
                            "Enter one of your saved backup codes"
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

                {mode === "passkey" && (
                    <>
                        <button
                            onClick={verifyPasskey}
                            className="btn-primary flex items-center justify-center gap-2 mb-3"
                            disabled={loading}
                        >
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Waiting for your device..." : "Continue with passkey"}
                        </button>
                        {canOfferTotp && (
                            <button onClick={() => setMode("totp")} className="btn-ghost w-full" disabled={loading}>
                                Use a code instead
                            </button>
                        )}
                    </>
                )}

                {mode === "totp" && (
                    <>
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
                        <button
                            onClick={() => verifyTotp(digits.join(""))}
                            className="btn-primary flex items-center justify-center gap-2 mb-3"
                            disabled={loading || digits.join("").length !== 6}
                        >
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Verifying..." : "Verify"}
                        </button>
                        <div className="flex items-center justify-center gap-4">
                            {hasPasskeyOption && (
                                <button
                                    onClick={() => setMode("passkey")}
                                    className="text-xs"
                                    style={{ color: "var(--text-secondary)" }}
                                    disabled={loading}
                                >
                                    Use passkey instead
                                </button>
                            )}
                            <button
                                onClick={() => setMode("backup_code")}
                                className="text-xs"
                                style={{ color: "var(--text-secondary)" }}
                                disabled={loading}
                            >
                                Use a backup code
                            </button>
                        </div>
                    </>
                )}

                {mode === "backup_code" && (
                    <form onSubmit={verifyBackupCode}>
                        <input
                            type="text"
                            className="input-base mb-4"
                            placeholder="XXXXXXXXXX"
                            value={backupCode}
                            onChange={(e) => setBackupCode(e.target.value.toUpperCase())}
                            disabled={loading}
                            autoFocus
                        />
                        <button
                            type="submit"
                            className="btn-primary flex items-center justify-center gap-2 mb-3"
                            disabled={loading || !backupCode.trim()}
                        >
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Verifying..." : "Verify"}
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode("totp")}
                            className="btn-ghost w-full"
                            disabled={loading}
                        >
                            Back to authenticator code
                        </button>
                    </form>
                )}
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

export default function OAuthSecurityVerifyPage() {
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
                            <Skeleton className="h-10 w-full rounded-md" />
                        </div>
                    </div>
                </div>
            }
        >
            <OAuthSecurityVerifyForm />
        </Suspense>
    );
}

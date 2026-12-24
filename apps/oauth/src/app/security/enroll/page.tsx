"use client";

import { useState, useRef, useEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Loader2, ShieldCheck, KeyRound, Check, Copy } from "lucide-react";
import { startRegistration } from "@simplewebauthn/browser";
import { AuthCoreLogo } from "@/components/authcore-logo";
import { Skeleton } from "@/components/ui/skeleton";
import { applyAppearance } from "@/lib/appearance";
import axios from "axios";
import { API_BASE_URL } from "@/lib/api-url";

function OAuthSecurityEnrollForm() {
    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const userId = searchParams.get("user_id") ?? "";
    const feature = (searchParams.get("feature") ?? "mfa") as "mfa" | "passkey";
    const clientName = searchParams.get("client_name") ?? "An application";
    const logoUri = searchParams.get("logo_uri") ?? "";

    useEffect(() => {
        applyAppearance(searchParams.get("appearance"));
    }, [searchParams]);

    const [error, setError] = useState("");

    // ── MFA (TOTP) enrollment ──
    const [mfaLoading, setMfaLoading] = useState(feature === "mfa");
    const [qrCode, setQrCode] = useState("");
    const [secret, setSecret] = useState("");
    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    const [confirming, setConfirming] = useState(false);
    const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
    const [pendingRedirect, setPendingRedirect] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

    useEffect(() => {
        if (feature !== "mfa" || !sessionId) return;

        axios
            .post(
                `${API_BASE_URL}/oauth/security/enroll/mfa/start`,
                { session_id: sessionId, user_id: userId },
                { withCredentials: true }
            )
            .then((res) => {
                setQrCode(res.data.qrCode);
                setSecret(res.data.secret);
            })
            .catch((err) => {
                setError(
                    axios.isAxiosError(err)
                        ? (err.response?.data?.message ?? "Something went wrong")
                        : "Something went wrong"
                );
            })
            .finally(() => setMfaLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [feature, sessionId]);

    useEffect(() => {
        if (feature === "mfa" && !mfaLoading && !backupCodes) inputRefs.current[0]?.focus();
    }, [feature, mfaLoading, backupCodes]);

    const handleDigitChange = (index: number, value: string) => {
        if (!/^\d*$/.test(value)) return;

        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);
        setDigits(newDigits);

        if (value && index < 5) inputRefs.current[index + 1]?.focus();

        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) confirmMfa(code);
        }
    };

    const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
        if (e.key === "Backspace" && !digits[index] && index > 0) inputRefs.current[index - 1]?.focus();
    };

    const handlePaste = (e: React.ClipboardEvent) => {
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (pasted.length === 6) {
            setDigits(pasted.split(""));
            confirmMfa(pasted);
        }
    };

    const confirmMfa = async (totpCode: string) => {
        setConfirming(true);
        setError("");

        try {
            const res = await axios.post(
                `${API_BASE_URL}/oauth/security/enroll/mfa/confirm`,
                {
                    session_id: sessionId,
                    user_id: userId,
                    totpCode,
                },
                { withCredentials: true }
            );

            setBackupCodes(res.data.backupCodes);
            setPendingRedirect(res.data.redirect);
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err)
                    ? (err.response?.data?.message ?? "Invalid code. Try again")
                    : "Something went wrong"
            );
            setDigits(["", "", "", "", "", ""]);
            inputRefs.current[0]?.focus();
        } finally {
            setConfirming(false);
        }
    };

    const copySecret = async () => {
        await navigator.clipboard.writeText(secret);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    // ── Passkey enrollment ──
    const [passkeyLoading, setPasskeyLoading] = useState(false);

    const enrollPasskey = async () => {
        setPasskeyLoading(true);
        setError("");

        try {
            const { data: optionsJSON } = await axios.post(
                `${API_BASE_URL}/oauth/security/enroll/passkey/start`,
                {
                    session_id: sessionId,
                    user_id: userId,
                },
                { withCredentials: true }
            );

            const response = await startRegistration({ optionsJSON });

            const res = await axios.post(
                `${API_BASE_URL}/oauth/security/enroll/passkey/confirm`,
                {
                    session_id: sessionId,
                    user_id: userId,
                    response,
                },
                { withCredentials: true }
            );

            router.push(res.data.redirect);
        } catch (err: unknown) {
            setError(
                axios.isAxiosError(err)
                    ? (err.response?.data?.message ?? "Passkey setup failed")
                    : "Passkey setup was cancelled or failed"
            );
        } finally {
            setPasskeyLoading(false);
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

                {backupCodes ? (
                    <>
                        <div className="flex justify-center mb-5">
                            <div
                                className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                style={{
                                    background: "var(--color-surface-soft)",
                                    border: "1px solid var(--color-hairline)",
                                }}
                            >
                                <Check size={22} style={{ color: "var(--color-ink)" }} />
                            </div>
                        </div>
                        <div className="text-center mb-6">
                            <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                                Two-factor authentication enabled
                            </h1>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                Save these backup codes somewhere safe — each one can be used once if you lose access to
                                your authenticator app.
                            </p>
                        </div>
                        <div
                            className="grid grid-cols-2 gap-2 mb-6 p-3 rounded-xl"
                            style={{
                                background: "var(--color-surface-soft)",
                                border: "1px solid var(--color-hairline)",
                            }}
                        >
                            {backupCodes.map((code) => (
                                <code
                                    key={code}
                                    className="text-xs text-center py-1"
                                    style={{ color: "var(--text-primary)" }}
                                >
                                    {code}
                                </code>
                            ))}
                        </div>
                        <button
                            onClick={() => pendingRedirect && router.push(pendingRedirect)}
                            className="btn-primary flex items-center justify-center gap-2"
                        >
                            Continue to {clientName}
                        </button>
                    </>
                ) : feature === "mfa" ? (
                    <>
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
                                Set up two-factor authentication
                            </h1>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                {clientName} requires two-factor authentication. Scan the QR code below with your
                                authenticator app.
                            </p>
                        </div>

                        {error && <div className="error-msg mb-4">{error}</div>}

                        {mfaLoading ? (
                            <div className="flex justify-center mb-6">
                                <Skeleton className="h-40 w-40 rounded-xl" />
                            </div>
                        ) : (
                            <>
                                <div className="flex justify-center mb-4">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={qrCode}
                                        alt="TOTP QR code"
                                        className="w-40 h-40 rounded-xl"
                                        style={{ border: "1px solid var(--color-hairline)" }}
                                    />
                                </div>
                                <div
                                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-6"
                                    style={{
                                        background: "var(--color-surface-soft)",
                                        border: "1px solid var(--color-hairline)",
                                    }}
                                >
                                    <code
                                        className="text-xs flex-1 min-w-0 truncate"
                                        style={{ color: "var(--text-primary)" }}
                                    >
                                        {secret}
                                    </code>
                                    <button
                                        onClick={copySecret}
                                        className="shrink-0"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        {copied ? (
                                            <Check size={13} style={{ color: "var(--color-ink)" }} />
                                        ) : (
                                            <Copy size={13} />
                                        )}
                                    </button>
                                </div>

                                <p className="text-xs text-center mb-3" style={{ color: "var(--text-secondary)" }}>
                                    Enter the 6-digit code from your app
                                </p>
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
                                            disabled={confirming}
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
                                    onClick={() => confirmMfa(digits.join(""))}
                                    className="btn-primary flex items-center justify-center gap-2"
                                    disabled={confirming || digits.join("").length !== 6}
                                >
                                    {confirming && <Loader2 size={14} className="animate-spin" />}
                                    {confirming ? "Verifying..." : "Enable two-factor authentication"}
                                </button>
                            </>
                        )}
                    </>
                ) : (
                    <>
                        <div className="flex justify-center mb-5">
                            <div
                                className="w-12 h-12 rounded-2xl flex items-center justify-center"
                                style={{
                                    background: "var(--color-surface-soft)",
                                    border: "1px solid var(--color-hairline)",
                                }}
                            >
                                <KeyRound size={22} style={{ color: "var(--color-ink)" }} />
                            </div>
                        </div>
                        <div className="text-center mb-6">
                            <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                                Set up a passkey
                            </h1>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                {clientName} requires a passkey. Your device will prompt you to use its fingerprint,
                                face, or screen lock.
                            </p>
                        </div>

                        {error && <div className="error-msg mb-4">{error}</div>}

                        <button
                            onClick={enrollPasskey}
                            className="btn-primary flex items-center justify-center gap-2"
                            disabled={passkeyLoading}
                        >
                            {passkeyLoading && <Loader2 size={14} className="animate-spin" />}
                            {passkeyLoading ? "Waiting for your device..." : "Continue with passkey setup"}
                        </button>
                    </>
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

export default function OAuthSecurityEnrollPage() {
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
            <OAuthSecurityEnrollForm />
        </Suspense>
    );
}

"use client"

import { useState, useEffect, useRef } from "react"
import { ShieldCheck, ShieldOff, Loader2, Monitor, MapPin, AlertCircle, CheckCircle, Mail, Send } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

function Section({ title, description, children }: { title: string, description?: string; children: React.ReactNode }) {

    return (
        <div
        className="rounded-xl p-6 mb-4"
        style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        <div className="mb-5">
            <h2
            className="text-sm font-medium"
            style={{ color: "var(--text-primary)" }}
            >
            {title}
            </h2>
            {description && (
            <p
                className="text-xs mt-1"
                style={{ color: "var(--text-secondary)" }}
            >
                {description}
            </p>
            )}
        </div>
        {children}
        </div>
    );
}

export default function SecurityPage() {

    const { user, refreshUser } = useAuth();
    const api = useApi();

    // Email verification state
    const [sendingVerification, setSendingVerification] = useState(false);
    const [verificationSent, setVerificationSent] = useState(false);
    const [verificationError, setVerificationError] = useState("");

    // MFA setup state
    const [mfaStep, setMfaStep] = useState<"idle" | "setup" | "verify">("idle");
    const [qrCode, setQrCode] = useState("");
    const [secret, setSecret] = useState("");
    const [totpCode, setTotpCode] = useState("");
    const [backupCodes, setBackupCodes] = useState<string[]>([]);
    const [mfaLoading, setMfaLoading] = useState(false);
    const [mfaError, setMfaError] = useState("");

    // Disable MFA state
    const [showDisable, setShowDisable] = useState(false);
    const [disableCode, setDisableCode] = useState("");

    const startMfaSetup = async () => {

        setMfaLoading(true);
        setMfaError("");

        try {

            const res = await api.post<{ qrCode: string; secret: string }>("/users/me/mfa/setup");
            
            setQrCode(res.data.qrCode);
            setSecret(res.data.secret);
            setMfaStep("setup");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setMfaError(err.response?.data?.message ?? "Failed to setup.");
            }
        } finally {
            setMfaLoading(false);
        }
    };

    const verifyAndEnable = async () => {

        setMfaLoading(true);
        setMfaError("");

        try {

            const res = await api.post<{ backupCodes: string[] }>("/users/me/mfa/enable", { totpCode });

            setBackupCodes(res.data.backupCodes);
            setMfaStep("idle");
            await refreshUser();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setMfaError(err.response?.data?.message ?? "Invalid code.");
            }
        } finally {
            setMfaLoading(false);
        }
    };

    const disableMfa = async () => {

        setMfaLoading(true);
        setMfaError("");

        try {

            await api.post("/users/me/mfa/disable", { totpCode: disableCode });
            
            setShowDisable(false);
            setDisableCode("");
            await refreshUser();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setMfaError(err.response?.data?.message ?? "Invalid code/")
            }
        } finally {
            setMfaLoading(false);
        }
    };

    const sendVerificationEmail = async () => {
        setSendingVerification(true);
        setVerificationError("");
        setVerificationSent(false);

        try {
            await api.post("/users/me/send-verification");
            setVerificationSent(true);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setVerificationError(err.response?.data?.message ?? "Failed to send verification email");
            } else {
                setVerificationError("Something went wrong");
            }
        } finally {
            setSendingVerification(false);
        }
    };

    if (!user) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-8 max-w-2xl animate-fade-up">
            <div className="mb-8">
            <h1
                className="text-2xl font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                Security
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Manage your account security settings and authentication methods
            </p>
            </div>

            {/* Email Verification Section */}
            <Section
                title="Email verification"
                description="Verify your email address to secure your account"
            >
                {user.emailVerified ? (
                    <div className="flex items-center gap-3">
                        <div
                            className="w-8 h-8 rounded-lg flex items-center justify-center"
                            style={{ background: "rgba(52,211,153,0.1)" }}
                        >
                            <CheckCircle size={16} style={{ color: "#34d399" }} />
                        </div>
                        <div>
                            <p
                                className="text-sm font-medium"
                                style={{ color: "var(--text-primary)" }}
                            >
                                Email verified
                            </p>
                            <p
                                className="text-xs"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Your email {user.email} has been verified
                            </p>
                        </div>
                    </div>
                ) : (
                    <div>
                        <div className="flex items-center gap-3 mb-4">
                            <div
                                className="w-8 h-8 rounded-lg flex items-center justify-center"
                                style={{ background: "rgba(248,113,113,0.1)" }}
                            >
                                <Mail size={16} style={{ color: "#f87171" }} />
                            </div>
                            <div>
                                <p
                                    className="text-sm font-medium"
                                    style={{ color: "var(--text-primary)" }}
                                >
                                    Email not verified
                                </p>
                                <p
                                    className="text-xs"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    Please verify your email to secure your account
                                </p>
                            </div>
                        </div>

                        {verificationError && (
                            <div className="error-msg mb-3">{verificationError}</div>
                        )}

                        {verificationSent ? (
                            <div
                                className="rounded-xl p-4"
                                style={{
                                    background: "rgba(52,211,153,0.06)",
                                    border: "1px solid rgba(52,211,153,0.15)",
                                }}
                            >
                                <p
                                    className="text-sm font-medium mb-1"
                                    style={{ color: "#34d399" }}
                                >
                                    Verification email sent!
                                </p>
                                <p
                                    className="text-xs"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    Check your inbox at {user.email} and click the verification link.
                                    The link will expire in 1 hour.
                                </p>
                            </div>
                        ) : (
                            <button
                                onClick={sendVerificationEmail}
                                disabled={sendingVerification}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors hover:cursor-pointer"
                                style={{
                                    background: "rgba(99,102,241,0.1)",
                                    border: "1px solid rgba(99,102,241,0.2)",
                                    color: "var(--accent)",
                                }}
                            >
                                {sendingVerification && <Loader2 size={13} className="animate-spin" />}
                                <Send size={13} />
                                Send verification email
                            </button>
                        )}
                    </div>
                )}
            </Section>

            {/* MFA Section */}
            <Section
            title="Two-factor authentication"
            description="Add an extra layer of security to your account"
            >
            {backupCodes.length > 0 && (
                <div
                className="rounded-xl p-4 mb-5"
                style={{
                    background: "rgba(52,211,153,0.06)",
                    border: "1px solid rgba(52,211,153,0.15)",
                }}
                >
                <p
                    className="text-sm font-medium mb-2"
                    style={{ color: "#34d399" }}
                >
                    MFA enabled — save your backup codes
                </p>
                <p
                    className="text-xs mb-3"
                    style={{ color: "var(--text-secondary)" }}
                >
                    Store these somewhere safe. Each code can only be used once.
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                    {backupCodes.map((code) => (
                    <code
                        key={code}
                        className="text-xs px-3 py-1.5 rounded-lg text-center"
                        style={{
                        background: "rgba(255,255,255,0.05)",
                        color: "var(--text-primary)",
                        fontFamily: "monospace",
                        }}
                    >
                        {code}
                    </code>
                    ))}
                </div>
                <button
                    onClick={() => setBackupCodes([])}
                    className="text-xs mt-3"
                    style={{ color: "var(--text-tertiary)" }}
                >
                    I&apos;ve saved these codes
                </button>
                </div>
            )}

            {user.mfaEnabled ? (
                <div>
                <div className="flex items-center gap-3 mb-4">
                    <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "rgba(52,211,153,0.1)" }}
                    >
                    <ShieldCheck size={16} style={{ color: "#34d399" }} />
                    </div>
                    <div>
                    <p
                        className="text-sm font-medium"
                        style={{ color: "var(--text-primary)" }}
                    >
                        Authenticator app enabled
                    </p>
                    <p
                        className="text-xs"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        Your account is protected with TOTP
                    </p>
                    </div>
                </div>

                {showDisable ? (
                    <div className="space-y-3">
                    {mfaError && (
                        <div className="error-msg">{mfaError}</div>
                    )}
                    <input
                        type="text"
                        className="input-base"
                        placeholder="Enter 6-digit code to confirm"
                        value={disableCode}
                        onChange={(e) => setDisableCode(e.target.value)}
                        maxLength={6}
                        autoFocus
                    />
                    <div className="flex gap-2">
                        <button
                        onClick={disableMfa}
                        disabled={mfaLoading || disableCode.length !== 6}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                        style={{
                            background: "rgba(248,113,113,0.1)",
                            border: "1px solid rgba(248,113,113,0.2)",
                            color: "#f87171",
                        }}
                        >
                        {mfaLoading && (
                            <Loader2 size={13} className="animate-spin" />
                        )}
                        Disable MFA
                        </button>
                        <button
                        onClick={() => {
                            setShowDisable(false);
                            setDisableCode("");
                            setMfaError("");
                        }}
                        className="px-4 py-2 rounded-lg text-sm"
                        style={{ color: "var(--text-secondary)" }}
                        >
                        Cancel
                        </button>
                    </div>
                    </div>
                ) : (
                    <button
                    onClick={() => setShowDisable(true)}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                    style={{
                        border: "1px solid rgba(255,255,255,0.08)",
                        color: "var(--text-secondary)",
                    }}
                    >
                    <ShieldOff size={14} />
                    Disable two-factor authentication
                    </button>
                )}
                </div>
            ) : mfaStep === "idle" ? (
                <div>
                <div className="flex items-center gap-3 mb-4">
                    <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: "rgba(248,113,113,0.1)" }}
                    >
                    <AlertCircle size={16} style={{ color: "#f87171" }} />
                    </div>
                    <div>
                    <p
                        className="text-sm font-medium"
                        style={{ color: "var(--text-primary)" }}
                    >
                        Not enabled
                    </p>
                    <p
                        className="text-xs"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        We recommend protecting your account with MFA
                    </p>
                    </div>
                </div>
                {mfaError && (
                    <div className="error-msg mb-3">{mfaError}</div>
                )}
                <button
                    onClick={startMfaSetup}
                    disabled={mfaLoading}
                    className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                    style={{
                    background: "rgba(99,102,241,0.1)",
                    border: "1px solid rgba(99,102,241,0.2)",
                    color: "var(--accent)",
                    }}
                >
                    {mfaLoading && <Loader2 size={13} className="animate-spin" />}
                    Set up authenticator app
                </button>
                </div>
            ) : mfaStep === "setup" ? (
                <div className="space-y-4">
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    Scan this QR code with your authenticator app (Google
                    Authenticator, Authy, etc.)
                </p>
                {qrCode && (
                    <div
                    className="inline-block p-3 rounded-xl"
                    style={{ background: "white" }}
                    >
                    <img src={qrCode} alt="MFA QR Code" className="w-40 h-40" />
                    </div>
                )}
                <div>
                    <p
                    className="text-xs mb-1.5"
                    style={{ color: "var(--text-tertiary)" }}
                    >
                    Or enter this key manually
                    </p>
                    <code
                    className="text-xs px-3 py-2 rounded-lg block"
                    style={{
                        background: "rgba(255,255,255,0.05)",
                        color: "var(--text-secondary)",
                        fontFamily: "monospace",
                        letterSpacing: "0.1em",
                    }}
                    >
                    {secret}
                    </code>
                </div>
                <button
                    onClick={() => setMfaStep("verify")}
                    className="btn-primary"
                >
                    I&apos;ve scanned the code
                </button>
                </div>
            ) : (
                <div className="space-y-3">
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    Enter the 6-digit code from your authenticator app to confirm
                </p>
                {mfaError && <div className="error-msg">{mfaError}</div>}
                <input
                    type="text"
                    className="input-base"
                    placeholder="000000"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    maxLength={6}
                    autoFocus
                />
                <div className="flex gap-2">
                    <button
                    onClick={verifyAndEnable}
                    disabled={mfaLoading || totpCode.length !== 6}
                    className="btn-primary flex items-center justify-center gap-2"
                    style={{ width: "auto", padding: "10px 20px" }}
                    >
                    {mfaLoading && (
                        <Loader2 size={13} className="animate-spin" />
                    )}
                    Enable MFA
                    </button>
                    <button
                    onClick={() => {
                        setMfaStep("idle");
                        setTotpCode("");
                        setMfaError("");
                    }}
                    className="px-4 py-2 rounded-lg text-sm"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Cancel
                    </button>
                </div>
                </div>
            )}
            </Section>
        </div>
        </AuthGuard>
    );
}
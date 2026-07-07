"use client"

import { useState } from "react"
import { ShieldCheck, ShieldOff, Loader2, AlertCircle, CheckCircle, Mail, Send, Eye, EyeOff, Check, Fingerprint } from "lucide-react"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"
import { Section } from "./settings-ui"

export function SecurityTab() {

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

    // Change password state
    const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
    const [show, setShow] = useState({ current: false, new: false, confirm: false });
    const [pwLoading, setPwLoading] = useState(false);
    const [pwError, setPwError] = useState("");
    const [pwSuccess, setPwSuccess] = useState(false);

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
                setMfaError(err.response?.data?.message ?? "Invalid code/");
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

    const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handlePasswordSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (form.newPassword !== form.confirmPassword) {
            setPwError("New passwords do not match");
            return;
        }

        if (form.newPassword.length < 0) {
            setPwError("Password must be at least 8 characters.");
            return;
        }

        setPwLoading(true);
        setPwError("");

        try {
            await api.post("/users/me/change-password", {
                currentPassword: form.currentPassword,
                newPassword: form.newPassword,
            });

            setPwSuccess(true);
            setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
            setTimeout(() => setPwSuccess(false), 3000);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setPwError(err.response?.data?.message ?? "Failed to change password.");
            }
        } finally {
            setPwLoading(false);
        }
    };

    if (!user) return null;

    return (
        <div>
            {/* Sign-in information */}
            <Section title="Sign-in information">
                <div className="flex items-center justify-between py-3" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                    <div>
                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>Email address</p>
                        <p className="text-sm" style={{ color: "var(--text-primary)" }}>{user.email}</p>
                    </div>
                    <span className={`badge-pill ${user.emailVerified ? "badge-green" : "badge-red"}`}>
                        {user.emailVerified ? "Verified" : "Unverified"}
                    </span>
                </div>
                <div className="flex items-center justify-between py-3">
                    <div>
                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>Username</p>
                        <p className="text-sm" style={{ color: "var(--text-primary)" }}>@{user.username}</p>
                    </div>
                </div>
            </Section>

            {/* Email verification */}
            <Section title="Email verification" description="Verify your email address to secure your account">
                {user.emailVerified ? (
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--color-success-bg)" }}>
                            <CheckCircle size={16} style={{ color: "var(--color-success)" }} />
                        </div>
                        <div>
                            <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>Email verified</p>
                            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Your email {user.email} has been verified</p>
                        </div>
                    </div>
                ) : (
                    <div>
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--color-error-bg)" }}>
                                <Mail size={16} style={{ color: "var(--color-error)" }} />
                            </div>
                            <div>
                                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>Email not verified</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Please verify your email to secure your account</p>
                            </div>
                        </div>

                        {verificationError && <div className="error-msg mb-3">{verificationError}</div>}

                        {verificationSent ? (
                            <div className="rounded-xl p-4" style={{ background: "var(--color-success-bg)", border: "1px solid #a7f3d0" }}>
                                <p className="text-sm font-medium mb-1" style={{ color: "var(--color-success)" }}>Verification email sent!</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Check your inbox at {user.email} and click the verification link. The link will expire in 1 hour.
                                </p>
                            </div>
                        ) : (
                            <button
                                onClick={sendVerificationEmail}
                                disabled={sendingVerification}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors hover:cursor-pointer"
                                style={{ background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)", color: "var(--accent)" }}
                            >
                                {sendingVerification && <Loader2 size={13} className="animate-spin" />}
                                <Send size={13} />
                                Send verification email
                            </button>
                        )}
                    </div>
                )}
            </Section>

            {/* Two-factor authentication + recovery codes */}
            <Section title="Two-factor authentication" description="Add an extra layer of security to your account">
                {backupCodes.length > 0 && (
                    <div className="rounded-xl p-4 mb-5" style={{ background: "var(--color-success-bg)", border: "1px solid #a7f3d0" }}>
                        <p className="text-sm font-medium mb-2" style={{ color: "var(--color-success)" }}>MFA enabled — save your recovery codes</p>
                        <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                            Store these somewhere safe. Each code can only be used once.
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                            {backupCodes.map((code) => (
                                <code
                                    key={code}
                                    className="text-xs px-3 py-1.5 rounded-lg text-center"
                                    style={{ background: "var(--color-canvas)", border: "1px solid var(--color-hairline)", color: "var(--text-primary)", fontFamily: "monospace" }}
                                >
                                    {code}
                                </code>
                            ))}
                        </div>
                        <button onClick={() => setBackupCodes([])} className="text-xs mt-3" style={{ color: "var(--text-tertiary)" }}>
                            I&apos;ve saved these codes
                        </button>
                    </div>
                )}

                {user.mfaEnabled ? (
                    <div>
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--color-success-bg)" }}>
                                <ShieldCheck size={16} style={{ color: "var(--color-success)" }} />
                            </div>
                            <div>
                                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>Authenticator app enabled</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Your account is protected with TOTP</p>
                            </div>
                        </div>

                        {showDisable ? (
                            <div className="space-y-3">
                                {mfaError && <div className="error-msg">{mfaError}</div>}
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
                                        style={{ background: "var(--color-error-bg)", border: "1px solid #fecaca", color: "var(--color-error)" }}
                                    >
                                        {mfaLoading && <Loader2 size={13} className="animate-spin" />}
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
                                style={{ border: "1px solid var(--color-hairline)", color: "var(--text-secondary)" }}
                            >
                                <ShieldOff size={14} />
                                Disable two-factor authentication
                            </button>
                        )}
                    </div>
                ) : mfaStep === "idle" ? (
                    <div>
                        <div className="flex items-center gap-3 mb-4">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--color-error-bg)" }}>
                                <AlertCircle size={16} style={{ color: "var(--color-error)" }} />
                            </div>
                            <div>
                                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>Not enabled</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>We recommend protecting your account with MFA</p>
                            </div>
                        </div>
                        {mfaError && <div className="error-msg mb-3">{mfaError}</div>}
                        <button
                            onClick={startMfaSetup}
                            disabled={mfaLoading}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                            style={{ background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)", color: "var(--accent)" }}
                        >
                            {mfaLoading && <Loader2 size={13} className="animate-spin" />}
                            Set up authenticator app
                        </button>
                    </div>
                ) : mfaStep === "setup" ? (
                    <div className="space-y-4">
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                            Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.)
                        </p>
                        {qrCode && (
                            <div className="inline-block p-3 rounded-xl" style={{ background: "var(--color-canvas)", border: "1px solid var(--color-hairline)" }}>
                                <img src={qrCode} alt="MFA QR Code" className="w-40 h-40" />
                            </div>
                        )}
                        <div>
                            <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>Or enter this key manually</p>
                            <code
                                className="text-xs px-3 py-2 rounded-lg block"
                                style={{ background: "var(--color-surface-card)", color: "var(--text-secondary)", fontFamily: "monospace", letterSpacing: "0.1em" }}
                            >
                                {secret}
                            </code>
                        </div>
                        <button onClick={() => setMfaStep("verify")} className="btn-primary" style={{ width: "auto" }}>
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
                                {mfaLoading && <Loader2 size={13} className="animate-spin" />}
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

            {/* Change password */}
            <Section title="Change password" description="Use a strong password you don't use anywhere else">
                {pwError && <div className="error-msg mb-4">{pwError}</div>}
                {pwSuccess && (
                    <div className="success-msg mb-4 flex items-center gap-2">
                        <Check size={14} />
                        Password changed successfully
                    </div>
                )}
                <form onSubmit={handlePasswordSubmit} className="space-y-3">
                    {(
                        [
                            { name: "currentPassword", label: "Current password", key: "current" as const },
                            { name: "newPassword", label: "New password", key: "new" as const },
                            { name: "confirmPassword", label: "Confirm new password", key: "confirm" as const },
                        ] as const
                    ).map(({ name, label, key }) => (
                        <div key={name}>
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                                {label}
                            </label>
                            <div className="relative">
                                <input
                                    type={show[key] ? "text" : "password"}
                                    name={name}
                                    className="input-base pr-10"
                                    placeholder="••••••••"
                                    value={form[name]}
                                    onChange={handlePasswordChange}
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShow((prev) => ({ ...prev, [key]: !prev[key] }))}
                                    className="absolute right-3 top-1/2 -translate-y-1/2"
                                    style={{ color: "var(--text-tertiary)" }}
                                >
                                    {show[key] ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                        </div>
                    ))}
                    <div className="pt-1">
                        <button
                            type="submit"
                            disabled={pwLoading}
                            className="btn-primary flex items-center justify-center gap-2"
                            style={{ width: "auto", padding: "10px 24px" }}
                        >
                            {pwLoading && <Loader2 size={13} className="animate-spin" />}
                            Update password
                        </button>
                    </div>
                </form>
            </Section>

            {/* Passkeys (future) */}
            <Section title="Passkeys" description="Sign in without a password using your device's built-in security">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "var(--color-surface-card)" }}>
                        <Fingerprint size={16} style={{ color: "var(--text-tertiary)" }} />
                    </div>
                    <div>
                        <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>Coming soon</p>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Passkey support is planned for a future release</p>
                    </div>
                </div>
            </Section>
        </div>
    );
}

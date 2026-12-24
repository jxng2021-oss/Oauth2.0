"use client";

import { useState, useEffect, useCallback } from "react";
import {
    ShieldCheck,
    ShieldOff,
    Loader2,
    AlertCircle,
    CheckCircle,
    Mail,
    Send,
    Eye,
    EyeOff,
    Check,
    Fingerprint,
    Trash2,
    Plus,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";
import { Section } from "./settings-ui";
import { listPasskeys, registerPasskey, removePasskey, type PasskeyInfo } from "@/lib/passkey";

export function SecurityTab() {
    const { user, refreshUser } = useAuth();
    const api = useApi();

    // Email verification state
    const [sendingVerification, setSendingVerification] = useState(false);
    const [verificationSent, setVerificationSent] = useState(false);
    const [verificationError, setVerificationError] = useState("");

    // MFA setup state
    const [mfaStep, setMfaStep] = useState<"idle" | "email-otp" | "setup" | "verify">("idle");
    const [mfaOtpCode, setMfaOtpCode] = useState("");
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

    // Passkeys
    const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
    const [passkeysLoading, setPasskeysLoading] = useState(true);
    const [confirmingOverride, setConfirmingOverride] = useState(false);
    const [addingPasskey, setAddingPasskey] = useState(false);
    const [newPasskeyName, setNewPasskeyName] = useState("");
    const [passkeyBusy, setPasskeyBusy] = useState(false);
    const [passkeyError, setPasskeyError] = useState("");
    const [removingId, setRemovingId] = useState<string | null>(null);
    const [passkeyVerifying, setPasskeyVerifying] = useState(false);
    const [passkeyOtpCode, setPasskeyOtpCode] = useState("");

    // Passkey removal step-up (Finding PASSKEY-03 / Ticket SEC-035) — removal requires the
    // same email-OTP step-up as registration, since it's an MFA-equivalent-stripping action.
    const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
    const [removeVerifying, setRemoveVerifying] = useState(false);
    const [removeOtpCode, setRemoveOtpCode] = useState("");
    const [removeBusy, setRemoveBusy] = useState(false);
    const [removeError, setRemoveError] = useState("");

    const loadPasskeys = useCallback(async () => {
        try {
            const data = await listPasskeys(api);
            setPasskeys(data);
        } catch {
            // no-op — section just shows empty
        } finally {
            setPasskeysLoading(false);
        }
    }, [api]);

    useEffect(() => {
        loadPasskeys();
    }, [loadPasskeys]);

    const submitNewPasskey = async () => {
        setPasskeyBusy(true);
        setPasskeyError("");
        try {
            await registerPasskey(api, newPasskeyName.trim() || undefined);
            setAddingPasskey(false);
            setNewPasskeyName("");
            await loadPasskeys();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setPasskeyError(err.response?.data?.message ?? "Failed to add passkey");
            } else if (err instanceof Error) {
                setPasskeyError(err.message || "Failed to add passkey");
            } else {
                setPasskeyError("Failed to add passkey");
            }
        } finally {
            setPasskeyBusy(false);
        }
    };

    // Emails a 6-digit code and shows the entry step — shared shape for both the MFA and
    // passkey "+" buttons, just targeting a different action/error-state pair.
    const requestSecurityCode = async (
        action: "mfa_enable" | "passkey_register" | "passkey_remove",
        onSent: () => void,
        setBusy: (v: boolean) => void,
        setError: (v: string) => void
    ) => {
        setBusy(true);
        setError("");
        try {
            await api.post("/users/me/security-verification/request", { action });
            onSent();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to send verification code");
            }
        } finally {
            setBusy(false);
        }
    };

    // Only registered passkeys already override the TOTP step at login — warn before adding
    // the first one if the account currently has MFA (authenticator app) enabled.
    const startAddPasskey = () => {
        if (user?.mfaEnabled && passkeys.length === 0) {
            setConfirmingOverride(true);
        } else {
            requestSecurityCode("passkey_register", () => setPasskeyVerifying(true), setPasskeyBusy, setPasskeyError);
        }
    };

    const confirmPasskeyOtp = async () => {
        setPasskeyBusy(true);
        setPasskeyError("");
        try {
            await api.post("/users/me/security-verification/confirm", {
                action: "passkey_register",
                code: passkeyOtpCode,
            });
            setPasskeyVerifying(false);
            setPasskeyOtpCode("");
            setAddingPasskey(true);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setPasskeyError(err.response?.data?.message ?? "Invalid code");
            }
        } finally {
            setPasskeyBusy(false);
        }
    };

    // Starts the step-up flow instead of removing directly — the backend now requires a
    // consumed "passkey_remove" verification before it will accept the delete (SEC-035).
    const startRemovePasskey = (id: string) => {
        setPendingRemoveId(id);
        setRemoveError("");
        requestSecurityCode("passkey_remove", () => setRemoveVerifying(true), setRemoveBusy, setRemoveError);
    };

    const confirmRemoveOtp = async () => {
        if (!pendingRemoveId) return;
        setRemoveBusy(true);
        setRemoveError("");
        try {
            await api.post("/users/me/security-verification/confirm", {
                action: "passkey_remove",
                code: removeOtpCode,
            });
            setRemovingId(pendingRemoveId);
            await removePasskey(api, pendingRemoveId);
            setPasskeys((prev) => prev.filter((p) => p.id !== pendingRemoveId));
            setRemoveVerifying(false);
            setRemoveOtpCode("");
            setPendingRemoveId(null);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setRemoveError(err.response?.data?.message ?? "Invalid code");
            }
        } finally {
            setRemovingId(null);
            setRemoveBusy(false);
        }
    };

    const startMfaSetup = () => {
        requestSecurityCode("mfa_enable", () => setMfaStep("email-otp"), setMfaLoading, setMfaError);
    };

    const confirmMfaOtp = async () => {
        setMfaLoading(true);
        setMfaError("");
        try {
            await api.post("/users/me/security-verification/confirm", { action: "mfa_enable", code: mfaOtpCode });
            const res = await api.post<{ qrCode: string; secret: string }>("/users/me/mfa/setup");
            setQrCode(res.data.qrCode);
            setSecret(res.data.secret);
            setMfaOtpCode("");
            setMfaStep("setup");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setMfaError(err.response?.data?.message ?? "Invalid code");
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
                <div
                    className="flex items-center justify-between py-3"
                    style={{ borderBottom: "1px solid var(--color-hairline)" }}
                >
                    <div>
                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                            Email address
                        </p>
                        <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                            {user.email}
                        </p>
                    </div>
                    <span className={`badge-pill ${user.emailVerified ? "badge-green" : "badge-red"}`}>
                        {user.emailVerified ? "Verified" : "Unverified"}
                    </span>
                </div>
                <div className="flex items-center justify-between py-3">
                    <div>
                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                            Username
                        </p>
                        <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                            @{user.username}
                        </p>
                    </div>
                </div>
            </Section>

            {/* Email verification */}
            <Section title="Email verification" description="Verify your email address to secure your account">
                {user.emailVerified ? (
                    <div className="flex items-center gap-3">
                        <div
                            className="w-8 h-8 rounded-lg flex items-center justify-center"
                            style={{ background: "var(--color-success-bg)" }}
                        >
                            <CheckCircle size={16} style={{ color: "var(--color-success)" }} />
                        </div>
                        <div>
                            <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                Email verified
                            </p>
                            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                Your email {user.email} has been verified
                            </p>
                        </div>
                    </div>
                ) : (
                    <div>
                        <div className="flex items-center gap-3 mb-4">
                            <div
                                className="w-8 h-8 rounded-lg flex items-center justify-center"
                                style={{ background: "var(--color-error-bg)" }}
                            >
                                <Mail size={16} style={{ color: "var(--color-error)" }} />
                            </div>
                            <div>
                                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                    Email not verified
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Please verify your email to secure your account
                                </p>
                            </div>
                        </div>

                        {verificationError && <div className="error-msg mb-3">{verificationError}</div>}

                        {verificationSent ? (
                            <div
                                className="rounded-xl p-4"
                                style={{ background: "var(--color-success-bg)", border: "1px solid #a7f3d0" }}
                            >
                                <p className="text-sm font-medium mb-1" style={{ color: "var(--color-success)" }}>
                                    Verification email sent!
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Check your inbox at {user.email} and click the verification link. The link will
                                    expire in 1 hour.
                                </p>
                            </div>
                        ) : (
                            <button
                                onClick={sendVerificationEmail}
                                disabled={sendingVerification}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors hover:cursor-pointer"
                                style={{
                                    background: "var(--color-surface-card)",
                                    border: "1px solid var(--color-hairline)",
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

            {/* Two-factor authentication + recovery codes */}
            <Section title="Two-factor authentication" description="Add an extra layer of security to your account">
                {backupCodes.length > 0 && (
                    <div
                        className="rounded-xl p-4 mb-5"
                        style={{ background: "var(--color-success-bg)", border: "1px solid #a7f3d0" }}
                    >
                        <p className="text-sm font-medium mb-2" style={{ color: "var(--color-success)" }}>
                            MFA enabled — save your recovery codes
                        </p>
                        <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                            Store these somewhere safe. Each code can only be used once.
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                            {backupCodes.map((code) => (
                                <code
                                    key={code}
                                    className="text-xs px-3 py-1.5 rounded-lg text-center"
                                    style={{
                                        background: "var(--color-canvas)",
                                        border: "1px solid var(--color-hairline)",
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
                                style={{ background: "var(--color-success-bg)" }}
                            >
                                <ShieldCheck size={16} style={{ color: "var(--color-success)" }} />
                            </div>
                            <div>
                                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                    Authenticator app enabled
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Your account is protected with TOTP
                                </p>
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
                                        style={{
                                            background: "var(--color-error-bg)",
                                            border: "1px solid #fecaca",
                                            color: "var(--color-error)",
                                        }}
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
                            <div
                                className="w-8 h-8 rounded-lg flex items-center justify-center"
                                style={{ background: "var(--color-error-bg)" }}
                            >
                                <AlertCircle size={16} style={{ color: "var(--color-error)" }} />
                            </div>
                            <div>
                                <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                    Not enabled
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    We recommend protecting your account with MFA
                                </p>
                            </div>
                        </div>
                        {mfaError && <div className="error-msg mb-3">{mfaError}</div>}
                        <button
                            onClick={startMfaSetup}
                            disabled={mfaLoading}
                            className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                            style={{
                                background: "var(--color-surface-card)",
                                border: "1px solid var(--color-hairline)",
                                color: "var(--accent)",
                            }}
                        >
                            {mfaLoading && <Loader2 size={13} className="animate-spin" />}
                            Set up authenticator app
                        </button>
                    </div>
                ) : mfaStep === "email-otp" ? (
                    <div className="space-y-3">
                        <div className="flex items-center gap-3 mb-1">
                            <div
                                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                style={{ background: "var(--color-surface-card)" }}
                            >
                                <Mail size={16} style={{ color: "var(--accent)" }} />
                            </div>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                We&apos;ve emailed a 6-digit code to {user.email}. Enter it below to continue — it
                                expires in 10 minutes.
                            </p>
                        </div>
                        {mfaError && <div className="error-msg">{mfaError}</div>}
                        <input
                            type="text"
                            className="input-base"
                            placeholder="000000"
                            value={mfaOtpCode}
                            onChange={(e) => setMfaOtpCode(e.target.value)}
                            maxLength={6}
                            autoFocus
                        />
                        <div className="flex items-center gap-2">
                            <button
                                onClick={confirmMfaOtp}
                                disabled={mfaLoading || mfaOtpCode.length !== 6}
                                className="btn-primary flex items-center justify-center gap-2"
                                style={{ width: "auto", padding: "10px 20px" }}
                            >
                                {mfaLoading && <Loader2 size={13} className="animate-spin" />}
                                Continue
                            </button>
                            <button
                                onClick={startMfaSetup}
                                disabled={mfaLoading}
                                className="px-3 py-2 rounded-lg text-xs"
                                style={{ color: "var(--text-tertiary)" }}
                            >
                                Resend code
                            </button>
                            <button
                                onClick={() => {
                                    setMfaStep("idle");
                                    setMfaOtpCode("");
                                    setMfaError("");
                                }}
                                className="px-2 py-2 rounded-lg text-sm"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                ) : mfaStep === "setup" ? (
                    <div className="space-y-4">
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                            Scan this QR code with your authenticator app (Google Authenticator, Authy, etc.)
                        </p>
                        {qrCode && (
                            <div
                                className="inline-block p-3 rounded-xl"
                                style={{ background: "var(--color-canvas)", border: "1px solid var(--color-hairline)" }}
                            >
                                <img src={qrCode} alt="MFA QR Code" className="w-40 h-40" />
                            </div>
                        )}
                        <div>
                            <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                                Or enter this key manually
                            </p>
                            <code
                                className="text-xs px-3 py-2 rounded-lg block"
                                style={{
                                    background: "var(--color-surface-card)",
                                    color: "var(--text-secondary)",
                                    fontFamily: "monospace",
                                    letterSpacing: "0.1em",
                                }}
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
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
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

            {/* Passkeys */}
            <Section title="Passkeys" description="Sign in without a password using your device's built-in security">
                {passkeyError && <div className="error-msg mb-3">{passkeyError}</div>}

                {passkeysLoading ? (
                    <div className="flex items-center gap-2 text-xs" style={{ color: "var(--text-tertiary)" }}>
                        <Loader2 size={13} className="animate-spin" />
                        Loading passkeys…
                    </div>
                ) : (
                    <>
                        {passkeys.length > 0 && (
                            <div className="space-y-2 mb-4">
                                {passkeys.map((pk) => (
                                    <div
                                        key={pk.id}
                                        className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg"
                                        style={{ border: "1px solid var(--color-hairline)" }}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div
                                                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                                style={{ background: "var(--color-success-bg)" }}
                                            >
                                                <Fingerprint size={15} style={{ color: "var(--color-success)" }} />
                                            </div>
                                            <div className="min-w-0">
                                                <p
                                                    className="text-sm font-medium truncate"
                                                    style={{ color: "var(--text-primary)" }}
                                                >
                                                    {pk.name}
                                                </p>
                                                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                    Added {new Date(pk.createdAt).toLocaleDateString()}
                                                    {pk.lastUsedAt &&
                                                        ` · Last used ${new Date(pk.lastUsedAt).toLocaleDateString()}`}
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => startRemovePasskey(pk.id)}
                                            disabled={removingId === pk.id || removeBusy}
                                            className="shrink-0 p-1.5 rounded-md"
                                            style={{ color: "var(--text-tertiary)" }}
                                            title="Remove passkey"
                                        >
                                            {removingId === pk.id ? (
                                                <Loader2 size={14} className="animate-spin" />
                                            ) : (
                                                <Trash2 size={14} />
                                            )}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {removeVerifying ? (
                            <div className="space-y-3">
                                <div className="flex items-center gap-3 mb-1">
                                    <div
                                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                        style={{ background: "var(--color-surface-card)" }}
                                    >
                                        <Mail size={16} style={{ color: "var(--accent)" }} />
                                    </div>
                                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                        We&apos;ve emailed a 6-digit code to {user.email} to confirm removing this
                                        passkey. Enter it below — it expires in 10 minutes.
                                    </p>
                                </div>
                                {removeError && <div className="error-msg">{removeError}</div>}
                                <input
                                    type="text"
                                    className="input-base"
                                    placeholder="000000"
                                    value={removeOtpCode}
                                    onChange={(e) => setRemoveOtpCode(e.target.value)}
                                    maxLength={6}
                                    autoFocus
                                />
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={confirmRemoveOtp}
                                        disabled={removeBusy || removeOtpCode.length !== 6}
                                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                                        style={{
                                            background: "var(--color-error-bg)",
                                            border: "1px solid #fecaca",
                                            color: "var(--color-error)",
                                        }}
                                    >
                                        {removeBusy && <Loader2 size={13} className="animate-spin" />}
                                        Remove passkey
                                    </button>
                                    <button
                                        onClick={() => pendingRemoveId && startRemovePasskey(pendingRemoveId)}
                                        disabled={removeBusy}
                                        className="px-3 py-2 rounded-lg text-xs"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        Resend code
                                    </button>
                                    <button
                                        onClick={() => {
                                            setRemoveVerifying(false);
                                            setRemoveOtpCode("");
                                            setRemoveError("");
                                            setPendingRemoveId(null);
                                        }}
                                        className="px-2 py-2 rounded-lg text-sm"
                                        style={{ color: "var(--text-secondary)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : confirmingOverride ? (
                            <div
                                className="rounded-xl p-4"
                                style={{ background: "var(--color-error-bg)", border: "1px solid var(--color-error)" }}
                            >
                                <p className="text-sm font-medium mb-1" style={{ color: "var(--color-error)" }}>
                                    This will override your authenticator app
                                </p>
                                <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                                    By adding this passkey, you&apos;ll sign in with it instead of a 6-digit code from
                                    your authenticator app. Are you sure?
                                </p>
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => {
                                            setConfirmingOverride(false);
                                            requestSecurityCode(
                                                "passkey_register",
                                                () => setPasskeyVerifying(true),
                                                setPasskeyBusy,
                                                setPasskeyError
                                            );
                                        }}
                                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                                        style={{
                                            background: "var(--color-error-bg)",
                                            border: "1px solid var(--color-error)",
                                            color: "var(--color-error)",
                                        }}
                                    >
                                        Yes, override MFA
                                    </button>
                                    <button
                                        onClick={() => setConfirmingOverride(false)}
                                        className="px-4 py-2 rounded-lg text-sm"
                                        style={{ color: "var(--text-secondary)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : passkeyVerifying ? (
                            <div className="space-y-3">
                                <div className="flex items-center gap-3 mb-1">
                                    <div
                                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                                        style={{ background: "var(--color-surface-card)" }}
                                    >
                                        <Mail size={16} style={{ color: "var(--accent)" }} />
                                    </div>
                                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                        We&apos;ve emailed a 6-digit code to {user.email}. Enter it below to continue —
                                        it expires in 10 minutes.
                                    </p>
                                </div>
                                <input
                                    type="text"
                                    className="input-base"
                                    placeholder="000000"
                                    value={passkeyOtpCode}
                                    onChange={(e) => setPasskeyOtpCode(e.target.value)}
                                    maxLength={6}
                                    autoFocus
                                />
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={confirmPasskeyOtp}
                                        disabled={passkeyBusy || passkeyOtpCode.length !== 6}
                                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                                        style={{
                                            background: "var(--color-surface-card)",
                                            border: "1px solid var(--color-hairline)",
                                            color: "var(--accent)",
                                        }}
                                    >
                                        {passkeyBusy && <Loader2 size={13} className="animate-spin" />}
                                        Continue
                                    </button>
                                    <button
                                        onClick={() =>
                                            requestSecurityCode(
                                                "passkey_register",
                                                () => setPasskeyVerifying(true),
                                                setPasskeyBusy,
                                                setPasskeyError
                                            )
                                        }
                                        disabled={passkeyBusy}
                                        className="px-3 py-2 rounded-lg text-xs"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        Resend code
                                    </button>
                                    <button
                                        onClick={() => {
                                            setPasskeyVerifying(false);
                                            setPasskeyOtpCode("");
                                            setPasskeyError("");
                                        }}
                                        className="px-2 py-2 rounded-lg text-sm"
                                        style={{ color: "var(--text-secondary)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : addingPasskey ? (
                            <div className="space-y-3">
                                <input
                                    type="text"
                                    className="input-base"
                                    placeholder="Name this passkey (e.g. MacBook Touch ID)"
                                    value={newPasskeyName}
                                    onChange={(e) => setNewPasskeyName(e.target.value)}
                                    autoFocus
                                />
                                <div className="flex gap-2">
                                    <button
                                        onClick={submitNewPasskey}
                                        disabled={passkeyBusy}
                                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                                        style={{
                                            background: "var(--color-surface-card)",
                                            border: "1px solid var(--color-hairline)",
                                            color: "var(--accent)",
                                        }}
                                    >
                                        {passkeyBusy && <Loader2 size={13} className="animate-spin" />}
                                        Continue
                                    </button>
                                    <button
                                        onClick={() => {
                                            setAddingPasskey(false);
                                            setNewPasskeyName("");
                                            setPasskeyError("");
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
                                onClick={startAddPasskey}
                                disabled={passkeyBusy}
                                className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                                style={{
                                    background: "var(--color-surface-card)",
                                    border: "1px solid var(--color-hairline)",
                                    color: "var(--accent)",
                                }}
                            >
                                {passkeyBusy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                                Add a passkey
                            </button>
                        )}
                    </>
                )}
            </Section>
        </div>
    );
}

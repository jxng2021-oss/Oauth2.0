"use client";

import { useEffect, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import {
    X,
    User as UserIcon,
    CreditCard,
    Shield,
    Palette,
    Camera,
    Plus,
    Loader2,
    Check,
    Eye,
    EyeOff,
    Fingerprint,
    ShieldCheck,
    ShieldOff,
    AlertCircle,
    Monitor,
    Sun,
    Moon,
    LogOut,
    Trash2,
    ChevronDown,
    Laptop,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { GoogleIcon } from "@/components/google-icon";
import { GitHubIcon } from "@/components/github-icon";
import { listPasskeys, registerPasskey, removePasskey, type PasskeyInfo } from "@/lib/passkey";
import axios from "axios";

const TABS = [
    { id: "profile", label: "Profile", icon: UserIcon },
    { id: "security", label: "Security", icon: Shield },
    { id: "preferences", label: "Preferences", icon: Palette },
    { id: "billing", label: "Billing", icon: CreditCard },
] as const;

type TabId = (typeof TABS)[number]["id"];

type Theme = "light" | "dark" | "system";

function applyTheme(theme: Theme) {
    const resolved =
        theme === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
    document.documentElement.setAttribute("data-theme", resolved);
}

/** Pure-CSS expand/collapse — no JS height measurement needed. */
function Collapse({ open, children }: { open: boolean; children: React.ReactNode }) {
    return (
        <div
            style={{
                display: "grid",
                gridTemplateRows: open ? "1fr" : "0fr",
                transition: "grid-template-rows 0.22s ease",
            }}
        >
            <div style={{ overflow: "hidden" }}>
                <div style={{ paddingTop: 14 }}>{children}</div>
            </div>
        </div>
    );
}

function SettingSection({
    title,
    description,
    children,
}: {
    title: string;
    description?: string;
    children: React.ReactNode;
}) {
    return (
        <div className="mb-6">
            <h3 className="text-xs font-semibold mb-0.5" style={{ color: "var(--color-ink)" }}>
                {title}
            </h3>
            {description && (
                <p className="text-xs mb-3" style={{ color: "var(--color-muted)" }}>
                    {description}
                </p>
            )}
            {!description && <div className="mb-3" />}
            {children}
        </div>
    );
}

interface SessionInfo {
    id: string;
    device: { browser: string; os: string; deviceType: string; deviceName: string };
    ipAddress: string | null;
    lastActive: string;
    isCurrent: boolean;
    createdAt: string;
}

function ProfileTab() {
    const { user, refreshUser } = useAuth();
    const api = useApi();

    const [editingProfile, setEditingProfile] = useState(false);
    const [form, setForm] = useState({ givenName: "", familyName: "", picture: "" });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const [addEmailOpen, setAddEmailOpen] = useState(false);
    const [addPhoneOpen, setAddPhoneOpen] = useState(false);
    const [addConnectedOpen, setAddConnectedOpen] = useState(false);

    if (!user) return null;

    const openEdit = () => {
        setForm({ givenName: user.givenName ?? "", familyName: user.familyName ?? "", picture: user.picture ?? "" });
        setError("");
        setEditingProfile((v) => !v);
    };

    const saveProfile = async () => {
        setSaving(true);
        setError("");
        try {
            await api.put("/users/me", {
                givenName: form.givenName || undefined,
                familyName: form.familyName || undefined,
                picture: form.picture || undefined,
            });
            await refreshUser(true);
            setEditingProfile(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setSaving(false);
        }
    };

    const fullName = [user.givenName, user.familyName].filter(Boolean).join(" ") || user.username;

    return (
        <div>
            <SettingSection title="Profile picture">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div
                            className="w-12 h-12 rounded-full flex items-center justify-center text-base font-semibold overflow-hidden shrink-0"
                            style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                        >
                            {user.picture ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={user.picture}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                />
                            ) : (
                                fullName[0]?.toUpperCase()
                            )}
                        </div>
                        <div>
                            <p className="text-sm font-medium" style={{ color: "var(--color-ink)" }}>
                                {fullName}
                            </p>
                            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                                {user.email}
                            </p>
                        </div>
                    </div>
                    <button
                        onClick={openEdit}
                        className="btn-secondary flex items-center gap-1.5"
                        style={{ padding: "6px 12px", fontSize: "12px" }}
                    >
                        <Camera size={12} />
                        Update
                        <ChevronDown
                            size={12}
                            style={{
                                transform: editingProfile ? "rotate(180deg)" : "none",
                                transition: "transform 0.2s",
                            }}
                        />
                    </button>
                </div>

                <Collapse open={editingProfile}>
                    <div
                        className="rounded-lg p-4"
                        style={{ background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}
                    >
                        {error && <div className="error-msg mb-3">{error}</div>}
                        <div className="grid grid-cols-2 gap-3 mb-3">
                            <div>
                                <label
                                    className="block text-xs font-medium mb-1.5"
                                    style={{ color: "var(--color-body)" }}
                                >
                                    First name
                                </label>
                                <input
                                    type="text"
                                    className="input-base"
                                    value={form.givenName}
                                    onChange={(e) => setForm((p) => ({ ...p, givenName: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label
                                    className="block text-xs font-medium mb-1.5"
                                    style={{ color: "var(--color-body)" }}
                                >
                                    Last name
                                </label>
                                <input
                                    type="text"
                                    className="input-base"
                                    value={form.familyName}
                                    onChange={(e) => setForm((p) => ({ ...p, familyName: e.target.value }))}
                                />
                            </div>
                        </div>
                        <div className="mb-3">
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                                Profile picture URL
                            </label>
                            <input
                                type="url"
                                className="input-base"
                                placeholder="https://example.com/avatar.jpg"
                                value={form.picture}
                                onChange={(e) => setForm((p) => ({ ...p, picture: e.target.value }))}
                            />
                        </div>
                        <div className="flex gap-2">
                            <button
                                onClick={saveProfile}
                                disabled={saving}
                                className="btn-primary"
                                style={{ padding: "6px 14px", fontSize: "12px" }}
                            >
                                {saving && <Loader2 size={12} className="animate-spin" />}
                                Save
                            </button>
                            <button
                                onClick={() => setEditingProfile(false)}
                                className="btn-secondary"
                                style={{ padding: "6px 14px", fontSize: "12px" }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </Collapse>
            </SettingSection>

            <SettingSection title="Email addresses">
                <div
                    className="flex items-center justify-between py-2.5"
                    style={{ borderBottom: "1px solid var(--color-hairline)" }}
                >
                    <p className="text-sm" style={{ color: "var(--color-ink)" }}>
                        {user.email}
                    </p>
                    <span className={`badge ${user.emailVerified ? "badge-green" : "badge-amber"}`}>
                        {user.emailVerified ? "Verified" : "Unverified"}
                    </span>
                </div>
                <button
                    onClick={() => setAddEmailOpen((v) => !v)}
                    className="flex items-center gap-1.5 text-xs mt-2.5"
                    style={{ color: "var(--accent)" }}
                >
                    <Plus size={12} /> Add email address
                </button>
                <Collapse open={addEmailOpen}>
                    <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                        Multiple email addresses per account aren&apos;t supported yet — this is a placeholder for now.
                    </p>
                </Collapse>
            </SettingSection>

            <SettingSection title="Phone numbers">
                <div
                    className="flex items-center justify-between py-2.5"
                    style={{ borderBottom: "1px solid var(--color-hairline)" }}
                >
                    <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                        No phone number added
                    </p>
                </div>
                <button
                    onClick={() => setAddPhoneOpen((v) => !v)}
                    className="flex items-center gap-1.5 text-xs mt-2.5"
                    style={{ color: "var(--accent)" }}
                >
                    <Plus size={12} /> Add phone number
                </button>
                <Collapse open={addPhoneOpen}>
                    <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                        Phone numbers aren&apos;t supported yet — this is a placeholder for now.
                    </p>
                </Collapse>
            </SettingSection>

            <SettingSection title="Connected accounts">
                <div className="space-y-2">
                    <div
                        className="flex items-center justify-between py-2"
                        style={{ borderBottom: "1px solid var(--color-hairline)" }}
                    >
                        <span className="flex items-center gap-2 text-sm" style={{ color: "var(--color-ink)" }}>
                            <GoogleIcon size={14} /> Google
                        </span>
                        <span className={`badge ${user.googleId ? "badge-green" : "badge-gray"}`}>
                            {user.googleId ? "Connected" : "Not connected"}
                        </span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                        <span className="flex items-center gap-2 text-sm" style={{ color: "var(--color-ink)" }}>
                            <GitHubIcon size={14} /> GitHub
                        </span>
                        <span className={`badge ${user.githubId ? "badge-green" : "badge-gray"}`}>
                            {user.githubId ? "Connected" : "Not connected"}
                        </span>
                    </div>
                </div>
                <button
                    onClick={() => setAddConnectedOpen((v) => !v)}
                    className="flex items-center gap-1.5 text-xs mt-2.5"
                    style={{ color: "var(--accent)" }}
                >
                    <Plus size={12} /> Add connected account
                </button>
                <Collapse open={addConnectedOpen}>
                    <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                        Linking a new provider from an already-signed-in session isn&apos;t supported yet — sign in with
                        that provider directly to connect it.
                    </p>
                </Collapse>
            </SettingSection>
        </div>
    );
}

function SecurityTab() {
    const { user, refreshUser } = useAuth();
    const api = useApi();

    // Password
    const [passwordOpen, setPasswordOpen] = useState(false);
    const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
    const [pwShow, setPwShow] = useState({ current: false, new: false, confirm: false });
    const [pwLoading, setPwLoading] = useState(false);
    const [pwError, setPwError] = useState("");
    const [pwSuccess, setPwSuccess] = useState(false);

    // Sign out other devices
    const [signOutLoading, setSignOutLoading] = useState(false);
    const [signOutMessage, setSignOutMessage] = useState("");

    // Passkeys
    const [passkeys, setPasskeys] = useState<PasskeyInfo[]>([]);
    const [passkeysLoading, setPasskeysLoading] = useState(true);
    const [confirmingOverride, setConfirmingOverride] = useState(false);
    const [addingPasskey, setAddingPasskey] = useState(false);
    const [newPasskeyName, setNewPasskeyName] = useState("");
    const [passkeyBusy, setPasskeyBusy] = useState(false);
    const [passkeyError, setPasskeyError] = useState("");
    const [removingPasskeyId, setRemovingPasskeyId] = useState<string | null>(null);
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
            setRemovingPasskeyId(pendingRemoveId);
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
            setRemovingPasskeyId(null);
            setRemoveBusy(false);
        }
    };

    // Two-step verification
    const [mfaStep, setMfaStep] = useState<"idle" | "email-otp" | "setup" | "verify">("idle");
    const [mfaOtpCode, setMfaOtpCode] = useState("");
    const [qrCode, setQrCode] = useState("");
    const [secret, setSecret] = useState("");
    const [totpCode, setTotpCode] = useState("");
    const [backupCodes, setBackupCodes] = useState<string[]>([]);
    const [mfaLoading, setMfaLoading] = useState(false);
    const [mfaError, setMfaError] = useState("");
    const [showDisable, setShowDisable] = useState(false);
    const [disableCode, setDisableCode] = useState("");

    // Active devices
    const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
    const [sessionsError, setSessionsError] = useState("");

    // Delete account (not functional)
    const [deleteNoteOpen, setDeleteNoteOpen] = useState(false);

    useEffect(() => {
        api.get<SessionInfo[]>("/sessions")
            .then((res) => setSessions(res.data))
            .catch(() => setSessionsError("Failed to load active devices."));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const submitPasswordChange = async (e: React.FormEvent) => {
        e.preventDefault();

        if (pwForm.newPassword !== pwForm.confirmPassword) {
            setPwError("New passwords do not match.");
            return;
        }

        setPwLoading(true);
        setPwError("");

        try {
            await api.post("/users/me/change-password", {
                currentPassword: pwForm.currentPassword,
                newPassword: pwForm.newPassword,
            });
            setPwSuccess(true);
            setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
            setTimeout(() => setPwSuccess(false), 3000);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setPwError(err.response?.data?.message ?? "Failed to update password.");
        } finally {
            setPwLoading(false);
        }
    };

    const signOutOtherDevices = async () => {
        setSignOutLoading(true);
        setSignOutMessage("");
        try {
            await api.delete("/sessions/others");
            setSignOutMessage("Signed out of all other devices.");
            const res = await api.get<SessionInfo[]>("/sessions");
            setSessions(res.data);
        } catch (err: unknown) {
            if (axios.isAxiosError(err))
                setSignOutMessage(err.response?.data?.message ?? "Failed to sign out other devices.");
        } finally {
            setSignOutLoading(false);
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
            if (axios.isAxiosError(err)) setMfaError(err.response?.data?.message ?? "Invalid code");
        } finally {
            setMfaLoading(false);
        }
    };

    const verifyAndEnableMfa = async () => {
        setMfaLoading(true);
        setMfaError("");
        try {
            const res = await api.post<{ backupCodes: string[] }>("/users/me/mfa/enable", { totpCode });
            setBackupCodes(res.data.backupCodes);
            setMfaStep("idle");
            setTotpCode("");
            await refreshUser();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setMfaError(err.response?.data?.message ?? "Invalid code.");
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
            if (axios.isAxiosError(err)) setMfaError(err.response?.data?.message ?? "Invalid code.");
        } finally {
            setMfaLoading(false);
        }
    };

    if (!user) return null;

    return (
        <div>
            <SettingSection title="Password">
                <button
                    onClick={() => setPasswordOpen((v) => !v)}
                    className="btn-secondary flex items-center gap-1.5"
                    style={{ padding: "6px 12px", fontSize: "12px" }}
                >
                    Set password
                    <ChevronDown
                        size={12}
                        style={{ transform: passwordOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}
                    />
                </button>

                <Collapse open={passwordOpen}>
                    <form
                        onSubmit={submitPasswordChange}
                        className="rounded-lg p-4 space-y-3"
                        style={{ background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}
                    >
                        {pwError && <div className="error-msg">{pwError}</div>}
                        {pwSuccess && (
                            <div className="success-msg flex items-center gap-2">
                                <Check size={13} /> Password updated
                            </div>
                        )}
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
                                    style={{ color: "var(--color-body)" }}
                                >
                                    {label}
                                </label>
                                <div className="relative">
                                    <input
                                        type={pwShow[key] ? "text" : "password"}
                                        className="input-base pr-10"
                                        value={pwForm[name]}
                                        onChange={(e) => setPwForm((p) => ({ ...p, [name]: e.target.value }))}
                                        required
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setPwShow((p) => ({ ...p, [key]: !p[key] }))}
                                        className="absolute right-3 top-1/2 -translate-y-1/2"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        {pwShow[key] ? <EyeOff size={14} /> : <Eye size={14} />}
                                    </button>
                                </div>
                            </div>
                        ))}
                        <button
                            type="submit"
                            disabled={pwLoading}
                            className="btn-primary flex items-center justify-center gap-2"
                            style={{ width: "auto", padding: "8px 18px" }}
                        >
                            {pwLoading && <Loader2 size={12} className="animate-spin" />}
                            Update password
                        </button>
                    </form>
                </Collapse>

                <div className="mt-3 pt-3" style={{ borderTop: "1px solid var(--color-hairline)" }}>
                    <button
                        onClick={signOutOtherDevices}
                        disabled={signOutLoading}
                        className="flex items-center gap-1.5 text-xs"
                        style={{ color: "var(--color-body)" }}
                    >
                        {signOutLoading ? <Loader2 size={12} className="animate-spin" /> : <LogOut size={12} />}
                        Sign out of all other devices
                    </button>
                    {signOutMessage && (
                        <p className="text-xs mt-1.5" style={{ color: "var(--color-muted)" }}>
                            {signOutMessage}
                        </p>
                    )}
                </div>
            </SettingSection>

            <SettingSection
                title="Passkeys"
                description="Sign in without a password using your device's built-in security."
            >
                {passkeyError && (
                    <p className="text-xs mb-2" style={{ color: "var(--color-error-text)" }}>
                        {passkeyError}
                    </p>
                )}

                {passkeysLoading ? (
                    <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-muted)" }}>
                        <Loader2 size={12} className="animate-spin" />
                        Loading passkeys…
                    </div>
                ) : (
                    <>
                        {passkeys.length > 0 && (
                            <div className="space-y-2 mb-3">
                                {passkeys.map((pk) => (
                                    <div
                                        key={pk.id}
                                        className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg"
                                        style={{ border: "1px solid var(--color-hairline)" }}
                                    >
                                        <div className="flex items-center gap-2 min-w-0">
                                            <Fingerprint
                                                size={13}
                                                style={{ color: "var(--accent)" }}
                                                className="shrink-0"
                                            />
                                            <div className="min-w-0">
                                                <p
                                                    className="text-xs font-medium truncate"
                                                    style={{ color: "var(--color-ink)" }}
                                                >
                                                    {pk.name}
                                                </p>
                                                <p className="text-[11px]" style={{ color: "var(--color-muted)" }}>
                                                    Added {new Date(pk.createdAt).toLocaleDateString()}
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => startRemovePasskey(pk.id)}
                                            disabled={removingPasskeyId === pk.id || removeBusy}
                                            className="shrink-0 p-1 rounded-md"
                                            style={{ color: "var(--color-muted)" }}
                                            title="Remove passkey"
                                        >
                                            {removingPasskeyId === pk.id ? (
                                                <Loader2 size={13} className="animate-spin" />
                                            ) : (
                                                <Trash2 size={13} />
                                            )}
                                        </button>
                                    </div>
                                ))}
                            </div>
                        )}

                        {removeVerifying ? (
                            <div className="space-y-2">
                                <p className="text-[11px]" style={{ color: "var(--color-body)" }}>
                                    We&apos;ve emailed a 6-digit code to {user.email} to confirm removing this passkey.
                                    Enter it below — it expires in 10 minutes.
                                </p>
                                {removeError && (
                                    <p className="text-xs" style={{ color: "var(--color-error-text)" }}>
                                        {removeError}
                                    </p>
                                )}
                                <input
                                    type="text"
                                    className="input-base text-xs"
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
                                        className="flex items-center gap-1.5 text-xs"
                                        style={{ color: "var(--color-error-text)" }}
                                    >
                                        {removeBusy && <Loader2 size={12} className="animate-spin" />}
                                        Remove passkey
                                    </button>
                                    <button
                                        onClick={() => pendingRemoveId && startRemovePasskey(pendingRemoveId)}
                                        disabled={removeBusy}
                                        className="text-xs"
                                        style={{ color: "var(--color-muted)" }}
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
                                        className="text-xs"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : confirmingOverride ? (
                            <div
                                className="rounded-lg p-3"
                                style={{
                                    background: "var(--color-error-bg)",
                                    border: "1px solid var(--color-error-text)",
                                }}
                            >
                                <p className="text-xs font-medium mb-1" style={{ color: "var(--color-error-text)" }}>
                                    This will override your authenticator app
                                </p>
                                <p className="text-[11px] mb-2" style={{ color: "var(--color-body)" }}>
                                    By adding this passkey, you&apos;ll sign in with it instead of a 6-digit code. Are
                                    you sure?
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
                                        className="text-xs font-medium"
                                        style={{ color: "var(--color-error-text)" }}
                                    >
                                        Yes, override MFA
                                    </button>
                                    <button
                                        onClick={() => setConfirmingOverride(false)}
                                        className="text-xs"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : passkeyVerifying ? (
                            <div className="space-y-2">
                                <p className="text-[11px]" style={{ color: "var(--color-body)" }}>
                                    We&apos;ve emailed a 6-digit code to {user.email}. Enter it below to continue — it
                                    expires in 10 minutes.
                                </p>
                                <input
                                    type="text"
                                    className="input-base text-xs"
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
                                        className="flex items-center gap-1.5 text-xs"
                                        style={{ color: "var(--accent)" }}
                                    >
                                        {passkeyBusy && <Loader2 size={12} className="animate-spin" />}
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
                                        className="text-xs"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        Resend code
                                    </button>
                                    <button
                                        onClick={() => {
                                            setPasskeyVerifying(false);
                                            setPasskeyOtpCode("");
                                            setPasskeyError("");
                                        }}
                                        className="text-xs"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : addingPasskey ? (
                            <div className="space-y-2">
                                <input
                                    type="text"
                                    className="input-base text-xs"
                                    placeholder="Name this passkey"
                                    value={newPasskeyName}
                                    onChange={(e) => setNewPasskeyName(e.target.value)}
                                    autoFocus
                                />
                                <div className="flex gap-2">
                                    <button
                                        onClick={submitNewPasskey}
                                        disabled={passkeyBusy}
                                        className="flex items-center gap-1.5 text-xs"
                                        style={{ color: "var(--accent)" }}
                                    >
                                        {passkeyBusy && <Loader2 size={12} className="animate-spin" />}
                                        Continue
                                    </button>
                                    <button
                                        onClick={() => {
                                            setAddingPasskey(false);
                                            setNewPasskeyName("");
                                            setPasskeyError("");
                                        }}
                                        className="text-xs"
                                        style={{ color: "var(--color-muted)" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button
                                onClick={startAddPasskey}
                                disabled={passkeyBusy}
                                className="flex items-center gap-1.5 text-xs"
                                style={{ color: "var(--accent)" }}
                            >
                                {passkeyBusy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add
                                a passkey
                            </button>
                        )}
                    </>
                )}
            </SettingSection>

            <SettingSection title="Two-step verification">
                {backupCodes.length > 0 && (
                    <div
                        className="rounded-lg p-4 mb-3"
                        style={{ background: "var(--color-success-bg)", border: "1px solid var(--color-success)" }}
                    >
                        <p className="text-xs font-medium mb-2" style={{ color: "var(--color-success)" }}>
                            Enabled — save your recovery codes
                        </p>
                        <div className="grid grid-cols-2 gap-1.5 mb-2">
                            {backupCodes.map((code) => (
                                <code
                                    key={code}
                                    className="mono text-xs px-2 py-1 rounded text-center"
                                    style={{
                                        background: "var(--color-canvas)",
                                        border: "1px solid var(--color-hairline)",
                                        color: "var(--color-ink)",
                                    }}
                                >
                                    {code}
                                </code>
                            ))}
                        </div>
                        <button
                            onClick={() => setBackupCodes([])}
                            className="text-xs"
                            style={{ color: "var(--color-muted)" }}
                        >
                            I&apos;ve saved these codes
                        </button>
                    </div>
                )}

                {user.mfaEnabled ? (
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <span className="flex items-center gap-2 text-sm" style={{ color: "var(--color-ink)" }}>
                                <ShieldCheck size={14} style={{ color: "var(--color-success)" }} /> Authenticator app
                                enabled
                            </span>
                        </div>
                        {showDisable ? (
                            <div className="space-y-2">
                                {mfaError && <div className="error-msg">{mfaError}</div>}
                                <input
                                    type="text"
                                    className="input-base"
                                    placeholder="Enter 6-digit code to confirm"
                                    value={disableCode}
                                    onChange={(e) => setDisableCode(e.target.value)}
                                    maxLength={6}
                                />
                                <div className="flex gap-2">
                                    <button
                                        onClick={disableMfa}
                                        disabled={mfaLoading || disableCode.length !== 6}
                                        className="btn-danger"
                                        style={{ width: "auto" }}
                                    >
                                        {mfaLoading && <Loader2 size={12} className="animate-spin" />}
                                        Disable
                                    </button>
                                    <button
                                        onClick={() => {
                                            setShowDisable(false);
                                            setDisableCode("");
                                            setMfaError("");
                                        }}
                                        className="btn-secondary"
                                        style={{ width: "auto" }}
                                    >
                                        Cancel
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button
                                onClick={() => setShowDisable(true)}
                                className="flex items-center gap-1.5 text-xs"
                                style={{ color: "var(--color-error-text)" }}
                            >
                                <ShieldOff size={12} /> Disable two-step verification
                            </button>
                        )}
                    </div>
                ) : mfaStep === "idle" ? (
                    <div>
                        {mfaError && <div className="error-msg mb-2">{mfaError}</div>}
                        <button
                            onClick={startMfaSetup}
                            disabled={mfaLoading}
                            className="flex items-center gap-1.5 text-xs"
                            style={{ color: "var(--accent)" }}
                        >
                            {mfaLoading ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                            Add two-step verification
                        </button>
                    </div>
                ) : mfaStep === "email-otp" ? (
                    <div className="space-y-2">
                        <p className="text-xs" style={{ color: "var(--color-body)" }}>
                            We&apos;ve emailed a 6-digit code to {user.email}. Enter it below to continue — it expires
                            in 10 minutes.
                        </p>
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
                                className="btn-primary"
                                style={{ width: "auto", padding: "8px 18px" }}
                            >
                                {mfaLoading && <Loader2 size={12} className="animate-spin" />}
                                Continue
                            </button>
                            <button
                                onClick={startMfaSetup}
                                disabled={mfaLoading}
                                className="text-xs"
                                style={{ color: "var(--color-muted)" }}
                            >
                                Resend code
                            </button>
                            <button
                                onClick={() => {
                                    setMfaStep("idle");
                                    setMfaOtpCode("");
                                    setMfaError("");
                                }}
                                className="text-xs"
                                style={{ color: "var(--color-muted)" }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                ) : mfaStep === "setup" ? (
                    <div className="space-y-3">
                        <p className="text-xs" style={{ color: "var(--color-body)" }}>
                            Scan with your authenticator app (Google Authenticator, Authy, etc.)
                        </p>
                        {qrCode && (
                            <div
                                className="inline-block p-2 rounded-lg"
                                style={{ background: "var(--color-canvas)", border: "1px solid var(--color-hairline)" }}
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={qrCode} alt="MFA QR code" className="w-32 h-32" />
                            </div>
                        )}
                        <div>
                            <p className="text-xs mb-1" style={{ color: "var(--color-muted)" }}>
                                Or enter this key manually
                            </p>
                            <code
                                className="mono text-xs px-2.5 py-1.5 rounded block"
                                style={{ background: "var(--color-surface-card)", color: "var(--color-body)" }}
                            >
                                {secret}
                            </code>
                        </div>
                        <button
                            onClick={() => setMfaStep("verify")}
                            className="btn-primary"
                            style={{ width: "auto", padding: "8px 18px" }}
                        >
                            I&apos;ve scanned the code
                        </button>
                    </div>
                ) : (
                    <div className="space-y-2">
                        <p className="text-xs" style={{ color: "var(--color-body)" }}>
                            Enter the 6-digit code from your authenticator app
                        </p>
                        {mfaError && <div className="error-msg">{mfaError}</div>}
                        <input
                            type="text"
                            className="input-base"
                            placeholder="000000"
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value)}
                            maxLength={6}
                        />
                        <div className="flex gap-2">
                            <button
                                onClick={verifyAndEnableMfa}
                                disabled={mfaLoading || totpCode.length !== 6}
                                className="btn-primary"
                                style={{ width: "auto", padding: "8px 18px" }}
                            >
                                {mfaLoading && <Loader2 size={12} className="animate-spin" />}
                                Enable
                            </button>
                            <button
                                onClick={() => {
                                    setMfaStep("idle");
                                    setTotpCode("");
                                    setMfaError("");
                                }}
                                className="btn-secondary"
                                style={{ width: "auto" }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}
            </SettingSection>

            <SettingSection title="Active devices" description="Sessions currently signed in to your account.">
                {sessionsError && <div className="error-msg mb-2">{sessionsError}</div>}
                {!sessions && !sessionsError && (
                    <div className="flex items-center gap-2 py-2">
                        <Loader2 size={13} className="animate-spin" style={{ color: "var(--color-muted)" }} />
                        <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                            Loading…
                        </span>
                    </div>
                )}
                {sessions && sessions.length === 0 && (
                    <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                        No active sessions found.
                    </p>
                )}
                {sessions && sessions.length > 0 && (
                    <div className="space-y-2">
                        {sessions.map((s) => (
                            <div
                                key={s.id}
                                className="flex items-center justify-between py-2"
                                style={{ borderBottom: "1px solid var(--color-hairline)" }}
                            >
                                <div className="flex items-center gap-2.5">
                                    <Laptop size={14} style={{ color: "var(--color-muted)" }} />
                                    <div>
                                        <p className="text-xs font-medium" style={{ color: "var(--color-ink)" }}>
                                            {s.device.browser} · {s.device.os}
                                        </p>
                                        <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                                            {s.ipAddress ?? "Unknown IP"} · Last active{" "}
                                            {new Date(s.lastActive).toLocaleString(undefined, {
                                                month: "short",
                                                day: "numeric",
                                                hour: "numeric",
                                                minute: "2-digit",
                                            })}
                                        </p>
                                    </div>
                                </div>
                                {s.isCurrent && <span className="badge badge-green">This device</span>}
                            </div>
                        ))}
                    </div>
                )}
            </SettingSection>

            <SettingSection title="Delete account">
                <button
                    onClick={() => setDeleteNoteOpen((v) => !v)}
                    className="flex items-center gap-1.5 text-xs"
                    style={{ color: "var(--color-error-text)" }}
                >
                    <Trash2 size={12} /> Delete account
                </button>
                <Collapse open={deleteNoteOpen}>
                    <div
                        className="rounded-lg p-3"
                        style={{ background: "var(--color-error-bg)", border: "1px solid var(--color-error-border)" }}
                    >
                        <p className="text-xs flex items-center gap-1.5" style={{ color: "var(--color-error-text)" }}>
                            <AlertCircle size={12} /> Account deletion isn&apos;t available yet.
                        </p>
                    </div>
                </Collapse>
            </SettingSection>
        </div>
    );
}

function PreferencesTab() {
    // Lazy-initialized from localStorage (safe here — this modal only ever mounts client-side,
    // after the user opens it) so there's no separate setState-on-mount effect needed.
    const [theme, setThemeState] = useState<Theme>(
        () => (localStorage.getItem("authcore-theme") as Theme | null) ?? "dark"
    );

    useEffect(() => {
        applyTheme(theme);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- apply the persisted theme once on mount only
    }, []);

    const setTheme = (t: Theme) => {
        setThemeState(t);
        localStorage.setItem("authcore-theme", t);
        applyTheme(t);
    };

    const options: { value: Theme; label: string; icon: typeof Sun }[] = [
        { value: "light", label: "Light", icon: Sun },
        { value: "dark", label: "Dark", icon: Moon },
        { value: "system", label: "System", icon: Monitor },
    ];

    return (
        <div>
            <SettingSection title="Appearance" description="Choose how AuthCore Console looks to you.">
                <div className="grid grid-cols-3 gap-2">
                    {options.map(({ value, label, icon: Icon }) => {
                        const selected = theme === value;
                        return (
                            <button
                                key={value}
                                onClick={() => setTheme(value)}
                                className="flex flex-col items-center gap-1.5 p-3 rounded-lg transition-all"
                                style={{
                                    background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                                    border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                }}
                            >
                                <Icon
                                    size={16}
                                    style={{ color: selected ? "var(--color-ink)" : "var(--color-muted)" }}
                                />
                                <span
                                    className="text-xs font-medium"
                                    style={{ color: selected ? "var(--color-ink)" : "var(--color-body)" }}
                                >
                                    {label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </SettingSection>
        </div>
    );
}

function BillingTab() {
    return (
        <div className="flex-1 flex items-center justify-center py-10">
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                No billing information on file.
            </p>
        </div>
    );
}

export function ConsoleSettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    const [activeTab, setActiveTab] = useState<TabId>("profile");

    useEffect(() => {
        if (!open) return;
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("keydown", handleKey);
        return () => document.removeEventListener("keydown", handleKey);
    }, [open, onClose]);

    if (!open || typeof document === "undefined") return null;

    const activeLabel = TABS.find((t) => t.id === activeTab)?.label ?? "";

    return createPortal(
        <div
            onClick={onClose}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 200,
                background: "var(--overlay)",
                backdropFilter: "blur(3px)",
                WebkitBackdropFilter: "blur(3px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 16,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass-card animate-fade-up flex flex-col md:flex-row"
                style={{
                    width: "100%",
                    maxWidth: 850,
                    height: "min(580px, 92vh)",
                    overflow: "hidden",
                }}
            >
                {/* Tab list — a horizontal scrollable row on mobile, a left sidebar at md+ */}
                <div
                    className="shrink-0 flex flex-row md:flex-col overflow-x-auto md:overflow-x-visible gap-1 md:gap-0"
                    style={{
                        borderBottom: "1px solid var(--color-hairline)",
                        borderRight: "1px solid var(--color-hairline)",
                        padding: 12,
                        background: "var(--color-canvas)",
                    }}
                >
                    <p className="hidden md:block eyebrow mb-4 px-2 pt-1 w-full" style={{ color: "var(--color-ink)" }}>
                        Settings
                    </p>
                    {TABS.map(({ id, label, icon: Icon }) => {
                        const active = activeTab === id;
                        return (
                            <button
                                key={id}
                                onClick={() => setActiveTab(id)}
                                className="shrink-0 flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-all text-left whitespace-nowrap md:w-full md:mb-0.5"
                                style={{
                                    background: active ? "var(--color-panel)" : "transparent",
                                    color: active ? "var(--color-ink)" : "var(--color-muted)",
                                    fontWeight: active ? 600 : 400,
                                    boxShadow: active ? "0 0 0 1px var(--color-hairline)" : "none",
                                }}
                            >
                                <Icon
                                    size={14}
                                    style={{
                                        color: active ? "var(--color-ink)" : "var(--color-muted-soft)",
                                        flexShrink: 0,
                                    }}
                                />
                                {label}
                            </button>
                        );
                    })}
                </div>

                {/* Content */}
                <div className="flex-1 flex flex-col" style={{ minWidth: 0 }}>
                    <div
                        className="flex items-center justify-between px-6 py-4 shrink-0"
                        style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                    >
                        <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                            {activeLabel}
                        </p>
                        <button
                            onClick={onClose}
                            aria-label="Close settings"
                            className="btn-icon-circular"
                            style={{ width: 28, height: 28 }}
                        >
                            <X size={14} />
                        </button>
                    </div>
                    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-5">
                        <div style={{ maxWidth: 560, margin: "0 auto" }}>
                            {activeTab === "profile" && <ProfileTab />}
                            {activeTab === "security" && <SecurityTab />}
                            {activeTab === "preferences" && <PreferencesTab />}
                            {activeTab === "billing" && <BillingTab />}
                        </div>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}

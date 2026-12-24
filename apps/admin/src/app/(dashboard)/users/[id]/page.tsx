"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";

interface UserDetail {
    overview: {
        id: string;
        name: string | null;
        email: string;
        username: string | null;
        emailVerified: boolean;
        createdAt: string;
        isActive: boolean;
    };
    security: {
        mfaEnabled: boolean;
        passkeys: { id: string; name: string; createdAt: string; lastUsedAt: string | null }[];
        failedLoginAttempts: number;
        lockedUntil: string | null;
    };
    sessions: {
        id: string;
        device: { browser: string; os: string; deviceName: string };
        ipAddress: string | null;
        lastActive: string;
        isCurrent: boolean;
    }[];
    applications: {
        owned: { id: string; name: string; isActive: boolean }[];
        consents: {
            oauthClientId: string;
            applicationName: string;
            clientName: string;
            scopes: string;
            grantedAt: string;
        }[];
    };
    workspaceOwnership: { id: string; name: string; slug: string; createdAt: string }[];
}

type Tab = "overview" | "security" | "sessions" | "applications" | "workspaces";

const TABS: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" },
    { key: "security", label: "Security" },
    { key: "sessions", label: "Sessions" },
    { key: "applications", label: "Applications" },
    { key: "workspaces", label: "Workspace Ownership" },
];

export default function UserDetailPage() {
    const { id } = useParams<{ id: string }>();
    const router = useRouter();
    const api = useApi();
    const { hasPermission } = useAuth();

    const [detail, setDetail] = useState<UserDetail | null>(null);
    const [tab, setTab] = useState<Tab>("overview");
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    const load = useCallback(() => {
        api.get<UserDetail>(`/internal-admin/users/${id}`)
            .then((res) => setDetail(res.data))
            .catch(() => {});
    }, [api, id]);

    useEffect(() => {
        load();
    }, [load]);

    const runAction = async (action: () => Promise<unknown>, successMessage: string) => {
        setBusy(true);
        setMessage("");
        try {
            await action();
            setMessage(successMessage);
            load();
        } catch {
            setMessage("Action failed");
        } finally {
            setBusy(false);
        }
    };

    if (!detail)
        return (
            <div className="p-7 text-xs" style={{ color: "var(--text-tertiary)" }}>
                Loading…
            </div>
        );

    return (
        <div className="p-7 fade-up max-w-4xl">
            <button
                onClick={() => router.push("/users")}
                className="flex items-center gap-1.5 text-xs mb-4"
                style={{ color: "var(--text-secondary)" }}
            >
                <ArrowLeft size={13} /> Back to Users
            </button>

            <div className="flex items-center justify-between mb-5">
                <div>
                    <h1 className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                        {detail.overview.name ?? detail.overview.username ?? detail.overview.email}
                    </h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {detail.overview.email}
                    </p>
                </div>
                <span className={detail.overview.isActive ? "badge badge-green" : "badge badge-red"}>
                    {detail.overview.isActive ? "Active" : "Suspended"}
                </span>
            </div>

            {message && <div className="success-msg mb-4">{message}</div>}

            <div className="flex gap-1 mb-5" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                {TABS.map((t) => (
                    <button
                        key={t.key}
                        onClick={() => setTab(t.key)}
                        className="px-3 py-2 text-xs font-medium"
                        style={{
                            color: tab === t.key ? "var(--text-primary)" : "var(--text-tertiary)",
                            borderBottom: tab === t.key ? "2px solid var(--color-ink)" : "2px solid transparent",
                        }}
                    >
                        {t.label}
                    </button>
                ))}
            </div>

            {tab === "overview" && (
                <div className="card p-5 space-y-2 text-xs">
                    <Row label="User ID" value={detail.overview.id} mono />
                    <Row label="Username" value={detail.overview.username ?? "—"} />
                    <Row label="Email verified" value={detail.overview.emailVerified ? "Yes" : "No"} />
                    <Row label="Created" value={new Date(detail.overview.createdAt).toLocaleString()} />
                </div>
            )}

            {tab === "security" && (
                <div className="card p-5 space-y-2 text-xs">
                    <Row label="MFA enabled" value={detail.security.mfaEnabled ? "Yes" : "No"} />
                    <Row
                        label="Passkeys"
                        value={
                            detail.security.passkeys.length > 0
                                ? detail.security.passkeys.map((p) => p.name).join(", ")
                                : "None"
                        }
                    />
                    <Row label="Failed login attempts" value={String(detail.security.failedLoginAttempts)} />
                    <Row
                        label="Locked until"
                        value={
                            detail.security.lockedUntil ? new Date(detail.security.lockedUntil).toLocaleString() : "—"
                        }
                    />
                </div>
            )}

            {tab === "sessions" && (
                <div className="card overflow-hidden">
                    <table className="w-full text-xs">
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                    Device
                                </th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                    IP
                                </th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                    Last active
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {detail.sessions.map((s) => (
                                <tr key={s.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                    <td className="p-3" style={{ color: "var(--text-primary)" }}>
                                        {s.device.browser} on {s.device.os}
                                        {s.isCurrent ? " (this device)" : ""}
                                    </td>
                                    <td className="p-3 mono" style={{ color: "var(--text-secondary)" }}>
                                        {s.ipAddress ?? "—"}
                                    </td>
                                    <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                        {new Date(s.lastActive).toLocaleString()}
                                    </td>
                                </tr>
                            ))}
                            {detail.sessions.length === 0 && (
                                <tr>
                                    <td
                                        colSpan={3}
                                        className="p-6 text-center"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        No active sessions.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {tab === "applications" && (
                <div className="space-y-4">
                    <div className="card p-5">
                        <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                            Applications owned
                        </h3>
                        {detail.applications.owned.length === 0 ? (
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                None.
                            </p>
                        ) : (
                            detail.applications.owned.map((a) => (
                                <div key={a.id} className="text-xs py-1" style={{ color: "var(--text-secondary)" }}>
                                    {a.name} {!a.isActive && <span className="badge badge-gray ml-1">disabled</span>}
                                </div>
                            ))
                        )}
                    </div>
                    <div className="card p-5">
                        <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                            OAuth consents granted
                        </h3>
                        {detail.applications.consents.length === 0 ? (
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                None.
                            </p>
                        ) : (
                            detail.applications.consents.map((c) => (
                                <div
                                    key={c.oauthClientId}
                                    className="text-xs py-1.5"
                                    style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                >
                                    <span style={{ color: "var(--text-primary)" }}>{c.applicationName}</span>
                                    <span style={{ color: "var(--text-tertiary)" }}> — {c.scopes}</span>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}

            {tab === "workspaces" && (
                <div className="card p-5">
                    {detail.workspaceOwnership.length === 0 ? (
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            Owns no workspaces.
                        </p>
                    ) : (
                        detail.workspaceOwnership.map((w) => (
                            <div key={w.id} className="text-xs py-1" style={{ color: "var(--text-secondary)" }}>
                                {w.name} ({w.slug})
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* Moderation Actions */}
            <div className="card p-5 mt-6">
                <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                    Moderation Actions
                </h3>
                <div className="flex flex-wrap gap-2">
                    {hasPermission("authcore.users.suspend") &&
                        (detail.overview.isActive ? (
                            <button
                                className="btn-secondary"
                                disabled={busy}
                                onClick={() =>
                                    runAction(() => api.post(`/internal-admin/users/${id}/suspend`), "User suspended")
                                }
                            >
                                Suspend User
                            </button>
                        ) : (
                            <button
                                className="btn-secondary"
                                disabled={busy}
                                onClick={() =>
                                    runAction(
                                        () => api.post(`/internal-admin/users/${id}/unsuspend`),
                                        "User unsuspended"
                                    )
                                }
                            >
                                Unsuspend User
                            </button>
                        ))}
                    {hasPermission("authcore.users.update") && (
                        <>
                            <button
                                className="btn-secondary"
                                disabled={busy}
                                onClick={() =>
                                    runAction(
                                        () => api.post(`/internal-admin/users/${id}/force-password-reset`),
                                        "Password reset email sent"
                                    )
                                }
                            >
                                Force Password Reset
                            </button>
                            <button
                                className="btn-secondary"
                                disabled={busy}
                                onClick={() =>
                                    runAction(
                                        () => api.post(`/internal-admin/users/${id}/require-email-verification`),
                                        "Email re-verification required"
                                    )
                                }
                            >
                                Require Email Verification
                            </button>
                        </>
                    )}
                    {hasPermission("authcore.sessions.revoke") && (
                        <button
                            className="btn-secondary"
                            disabled={busy}
                            onClick={() =>
                                runAction(
                                    () => api.post(`/internal-admin/users/${id}/revoke-sessions`),
                                    "Sessions revoked"
                                )
                            }
                        >
                            Revoke Sessions
                        </button>
                    )}
                    {hasPermission("authcore.users.delete") && (
                        <button
                            className="btn-danger"
                            disabled={busy}
                            onClick={() => {
                                if (confirm("Permanently delete this user? This cannot be undone.")) {
                                    runAction(() => api.delete(`/internal-admin/users/${id}`), "User deleted").then(
                                        () => router.push("/users")
                                    );
                                }
                            }}
                        >
                            Delete User
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
    return (
        <div className="flex justify-between py-1">
            <span style={{ color: "var(--text-tertiary)" }}>{label}</span>
            <span className={mono ? "mono" : ""} style={{ color: "var(--text-primary)" }}>
                {value}
            </span>
        </div>
    );
}

"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { Users as UsersIcon, ShieldOff, ShieldCheck, Trash2 } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface ConsentedUser {
    consentId: string;
    scopes: string;
    grantedAt: string;
    expiresAt: string | null;
    status: "active" | "suspended";
    user: {
        id: string;
        email: string;
        username: string | null;
        givenName: string | null;
        familyName: string | null;
        picture: string | null;
    };
}

type PendingAction = "suspend" | "unsuspend" | "delete";

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function displayName(user: ConsentedUser["user"]): string {
    if (user.givenName) return `${user.givenName}${user.familyName ? " " + user.familyName : ""}`;
    return user.username ?? user.email;
}

export default function ClientUsersPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const clientId = params.id as string;

    const [users, setUsers] = useState<ConsentedUser[]>([]);
    const [loading, setLoading] = useState(true);
    const [working, setWorking] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<{ userId: string; action: PendingAction } | null>(null);

    const fetchUsers = () => {
        return api.get<ConsentedUser[]>(`/clients/${clientId}/users`).then((res) => setUsers(res.data));
    };

    useEffect(() => {

        if (!user) return;

        fetchUsers().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, clientId]);

    const runAction = async (userId: string, action: PendingAction) => {

        setWorking(userId);

        try {
            if (action === "suspend") {
                await api.post(`/clients/${clientId}/users/${userId}/suspend`);
            } else if (action === "unsuspend") {
                await api.post(`/clients/${clientId}/users/${userId}/unsuspend`);
            } else {
                await api.delete(`/clients/${clientId}/users/${userId}`);
            }
            await fetchUsers();
        } finally {
            setWorking(null);
            setConfirming(null);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            {/* Header */}
            <div className="mb-7">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Users
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                End users who have authorized this application and can currently sign in through it.
                </p>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : users.length === 0 ? (
            <div className="card p-14 text-center">
                <UsersIcon size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No users yet
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                Once someone signs in and authorizes this application, they&apos;ll show up here.
                </p>
            </div>
            ) : (
            <div className="card overflow-hidden">
                <div className="overflow-x-auto">
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                {["User", "Scopes", "Status", "Authorized", "Expires", ""].map((h) => (
                                    <th key={h} className="text-left px-4 py-2.5 text-xs font-medium" style={{ color: "var(--text-tertiary)" }}>
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {users.map((row) => (
                                <tr key={row.consentId} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                    <td className="px-4 py-2.5">
                                        <div className="flex items-center gap-2.5">
                                            <div
                                                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold overflow-hidden shrink-0"
                                                style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                                            >
                                                {row.user.picture ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={row.user.picture} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                                                ) : (
                                                    displayName(row.user)[0]?.toUpperCase()
                                                )}
                                            </div>
                                            <div className="min-w-0">
                                                <p className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>
                                                    {displayName(row.user)}
                                                </p>
                                                <p className="text-xs truncate" style={{ color: "var(--text-tertiary)" }}>
                                                    {row.user.email}
                                                </p>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-2.5">
                                        <div className="flex flex-wrap gap-1 max-w-xs">
                                            {row.scopes.split(" ").map((s) => (
                                                <span key={s} className="badge badge-gray mono" style={{ fontSize: 10 }}>{s}</span>
                                            ))}
                                        </div>
                                    </td>
                                    <td className="px-4 py-2.5">
                                        {row.status === "suspended" ? (
                                            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}>
                                                Suspended
                                            </span>
                                        ) : (
                                            <span className="badge badge-gray" style={{ fontSize: 10 }}>Active</span>
                                        )}
                                    </td>
                                    <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                                        {formatDate(row.grantedAt)}
                                    </td>
                                    <td className="px-4 py-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                                        {row.expiresAt ? formatDate(row.expiresAt) : "Never"}
                                    </td>
                                    <td className="px-4 py-2.5 text-right">
                                        {confirming?.userId === row.user.id ? (
                                            <div className="flex items-center justify-end gap-2">
                                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                                    {confirming.action === "delete" ? "Delete?" : confirming.action === "suspend" ? "Suspend?" : "Unsuspend?"}
                                                </span>
                                                <button
                                                    onClick={() => runAction(row.user.id, confirming.action)}
                                                    disabled={working === row.user.id}
                                                    className="text-xs px-2.5 py-1 rounded-lg"
                                                    style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}
                                                >
                                                    {working === row.user.id ? "Working…" : "Confirm"}
                                                </button>
                                                <button onClick={() => setConfirming(null)} className="text-xs px-2 py-1" style={{ color: "var(--text-secondary)" }}>
                                                    Cancel
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-end gap-2">
                                                {row.status === "active" ? (
                                                    <button
                                                        onClick={() => setConfirming({ userId: row.user.id, action: "suspend" })}
                                                        className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                                                        style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--danger)"; e.currentTarget.style.color = "var(--danger)"; }}
                                                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                                                    >
                                                        <ShieldOff size={12} />
                                                        Suspend
                                                    </button>
                                                ) : (
                                                    <button
                                                        onClick={() => setConfirming({ userId: row.user.id, action: "unsuspend" })}
                                                        className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                                                        style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--accent)"; e.currentTarget.style.color = "var(--accent)"; }}
                                                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                                                    >
                                                        <ShieldCheck size={12} />
                                                        Unsuspend
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => setConfirming({ userId: row.user.id, action: "delete" })}
                                                    className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                                                    style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--danger)"; e.currentTarget.style.color = "var(--danger)"; }}
                                                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                                                >
                                                    <Trash2 size={12} />
                                                    Delete
                                                </button>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            )}
        </div>
        </AuthGuard>
    );
}

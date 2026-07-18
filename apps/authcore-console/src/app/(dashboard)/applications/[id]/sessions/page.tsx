"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { Laptop, Smartphone, Tablet, Monitor } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface DeviceInfo {
    browser: string;
    os: string;
    deviceType: string;
}

interface AppSession {
    id: string;
    userId: string;
    name: string;
    email: string;
    ipAddress: string | null;
    device: DeviceInfo;
    createdAt: string;
    expiresAt: string;
    client: { id: string; name: string; platform: string } | null;
}

function DeviceIcon({ deviceType }: { deviceType: string }) {
    if (deviceType === "mobile") return <Smartphone size={14} />;
    if (deviceType === "tablet") return <Tablet size={14} />;
    return <Monitor size={14} />;
}

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function timeAgo(date: string): string {

    const diff = Date.now() - new Date(date).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    return formatDate(date);
}

export default function ApplicationSessionsPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [sessions, setSessions] = useState<AppSession[]>([]);
    const [loading, setLoading] = useState(true);
    const [revoking, setRevoking] = useState<string | null>(null);
    const [confirmingId, setConfirmingId] = useState<string | null>(null);

    const fetchSessions = () => {
        return api.get<{ sessions: AppSession[] }>(`/applications/${applicationId}/sessions`).then((res) => setSessions(res.data.sessions));
    };

    useEffect(() => {

        if (!user) return;

        fetchSessions().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    const revokeSession = async (s: AppSession) => {

        if (!s.client) return;

        setRevoking(s.id);

        try {
            await api.post(`/clients/${s.client.id}/sessions/${s.id}/revoke`);
            await fetchSessions();
        } finally {
            setRevoking(null);
            setConfirmingId(null);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-7">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                    Sessions
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                    Every end user currently signed in to any OAuth client under this application. Revoking a
                    session immediately invalidates that user&apos;s refresh token — they&apos;ll need to sign in again to continue.
                </p>
            </div>

            {loading ? (
                <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-16 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                    ))}
                </div>
            ) : sessions.length === 0 ? (
                <div className="card p-14 text-center">
                    <Laptop size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                    <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                        No active sessions
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        Sessions appear here once a user signs in to one of this application&apos;s OAuth clients.
                    </p>
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <table className="w-full text-xs">
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>User</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Client</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Device</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>IP address</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Signed in</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Expires</th>
                                <th className="p-3" />
                            </tr>
                        </thead>
                        <tbody>
                            {sessions.map((s) => (
                                <tr key={s.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                    <td className="p-3">
                                        <div style={{ color: "var(--text-primary)" }}>{s.name}</div>
                                        <div style={{ color: "var(--text-tertiary)" }}>{s.email}</div>
                                    </td>
                                    <td className="p-3">
                                        <span className="badge badge-gray">{s.client?.name ?? "—"}</span>
                                    </td>
                                    <td className="p-3">
                                        <div className="flex items-center gap-1.5" style={{ color: "var(--text-secondary)" }}>
                                            <DeviceIcon deviceType={s.device.deviceType} />
                                            {s.device.browser}
                                        </div>
                                        <div style={{ color: "var(--text-tertiary)" }}>{s.device.os}</div>
                                    </td>
                                    <td className="p-3 mono" style={{ color: "var(--text-secondary)" }}>{s.ipAddress ?? "—"}</td>
                                    <td className="p-3" style={{ color: "var(--text-secondary)" }}>{timeAgo(s.createdAt)}</td>
                                    <td className="p-3" style={{ color: "var(--text-tertiary)" }}>{formatDate(s.expiresAt)}</td>
                                    <td className="p-3 text-right">
                                        {confirmingId === s.id ? (
                                            <div className="flex items-center justify-end gap-2">
                                                <span style={{ color: "var(--text-secondary)" }}>Revoke this session?</span>
                                                <button
                                                    onClick={() => revokeSession(s)}
                                                    disabled={revoking === s.id}
                                                    className="px-3 py-1.5 rounded-lg"
                                                    style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}
                                                >
                                                    {revoking === s.id ? "Revoking…" : "Confirm"}
                                                </button>
                                                <button onClick={() => setConfirmingId(null)} className="px-2 py-1.5" style={{ color: "var(--text-secondary)" }}>
                                                    Cancel
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                onClick={() => setConfirmingId(s.id)}
                                                className="px-3 py-1.5 rounded-lg transition-colors"
                                                style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                            >
                                                Revoke
                                            </button>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
        </AuthGuard>
    );
}

"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Laptop, Smartphone, Tablet, Monitor } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Section, EmptyState, TableCard, SkeletonList, InlineConfirm } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { formatDate, timeAgo } from "@/lib/format";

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
        return api
            .get<{ sessions: AppSession[] }>(`/applications/${applicationId}/sessions`)
            .then((res) => setSessions(res.data.sessions));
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

    const users = new Set(sessions.map((s) => s.userId)).size;

    return (
        <AuthGuard>
            <Page width="wide">
                <PageHeader
                    title="Sessions"
                    description="Everyone currently signed in to any OAuth client under this application. Revoking a session invalidates that user's refresh token straight away, so they'll need to sign in again."
                />

                {loading ? (
                    <SkeletonList rows={3} height={56} />
                ) : sessions.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={Laptop}
                            title="No active sessions"
                            description="Sessions appear here once a user signs in to one of this application's OAuth clients."
                        />
                    </Section>
                ) : (
                    <TableCard
                        footer={`${sessions.length} session${sessions.length === 1 ? "" : "s"} · ${users} user${users === 1 ? "" : "s"}`}
                    >
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>User</th>
                                    <th>Client</th>
                                    <th>Device</th>
                                    <th className="hidden lg:table-cell">IP address</th>
                                    <th>Signed in</th>
                                    <th className="hidden md:table-cell">Expires</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {sessions.map((s) => (
                                    <tr key={s.id}>
                                        <td>
                                            <div style={{ color: "var(--color-ink)", fontWeight: 500 }}>{s.name}</div>
                                            <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                                                {s.email}
                                            </div>
                                        </td>
                                        <td>
                                            <Badge>{s.client?.name ?? "—"}</Badge>
                                        </td>
                                        <td>
                                            <div
                                                className="flex items-center gap-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                <span style={{ color: "var(--color-muted)" }}>
                                                    <DeviceIcon deviceType={s.device.deviceType} />
                                                </span>
                                                {s.device.browser}
                                            </div>
                                            <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                                                {s.device.os}
                                            </div>
                                        </td>
                                        <td className="hidden lg:table-cell mono text-xs">{s.ipAddress ?? "—"}</td>
                                        <td className="text-xs">{timeAgo(s.createdAt)}</td>
                                        <td
                                            className="hidden md:table-cell text-xs"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {formatDate(s.expiresAt)}
                                        </td>
                                        <td className="text-right">
                                            <InlineConfirm
                                                confirming={confirmingId === s.id}
                                                busy={revoking === s.id}
                                                label="Revoke"
                                                prompt="Revoke this session?"
                                                busyLabel="Revoking…"
                                                onAsk={() => setConfirmingId(s.id)}
                                                onConfirm={() => revokeSession(s)}
                                                onCancel={() => setConfirmingId(null)}
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableCard>
                )}
            </Page>
        </AuthGuard>
    );
}

// apps/accounts/src/app/dashboard/sessions/page.tsx
"use client";

import { useState, useEffect } from "react";
import { useApi } from "@/hooks/use-api";
import { Smartphone, Monitor, Tablet, Compass, Globe, ChevronRight, Loader2, ShieldAlert } from "lucide-react";
import { AuthGuard } from "@/components/dashboard/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { SessionDetailModal, type SessionDetail } from "@/components/dashboard/session-detail-modal";

function getDeviceIcon(deviceType: string) {
    switch (deviceType) {
        case "mobile":
            return <Smartphone size={16} />;
        case "tablet":
            return <Tablet size={16} />;
        default:
            return <Monitor size={16} />;
    }
}

function getBrowserIcon(browser: string) {
    const name = browser.toLowerCase();
    if (name.includes("safari")) return <Compass size={14} />;
    return <Globe size={14} />;
}

function formatRelativeTime(date: string): string {
    const diff = Date.now() - new Date(date).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} minute${minutes > 1 ? "s" : ""} ago`;
    if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
    return `${days} day${days > 1 ? "s" : ""} ago`;
}

export default function SessionsPage() {
    const api = useApi();
    const { logout } = useAuth();
    const [sessions, setSessions] = useState<SessionDetail[]>([]);
    const [loading, setLoading] = useState(true);
    const [selected, setSelected] = useState<SessionDetail | null>(null);

    const [confirmOthers, setConfirmOthers] = useState(false);
    const [confirmAll, setConfirmAll] = useState(false);
    const [revokingOthers, setRevokingOthers] = useState(false);
    const [revokingAll, setRevokingAll] = useState(false);

    useEffect(() => {
        fetchSessions();
    }, []);

    const fetchSessions = async () => {
        try {
            const res = await api.get("/sessions");
            setSessions(res.data);
        } catch (error) {
            console.error("Failed to fetch sessions", error);
        } finally {
            setLoading(false);
        }
    };

    const revokeSession = async (sessionId: string) => {
        await api.delete(`/sessions/${sessionId}`);
        await fetchSessions();
    };

    const revokeAllOtherSessions = async () => {
        setRevokingOthers(true);
        try {
            await api.delete("/sessions/others");
            setConfirmOthers(false);
            await fetchSessions();
        } finally {
            setRevokingOthers(false);
        }
    };

    const revokeAllSessions = async () => {
        setRevokingAll(true);
        try {
            await api.delete("/sessions/revoke-all-sessions");
            await logout();
        } finally {
            setRevokingAll(false);
        }
    };

    if (loading) {
        return (
            <AuthGuard>
                <div className="p-8 max-w-3xl">
                    <div className="space-y-2">
                        {[1, 2, 3].map((i) => (
                            <div
                                key={i}
                                className="h-20 rounded-xl animate-pulse"
                                style={{ background: "var(--color-hairline-soft)" }}
                            />
                        ))}
                    </div>
                </div>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <div className="p-8 max-w-3xl animate-fade-up">
                <div className="mb-6">
                    <h1 className="text-2xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Sessions & devices
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Manage where you&apos;re signed in across all your devices. Click a session to see its details.
                    </p>
                </div>

                {sessions.length > 1 && (
                    <div className="flex flex-wrap gap-2 mb-5">
                        {confirmOthers ? (
                            <div className="flex items-center gap-2">
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Sign out every other device?
                                </span>
                                <button
                                    onClick={revokeAllOtherSessions}
                                    disabled={revokingOthers}
                                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
                                    style={{ background: "var(--color-surface-card)", color: "var(--color-ink)" }}
                                >
                                    {revokingOthers && <Loader2 size={11} className="animate-spin" />}
                                    Confirm
                                </button>
                                <button
                                    onClick={() => setConfirmOthers(false)}
                                    className="text-xs px-3 py-1.5"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={() => setConfirmOthers(true)}
                                className="btn-secondary"
                                style={{ width: "auto", padding: "8px 14px", fontSize: 13 }}
                            >
                                Sign out all other devices
                            </button>
                        )}

                        {confirmAll ? (
                            <div className="flex items-center gap-2">
                                <span className="text-xs" style={{ color: "var(--color-error)" }}>
                                    This will sign you out everywhere, including here.
                                </span>
                                <button
                                    onClick={revokeAllSessions}
                                    disabled={revokingAll}
                                    className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
                                    style={{
                                        background: "var(--color-error-bg)",
                                        border: "1px solid #fecaca",
                                        color: "var(--color-error)",
                                    }}
                                >
                                    {revokingAll && <Loader2 size={11} className="animate-spin" />}
                                    Confirm
                                </button>
                                <button
                                    onClick={() => setConfirmAll(false)}
                                    className="text-xs px-3 py-1.5"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={() => setConfirmAll(true)}
                                className="flex items-center gap-1.5"
                                style={{
                                    padding: "8px 14px",
                                    fontSize: 13,
                                    borderRadius: "var(--radius-md)",
                                    border: "1px solid #fecaca",
                                    color: "var(--color-error)",
                                }}
                            >
                                <ShieldAlert size={13} />
                                Revoke all sessions
                            </button>
                        )}
                    </div>
                )}

                <div className="space-y-2">
                    {sessions.map((session) => (
                        <button
                            key={session.id}
                            onClick={() => setSelected(session)}
                            className="card-mockup p-4 w-full text-left transition-colors"
                            style={{
                                background: session.isCurrent ? "var(--color-surface-soft)" : "var(--color-canvas)",
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.borderColor = "var(--color-ink)";
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.borderColor = "var(--color-hairline)";
                            }}
                        >
                            <div className="flex items-center justify-between">
                                <div className="flex items-start gap-3">
                                    <div className="mt-0.5" style={{ color: "var(--text-secondary)" }}>
                                        {getDeviceIcon(session.device.deviceType)}
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <span
                                                className="font-medium text-sm"
                                                style={{ color: "var(--text-primary)" }}
                                            >
                                                {session.device.deviceName}
                                            </span>
                                            {session.isCurrent && (
                                                <span className="badge-pill badge-green">Current session</span>
                                            )}
                                        </div>
                                        <div
                                            className="flex items-center gap-3 text-xs"
                                            style={{ color: "var(--text-secondary)" }}
                                        >
                                            <span className="flex items-center gap-1">
                                                {getBrowserIcon(session.device.browser)}
                                                {session.device.browser}
                                            </span>
                                            <span>{session.device.os}</span>
                                            <span>{session.ipAddress}</span>
                                        </div>
                                        <div className="text-xs mt-1" style={{ color: "var(--text-tertiary)" }}>
                                            Last active: {formatRelativeTime(session.lastActive)}
                                        </div>
                                    </div>
                                </div>
                                <ChevronRight size={15} style={{ color: "var(--text-tertiary)", flexShrink: 0 }} />
                            </div>
                        </button>
                    ))}
                </div>

                {sessions.length === 0 && (
                    <div className="text-center py-12" style={{ color: "var(--text-tertiary)" }}>
                        No active sessions found
                    </div>
                )}
            </div>

            <SessionDetailModal session={selected} onClose={() => setSelected(null)} onRevoke={revokeSession} />
        </AuthGuard>
    );
}

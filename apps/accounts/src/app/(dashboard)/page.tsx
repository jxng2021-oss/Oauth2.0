"use client"

import { useEffect, useState } from "react"
import { ShieldCheck, AppWindow, Monitor, AlertCircle } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface ActivityLog {
    id: string;
    action: string;
    status: string;
    ip: string | null;
    createdAt: string;
    details: Record<string, unknown> | null;
}

const ACTION_LABELS: Record<string, string> = {
    LOGIN: "Signed in",
    FAILED_LOGIN: "Failed sign-in attempt",
    TOKEN_ISSUED: "App granted access",
    TOKEN_REVOKED: "Access revoked",
    CONSENT_GRANTED: "App permissions approved",
    CONSENT_REVOKED: "App permissions revoked",
    PASSWORD_CHANGED: "Password changed",
    MFA_ENABLED: "Two-factor authentication enabled",
    MFA_DISABLED: "Two-factor authentication disabled",
    CLIENT_REGISTERED: "New app registered",
};

function timeAgo(date: string): string {

    const diff = Date.now() - new Date(date).getTime();
    const mins = Math.floor(diff / 60000);

    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;

    const hours = Math.floor(mins / 60);
    
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);

    return `${days}d ago`;
}

export default function HomePage() {

    const { user } = useAuth();
    const api = useApi();
    const [activity, setActivity] = useState<ActivityLog[]>([]);
    const [consentCount, setConsentCount] = useState(0);
    const [loadingActivity, setLoadingActivity] = useState(true);

    useEffect(() => {
        
        const load = async () => {

            try {

                const [actRes, consentRes] = await Promise.all([
                    api.get<ActivityLog[]>(`/audit/user/${user?.id}`),
                    api.get<{ id: string }[]>("/users/me/consents"),
                ]);

                setActivity(actRes.data.slice(0, 6));
                setConsentCount(consentRes.data.length);
            } catch {   
                // non-blocking
            } finally {
                setLoadingActivity(false);
            }
        };
        if (user) load();
    }, [user]);

    const greeting = () => {

        const h = new Date().getHours();

        if (h < 12) return "Good morning";
        if (h < 18) return "Good afternoon";
        return "Good evening";
    };

    const displayName = user?.givenName ?? user?.username ?? "there";

    return (
        <AuthGuard>
        <div className="flex-1 p-8 animate-fade-up">
            {/* Header */}
            <div className="mb-8">
            <h1
                className="text-2xl font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                {greeting()}, {displayName}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Here&apos;s an overview of your AuthCore account
            </p>
            </div>

            {/* Stat cards */}
            <div className="grid grid-cols-3 gap-4 mb-6">
            <StatCard
                icon={<AppWindow size={16} style={{ color: "#6366f1" }} />}
                label="Connected apps"
                value={String(consentCount)}
                accent="#6366f1"
            />
            <StatCard
                icon={
                <ShieldCheck
                    size={16}
                    style={{
                    color: user?.mfaEnabled ? "#34d399" : "#f87171",
                    }}
                />
                }
                label="Two-factor auth"
                value={user?.mfaEnabled ? "Enabled" : "Disabled"}
                valueColor={user?.mfaEnabled ? "#34d399" : "#f87171"}
            />
            <StatCard
                icon={<Monitor size={16} style={{ color: "#6366f1" }} />}
                label="Email verified"
                value={user?.emailVerified ? "Verified" : "Unverified"}
                valueColor={user?.emailVerified ? "#34d399" : "#f87171"}
            />
            </div>

            {/* MFA nudge */}
            {!user?.mfaEnabled && (
            <div
                className="rounded-xl p-4 mb-6 flex items-start gap-3 animate-fade-up-delay"
                style={{
                background: "rgba(248,113,113,0.06)",
                border: "1px solid rgba(248,113,113,0.15)",
                }}
            >
                <AlertCircle
                size={16}
                className="mt-0.5 flex-shrink-0"
                style={{ color: "#f87171" }}
                />
                <div>
                <p
                    className="text-sm font-medium mb-0.5"
                    style={{ color: "#f87171" }}
                >
                    Your account is less secure
                </p>
                <p className="text-xs" style={{ color: "rgba(255,255,255,0.4)" }}>
                    Enable two-factor authentication to protect your account from
                    unauthorised access.
                </p>
                </div>
            </div>
            )}

            {/* Recent activity */}
            <div
            className="rounded-xl p-5 animate-fade-up-delay-2"
            style={{
                background: "rgba(255,255,255,0.02)",
                border: "1px solid rgba(255,255,255,0.06)",
            }}
            >
            <h2
                className="text-sm font-medium mb-4"
                style={{ color: "var(--text-secondary)" }}
            >
                Recent activity
            </h2>

            {loadingActivity ? (
                <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                    <div
                    key={i}
                    className="h-9 rounded-lg animate-pulse"
                    style={{ background: "rgba(255,255,255,0.03)" }}
                    />
                ))}
                </div>
            ) : activity.length === 0 ? (
                <p className="text-sm" style={{ color: "var(--text-tertiary)" }}>
                No recent activity
                </p>
            ) : (
                <div className="space-y-1">
                {activity.map((log) => (
                    <div
                    key={log.id}
                    className="flex items-center justify-between py-2.5 px-3 rounded-lg transition-colors"
                    style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}
                    onMouseEnter={(e) => {
                        e.currentTarget.style.background = "rgba(255,255,255,0.02)";
                    }}
                    onMouseLeave={(e) => {
                        e.currentTarget.style.background = "transparent";
                    }}
                    >
                    <div className="flex items-center gap-3">
                        <div
                        className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                        style={{
                            background:
                            log.status === "success" ? "#34d399" : "#f87171",
                        }}
                        />
                        <div>
                        <p
                            className="text-sm"
                            style={{ color: "var(--text-primary)" }}
                        >
                            {ACTION_LABELS[log.action] ?? log.action}
                        </p>
                        {log.ip && (
                            <p
                            className="text-xs"
                            style={{ color: "var(--text-tertiary)" }}
                            >
                            {log.ip}
                            </p>
                        )}
                        </div>
                    </div>
                    <span
                        className="text-xs flex-shrink-0"
                        style={{ color: "var(--text-tertiary)" }}
                    >
                        {timeAgo(log.createdAt)}
                    </span>
                    </div>
                ))}
                </div>
            )}
            </div>
        </div>
        </AuthGuard>
    );
    }

    function StatCard({
    icon,
    label,
    value,
    accent,
    valueColor,
    }: {
    icon: React.ReactNode;
    label: string;
    value: string;
    accent?: string;
    valueColor?: string;
    }) {
    return (
        <div
        className="rounded-xl p-4"
        style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        <div className="flex items-center gap-2 mb-3">
            {icon}
            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
            {label}
            </span>
        </div>
        <p
            className="text-xl font-semibold"
            style={{ color: valueColor ?? "var(--text-primary)" }}
        >
            {value}
        </p>
        </div>
    );
}
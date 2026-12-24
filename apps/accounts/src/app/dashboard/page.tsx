"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, AppWindow, Monitor, AlertCircle, ArrowRight } from "lucide-react";
import { AuthGuard } from "@/components/dashboard/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { describeActivity, filterUserFacingActivity, type ActivityLogEntry } from "@/lib/activity-log";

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
    const [activity, setActivity] = useState<ActivityLogEntry[]>([]);
    const [consentCount, setConsentCount] = useState(0);
    const [loadingActivity, setLoadingActivity] = useState(true);

    useEffect(() => {
        const load = async () => {
            try {
                const [actRes, consentRes] = await Promise.all([
                    api.get<ActivityLogEntry[]>(`/audit/mine`, { params: { limit: 50 } }),
                    api.get<{ id: string }[]>("/users/me/consents"),
                ]);

                setActivity(filterUserFacingActivity(actRes.data).slice(0, 6));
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
                    <h1 className="text-2xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        {greeting()}, {displayName}
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Here&apos;s an overview of your AuthCore account
                    </p>
                </div>

                {/* Stat cards */}
                <div className="grid grid-cols-3 gap-4 mb-6">
                    <StatCard
                        icon={<AppWindow size={16} style={{ color: "var(--color-ink)" }} />}
                        label="Connected apps"
                        value={String(consentCount)}
                        accent="var(--color-ink)"
                    />
                    <StatCard
                        icon={
                            <ShieldCheck
                                size={16}
                                style={{
                                    color: user?.mfaEnabled ? "var(--color-success)" : "var(--color-error)",
                                }}
                            />
                        }
                        label="Two-factor auth"
                        value={user?.mfaEnabled ? "Enabled" : "Disabled"}
                        valueColor={user?.mfaEnabled ? "var(--color-success)" : "var(--color-error)"}
                    />
                    <StatCard
                        icon={<Monitor size={16} style={{ color: "var(--color-ink)" }} />}
                        label="Email verified"
                        value={user?.emailVerified ? "Verified" : "Unverified"}
                        valueColor={user?.emailVerified ? "var(--color-success)" : "var(--color-error)"}
                    />
                </div>

                {/* MFA nudge */}
                {!user?.mfaEnabled && (
                    <div
                        className="rounded-xl p-4 mb-6 flex items-start gap-3 animate-fade-up-delay"
                        style={{
                            background: "var(--color-error-bg)",
                            border: "1px solid #fecaca",
                        }}
                    >
                        <AlertCircle size={16} className="mt-0.5 shrink-0" style={{ color: "var(--color-error)" }} />
                        <div>
                            <p className="text-sm font-medium mb-0.5" style={{ color: "var(--color-error)" }}>
                                Your account is less secure
                            </p>
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                Enable two-factor authentication to protect your account from unauthorised access.
                            </p>
                        </div>
                    </div>
                )}

                {/* Recent activity */}
                <div className="card-mockup p-5 animate-fade-up-delay-2">
                    <h2
                        className="text-sm font-medium mb-4 flex items-center justify-between"
                        style={{ color: "var(--text-secondary)" }}
                    >
                        Recent activity
                        <Link
                            href="/dashboard/activity"
                            className="text-xs font-normal flex items-center gap-1 transition-colors"
                            style={{ color: "var(--color-ink)" }}
                        >
                            View all
                            <ArrowRight size={12} />
                        </Link>
                    </h2>

                    {loadingActivity ? (
                        <div className="space-y-3">
                            {[1, 2, 3].map((i) => (
                                <div
                                    key={i}
                                    className="h-9 rounded-lg animate-pulse"
                                    style={{ background: "var(--color-hairline-soft)" }}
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
                                    style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                    onMouseEnter={(e) => {
                                        e.currentTarget.style.background = "var(--color-surface-soft)";
                                    }}
                                    onMouseLeave={(e) => {
                                        e.currentTarget.style.background = "transparent";
                                    }}
                                >
                                    <div className="flex items-center gap-3">
                                        <div
                                            className="w-1.5 h-1.5 rounded-full shrink-0"
                                            style={{
                                                background:
                                                    log.status === "SUCCESS"
                                                        ? "var(--color-success)"
                                                        : "var(--color-error)",
                                            }}
                                        />
                                        <div>
                                            <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                                                {describeActivity(log)}
                                            </p>
                                            {log.ip && (
                                                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                    {log.ip}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <span className="text-xs shrink-0" style={{ color: "var(--text-tertiary)" }}>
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
        <div className="card-mockup p-4">
            <div className="flex items-center gap-2 mb-3">
                {icon}
                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {label}
                </span>
            </div>
            <p className="text-xl font-semibold" style={{ color: valueColor ?? "var(--text-primary)" }}>
                {value}
            </p>
        </div>
    );
}

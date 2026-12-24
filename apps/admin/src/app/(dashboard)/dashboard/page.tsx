"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { Sparkline } from "@/components/sparkline";

interface Stats {
    users: { total: number; active: number };
    applications: number;
    oauthClients: number;
    tokens: number;
    auditLogs: number;
}

interface Trends {
    days: string[];
    signups: number[];
    logins: number[];
    newApplications: number[];
}

function StatCard({ label, value }: { label: string; value: number | string }) {
    return (
        <div className="card p-5">
            <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                {label}
            </p>
            <p className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                {value}
            </p>
        </div>
    );
}

export default function AdminDashboardPage() {
    const api = useApi();
    const { user, roles, hasPermission } = useAuth();
    const [stats, setStats] = useState<Stats | null>(null);
    const [trends, setTrends] = useState<Trends | null>(null);

    useEffect(() => {
        if (!hasPermission("authcore.analytics.read")) return;
        api.get<Stats>("/internal-admin/stats")
            .then((res) => setStats(res.data))
            .catch(() => {});
        api.get<Trends>("/internal-admin/stats/trends")
            .then((res) => setTrends(res.data))
            .catch(() => {});
    }, [api, hasPermission]);

    return (
        <div className="p-7 fade-up">
            <h1 className="text-lg font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                Welcome, {user?.givenName ?? user?.username ?? "Administrator"}
            </h1>
            <p className="text-xs mb-6" style={{ color: "var(--text-secondary)" }}>
                Signed in with: {roles.map((r) => r.name).join(", ") || "no internal roles"}
            </p>

            {stats && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-7">
                    <StatCard label="Total users" value={stats.users.total} />
                    <StatCard label="Active users" value={stats.users.active} />
                    <StatCard label="Applications" value={stats.applications} />
                    <StatCard label="OAuth clients" value={stats.oauthClients} />
                    <StatCard label="Access tokens issued" value={stats.tokens} />
                    <StatCard label="Audit log entries" value={stats.auditLogs} />
                </div>
            )}

            {trends && (
                <div>
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                            Growth
                        </h2>
                        <Link
                            href="/analytics"
                            className="flex items-center gap-1 text-xs"
                            style={{ color: "var(--accent)" }}
                        >
                            View full analytics <ArrowRight size={12} />
                        </Link>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <Sparkline label="New signups" days={trends.days} data={trends.signups} colorKey="blue" />
                        <Sparkline label="Logins" days={trends.days} data={trends.logins} colorKey="aqua" />
                        <Sparkline
                            label="New applications"
                            days={trends.days}
                            data={trends.newApplications}
                            colorKey="blue"
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

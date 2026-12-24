"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";

interface Health {
    database: string;
    redis: string;
    activeSigningKeys: number;
    checkedAt: string;
}

function StatusBadge({ status }: { status: string }) {
    return <span className={status === "healthy" ? "badge badge-green" : "badge badge-red"}>{status}</span>;
}

export default function SystemHealthPage() {
    const api = useApi();
    const [health, setHealth] = useState<Health | null>(null);

    useEffect(() => {
        api.get<Health>("/internal-admin/system-health")
            .then((res) => setHealth(res.data))
            .catch(() => {});
    }, [api]);

    if (!health)
        return (
            <div className="p-7 text-xs" style={{ color: "var(--text-tertiary)" }}>
                Loading…
            </div>
        );

    return (
        <div className="p-7 fade-up max-w-lg">
            <PageHeader
                title="System Health"
                description={`Last checked ${new Date(health.checkedAt).toLocaleString()}`}
            />

            <div className="card p-5 space-y-3 text-xs">
                <div className="flex justify-between">
                    <span style={{ color: "var(--text-tertiary)" }}>Database</span>
                    <StatusBadge status={health.database} />
                </div>
                <div className="flex justify-between">
                    <span style={{ color: "var(--text-tertiary)" }}>Redis</span>
                    <StatusBadge status={health.redis} />
                </div>
                <div className="flex justify-between">
                    <span style={{ color: "var(--text-tertiary)" }}>Active signing keys</span>
                    <span style={{ color: "var(--text-primary)" }}>{health.activeSigningKeys}</span>
                </div>
            </div>
        </div>
    );
}

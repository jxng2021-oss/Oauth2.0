"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";

interface Analytics {
    signupsLast30d: number;
    loginsLast30d: number;
    activeApplications: number;
    activeOAuthClients: number;
}

function Card({ label, value }: { label: string; value: number }) {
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

export default function AnalyticsPage() {
    const api = useApi();
    const [data, setData] = useState<Analytics | null>(null);

    useEffect(() => {
        api.get<Analytics>("/internal-admin/analytics")
            .then((res) => setData(res.data))
            .catch(() => {});
    }, [api]);

    return (
        <div className="p-7 fade-up">
            <PageHeader title="Analytics" description="Platform-wide activity over the last 30 days." />

            {data && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <Card label="Signups (30d)" value={data.signupsLast30d} />
                    <Card label="Logins (30d)" value={data.loginsLast30d} />
                    <Card label="Active applications" value={data.activeApplications} />
                    <Card label="Active OAuth clients" value={data.activeOAuthClients} />
                </div>
            )}
        </div>
    );
}

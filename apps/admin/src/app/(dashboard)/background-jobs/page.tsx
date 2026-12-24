"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";

interface Job {
    name: string;
    description: string;
    schedule: string;
}

export default function BackgroundJobsPage() {
    const api = useApi();
    const [jobs, setJobs] = useState<Job[]>([]);

    useEffect(() => {
        api.get("/internal-admin/jobs")
            .then((res) => setJobs(res.data.jobs))
            .catch(() => {});
    }, [api]);

    return (
        <div className="p-7 fade-up max-w-2xl">
            <PageHeader title="Background Jobs" description="Scheduled jobs that run inside the AuthCore server." />

            <div className="space-y-3">
                {jobs.map((j) => (
                    <div key={j.name} className="card p-5">
                        <h3 className="text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                            {j.name}
                        </h3>
                        <p className="text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                            {j.description}
                        </p>
                        <span className="badge badge-gray">{j.schedule}</span>
                    </div>
                ))}
            </div>
        </div>
    );
}

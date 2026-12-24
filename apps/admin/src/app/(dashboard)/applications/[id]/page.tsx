"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";

interface ApplicationDetail {
    id: string;
    name: string;
    description: string | null;
    isActive: boolean;
    createdAt: string;
    owner: { id: string; email: string };
    workspace: { id: string; name: string };
    oauthClients: { id: string; name: string; clientId: string; enabled: boolean }[];
}

export default function ApplicationDetailPage() {
    const { id } = useParams<{ id: string }>();
    const router = useRouter();
    const api = useApi();
    const { hasPermission } = useAuth();

    const [app, setApp] = useState<ApplicationDetail | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback(() => {
        api.get<ApplicationDetail>(`/internal-admin/applications/${id}`)
            .then((res) => setApp(res.data))
            .catch(() => {});
    }, [api, id]);

    useEffect(() => {
        load();
    }, [load]);

    if (!app)
        return (
            <div className="p-7 text-xs" style={{ color: "var(--text-tertiary)" }}>
                Loading…
            </div>
        );

    const runAction = async (action: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await action();
            load();
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="p-7 fade-up max-w-3xl">
            <button
                onClick={() => router.push("/applications")}
                className="flex items-center gap-1.5 text-xs mb-4"
                style={{ color: "var(--text-secondary)" }}
            >
                <ArrowLeft size={13} /> Back to Applications
            </button>

            <div className="flex items-center justify-between mb-5">
                <div>
                    <h1 className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                        {app.name}
                    </h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Owned by {app.owner.email} · {app.workspace.name}
                    </p>
                </div>
                <span className={app.isActive ? "badge badge-green" : "badge badge-red"}>
                    {app.isActive ? "Active" : "Disabled"}
                </span>
            </div>

            <div className="card p-5 mb-4">
                <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                    OAuth Clients
                </h3>
                {app.oauthClients.length === 0 ? (
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        None registered.
                    </p>
                ) : (
                    app.oauthClients.map((c) => (
                        <div
                            key={c.id}
                            className="flex items-center justify-between py-1.5 text-xs"
                            style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                        >
                            <span style={{ color: "var(--text-primary)" }}>{c.name}</span>
                            <span className="mono" style={{ color: "var(--text-tertiary)" }}>
                                {c.clientId}
                            </span>
                            <span className={c.enabled ? "badge badge-green" : "badge badge-gray"}>
                                {c.enabled ? "Enabled" : "Disabled"}
                            </span>
                        </div>
                    ))
                )}
            </div>

            {hasPermission("authcore.applications.update") && (
                <div className="card p-5">
                    <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                        Actions
                    </h3>
                    <div className="flex flex-wrap gap-2">
                        {app.isActive ? (
                            <button
                                className="btn-secondary"
                                disabled={busy}
                                onClick={() => runAction(() => api.post(`/internal-admin/applications/${id}/disable`))}
                            >
                                Disable Application
                            </button>
                        ) : (
                            <button
                                className="btn-secondary"
                                disabled={busy}
                                onClick={() => runAction(() => api.post(`/internal-admin/applications/${id}/enable`))}
                            >
                                Enable Application
                            </button>
                        )}
                        {hasPermission("authcore.applications.delete") && (
                            <button
                                className="btn-danger"
                                disabled={busy}
                                onClick={() => {
                                    if (confirm("Permanently delete this application and all its OAuth clients?")) {
                                        runAction(() => api.delete(`/internal-admin/applications/${id}`)).then(() =>
                                            router.push("/applications")
                                        );
                                    }
                                }}
                            >
                                Delete Application
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

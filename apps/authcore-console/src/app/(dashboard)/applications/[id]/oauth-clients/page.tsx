"use client"

import { useState, useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { Plus, Link2 } from "lucide-react"
import axios from "axios"
import { AuthGuard } from "@/components/auth-guard"
import { ForbiddenPage } from "@/components/forbidden-page"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { platformLabel } from "@/lib/oauth-client-options"
import Link from "next/link"

interface OAuthClientSummary {
    id: string;
    name: string;
    platform: string;
    clientId: string;
    enabled: boolean;
    clientType: string;
    createdAt: string;
}

export default function OAuthClientsPage() {

    const params = useParams();
    const router = useRouter();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [clients, setClients] = useState<OAuthClientSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [forbidden, setForbidden] = useState(false);

    useEffect(() => {

        if (!user) return;

        api.get<OAuthClientSummary[]>(`/applications/${applicationId}/oauth-clients`)
            .then((res) => setClients(res.data))
            .catch((err: unknown) => {
                if (axios.isAxiosError(err) && err.response?.status === 403) {
                    setForbidden(true);
                }
            })
            .finally(() => setLoading(false));
    }, [user, applicationId]);

    if (forbidden) {
        return (
            <AuthGuard>
                <ForbiddenPage message="You don't have permission to view this application's OAuth clients." />
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-7">
            <div>
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                OAuth Clients
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                Each platform (Web, iOS, Android, ...) that authenticates against this application gets its own
                OAuth client with its own credentials and settings.
                </p>
            </div>
            <Link href={`/applications/${applicationId}/oauth-clients/new`} className="btn-primary">
                <Plus size={14} />
                Create OAuth Client
            </Link>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : clients.length === 0 ? (
            <div className="card p-14 text-center">
                <Link2 size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No OAuth clients yet
                </p>
                <p className="text-xs mb-4" style={{ color: "var(--text-tertiary)" }}>
                Create one for each platform that will authenticate against this application
                </p>
                <Link href={`/applications/${applicationId}/oauth-clients/new`} className="btn-primary">
                <Plus size={13} />
                Create OAuth Client
                </Link>
            </div>
            ) : (
            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Name</th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Platform</th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Client ID</th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Type</th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {clients.map((client) => (
                            <tr
                                key={client.id}
                                onClick={() => router.push(`/applications/${applicationId}/oauth-clients/${client.id}`)}
                                className="cursor-pointer transition-colors"
                                style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                            >
                                <td className="p-3 font-medium" style={{ color: "var(--text-primary)" }}>
                                    {client.name}
                                </td>
                                <td className="p-3">
                                    <span className="badge badge-gray">{platformLabel(client.platform)}</span>
                                </td>
                                <td className="p-3 mono" style={{ color: "var(--text-secondary)" }}>
                                    {client.clientId.slice(0, 8)}…
                                </td>
                                <td className="p-3">
                                    <span className={`badge ${client.clientType === "CONFIDENTIAL" ? "badge-purple" : "badge-gray"}`}>
                                        {client.clientType === "CONFIDENTIAL" ? "Confidential" : "Public"}
                                    </span>
                                </td>
                                <td className="p-3">
                                    <span className={`badge ${client.enabled ? "badge-green" : "badge-amber"}`}>
                                        {client.enabled ? "Enabled" : "Disabled"}
                                    </span>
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

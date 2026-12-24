"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { Plus, Link2 } from "lucide-react";
import axios from "axios";
import { AuthGuard } from "@/components/auth-guard";
import { ForbiddenPage } from "@/components/forbidden-page";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { platformLabel } from "@/lib/oauth-client-options";
import Link from "next/link";
import { Page, PageHeader, Section, EmptyState, TableCard, Status, SkeletonList } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";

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

    const newHref = `/applications/${applicationId}/oauth-clients/new`;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="OAuth clients"
                    description="Each platform that signs users in to this application (web, iOS, Android, a CLI…) gets its own client with its own credentials and settings."
                    actions={
                        <Link href={newHref} className="btn-primary">
                            <Plus size={15} /> New client
                        </Link>
                    }
                />

                {loading ? (
                    <SkeletonList rows={3} height={52} />
                ) : clients.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={Link2}
                            title="No OAuth clients yet"
                            description="Create one for each platform that will authenticate against this application."
                            action={
                                <Link href={newHref} className="btn-primary">
                                    <Plus size={15} /> New client
                                </Link>
                            }
                        />
                    </Section>
                ) : (
                    <TableCard footer={`${clients.length} client${clients.length === 1 ? "" : "s"}`}>
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Name</th>
                                    <th>Client ID</th>
                                    <th>Type</th>
                                    <th>Status</th>
                                    <th className="hidden md:table-cell">Created</th>
                                </tr>
                            </thead>
                            <tbody>
                                {clients.map((client) => (
                                    <tr
                                        key={client.id}
                                        onClick={() =>
                                            router.push(`/applications/${applicationId}/oauth-clients/${client.id}`)
                                        }
                                        className="cursor-pointer"
                                    >
                                        <td>
                                            <div style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                                                {client.name}
                                            </div>
                                            <div className="text-xs mt-0.5" style={{ color: "var(--color-muted)" }}>
                                                {platformLabel(client.platform)}
                                            </div>
                                        </td>
                                        <td>
                                            <code className="mono text-xs" style={{ color: "var(--color-body)" }}>
                                                {client.clientId.slice(0, 12)}…
                                            </code>
                                        </td>
                                        <td>
                                            <Badge tone={client.clientType === "CONFIDENTIAL" ? "purple" : "neutral"}>
                                                {client.clientType === "CONFIDENTIAL" ? "Confidential" : "Public"}
                                            </Badge>
                                        </td>
                                        <td>
                                            <Status tone={client.enabled ? "lime" : "amber"}>
                                                {client.enabled ? "Enabled" : "Disabled"}
                                            </Status>
                                        </td>
                                        <td
                                            className="hidden md:table-cell text-xs"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {formatDate(client.createdAt)}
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

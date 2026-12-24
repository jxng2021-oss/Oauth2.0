"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Plus, Webhook as WebhookIcon, Trash2 } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import Link from "next/link";
import { Page, PageHeader, Section, EmptyState, Status, SkeletonList, InlineConfirm } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { formatDate, timeAgo } from "@/lib/format";

interface WebhookSubscription {
    id: string;
    name: string;
    description: string | null;
    url: string;
    events: string[];
    lastDeliveryAt: string | null;
    lastResponseStatus: number | null;
    createdAt: string;
    client: { id: string; name: string; platform: string };
}

export default function ApplicationWebhooksPage() {
    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [webhooks, setWebhooks] = useState<WebhookSubscription[]>([]);
    const [loading, setLoading] = useState(true);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [confirmingId, setConfirmingId] = useState<string | null>(null);

    const fetchWebhooks = () => {
        return api
            .get<WebhookSubscription[]>(`/applications/${applicationId}/webhooks`)
            .then((res) => setWebhooks(res.data));
    };

    useEffect(() => {
        if (!user) return;

        fetchWebhooks().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    const deleteWebhook = async (hook: WebhookSubscription) => {
        setDeleting(hook.id);

        try {
            await api.delete(`/clients/${hook.client.id}/webhooks/${hook.id}`);
            await fetchWebhooks();
        } finally {
            setDeleting(null);
            setConfirmingId(null);
        }
    };

    const newHref = `/applications/${applicationId}/webhooks/new`;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="Webhooks"
                    description="Get a signed HTTP POST whenever a subscribed event happens on any OAuth client under this application."
                    actions={
                        <Link href={newHref} className="btn-primary">
                            <Plus size={15} /> New webhook
                        </Link>
                    }
                />

                {loading ? (
                    <SkeletonList rows={3} height={96} />
                ) : webhooks.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={WebhookIcon}
                            title="No webhooks yet"
                            description="Create one to get notified when users sign in, consent or are updated, with no polling."
                            action={
                                <Link href={newHref} className="btn-primary">
                                    <Plus size={15} /> New webhook
                                </Link>
                            }
                        />
                    </Section>
                ) : (
                    <div className="flex flex-col gap-3">
                        {webhooks.map((hook) => {
                            const ok =
                                hook.lastResponseStatus !== null &&
                                hook.lastResponseStatus >= 200 &&
                                hook.lastResponseStatus < 300;
                            return (
                                <div key={hook.id} className="card p-5">
                                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span
                                                    className="text-sm"
                                                    style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                                >
                                                    {hook.name}
                                                </span>
                                                <Badge>{hook.client.name}</Badge>
                                            </div>
                                            {hook.description && (
                                                <p className="text-xs mt-1" style={{ color: "var(--color-muted)" }}>
                                                    {hook.description}
                                                </p>
                                            )}
                                            <div className="flex items-center gap-2 mt-2.5 min-w-0">
                                                <span
                                                    className="mono text-[10px] px-1.5 py-0.5 rounded"
                                                    style={{
                                                        background: "var(--brand-soft)",
                                                        color: "var(--accent)",
                                                        border: "1px solid var(--brand-border)",
                                                    }}
                                                >
                                                    POST
                                                </span>
                                                <code
                                                    className="mono text-xs break-all"
                                                    style={{ color: "var(--color-body)" }}
                                                >
                                                    {hook.url}
                                                </code>
                                            </div>
                                        </div>
                                        <InlineConfirm
                                            confirming={confirmingId === hook.id}
                                            busy={deleting === hook.id}
                                            label="Delete"
                                            icon={<Trash2 size={13} />}
                                            prompt="Delete this webhook?"
                                            busyLabel="Deleting…"
                                            onAsk={() => setConfirmingId(hook.id)}
                                            onConfirm={() => deleteWebhook(hook)}
                                            onCancel={() => setConfirmingId(null)}
                                        />
                                    </div>

                                    <div className="flex items-center gap-1.5 flex-wrap mt-4">
                                        {hook.events.map((event) => (
                                            <span
                                                key={event}
                                                className="badge badge-gray mono"
                                                style={{ fontSize: 10.5 }}
                                            >
                                                {event}
                                            </span>
                                        ))}
                                    </div>

                                    <div
                                        className="flex flex-wrap items-center gap-x-5 gap-y-2 mt-4 pt-4 text-xs"
                                        style={{
                                            borderTop: "1px solid var(--color-hairline-soft)",
                                            color: "var(--color-muted)",
                                        }}
                                    >
                                        <span>Created {formatDate(hook.createdAt)}</span>
                                        <span>
                                            Last delivery {hook.lastDeliveryAt ? timeAgo(hook.lastDeliveryAt) : "never"}
                                        </span>
                                        {hook.lastResponseStatus !== null && (
                                            <Status tone={ok ? "green" : "red"}>
                                                {ok ? `${hook.lastResponseStatus} OK` : hook.lastResponseStatus}
                                            </Status>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Page>
        </AuthGuard>
    );
}

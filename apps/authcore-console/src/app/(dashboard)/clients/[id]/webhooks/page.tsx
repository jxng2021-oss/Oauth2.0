"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { Plus, Webhook as WebhookIcon, Trash2 } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import Link from "next/link"

interface WebhookSubscription {
    id: string;
    name: string;
    description: string | null;
    url: string;
    events: string[];
    lastDeliveryAt: string | null;
    lastResponseStatus: number | null;
    createdAt: string;
}

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function timeAgo(date: string): string {

    const diff = Date.now() - new Date(date).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
    if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
    if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
    return formatDate(date);
}

function responseBadge(status: number | null) {

    if (status === null) return <span className="badge badge-red">No response</span>;
    if (status >= 200 && status < 300) return <span className="badge badge-green">{status} OK</span>;
    return <span className="badge badge-red">{status}</span>;
}

export default function ClientWebhooksPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const clientId = params.id as string;

    const [webhooks, setWebhooks] = useState<WebhookSubscription[]>([]);
    const [loading, setLoading] = useState(true);
    const [deleting, setDeleting] = useState<string | null>(null);
    const [confirmingId, setConfirmingId] = useState<string | null>(null);

    const fetchWebhooks = () => {
        return api.get<WebhookSubscription[]>(`/clients/${clientId}/webhooks`).then((res) => setWebhooks(res.data));
    };

    useEffect(() => {

        if (!user) return;

        fetchWebhooks().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, clientId]);

    const deleteWebhook = async (id: string) => {

        setDeleting(id);

        try {
            await api.delete(`/clients/${clientId}/webhooks/${id}`);
            await fetchWebhooks();
        } finally {
            setDeleting(null);
            setConfirmingId(null);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-7">
            <div>
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Webhooks
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                Get an HTTP POST whenever a subscribed event happens on this application — no polling required.
                </p>
            </div>
            <Link href={`/clients/${clientId}/webhooks/new`} className="btn-primary">
                <Plus size={14} />
                Create Webhook
            </Link>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                <div key={i} className="h-24 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : webhooks.length === 0 ? (
            <div className="card p-14 text-center">
                <WebhookIcon size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No webhooks yet
                </p>
                <p className="text-xs mb-4" style={{ color: "var(--text-tertiary)" }}>
                Create one to get notified when events happen on this application
                </p>
                <Link href={`/clients/${clientId}/webhooks/new`} className="btn-primary">
                <Plus size={13} />
                Create Webhook
                </Link>
            </div>
            ) : (
            <div className="space-y-2">
                {webhooks.map((hook) => (
                <div key={hook.id} className="card p-4">
                    <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                        >
                        <WebhookIcon size={15} />
                        </div>
                        <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                            <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                            {hook.name}
                            </p>
                        </div>
                        {hook.description && (
                            <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                            {hook.description}
                            </p>
                        )}
                        <code className="mono text-xs break-all" style={{ color: "var(--text-tertiary)" }}>
                            {hook.url}
                        </code>
                        </div>
                    </div>

                    {confirmingId === hook.id ? (
                        <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Delete this webhook?</span>
                        <button
                            onClick={() => deleteWebhook(hook.id)}
                            disabled={deleting === hook.id}
                            className="text-xs px-3 py-1.5 rounded-lg"
                            style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}
                        >
                            {deleting === hook.id ? "Deleting…" : "Confirm"}
                        </button>
                        <button onClick={() => setConfirmingId(null)} className="text-xs px-2 py-1.5" style={{ color: "var(--text-secondary)" }}>
                            Cancel
                        </button>
                        </div>
                    ) : (
                        <button
                        onClick={() => setConfirmingId(hook.id)}
                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg shrink-0 transition-colors"
                        style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--danger)"; e.currentTarget.style.color = "var(--danger)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--border)"; e.currentTarget.style.color = "var(--text-secondary)"; }}
                        >
                        <Trash2 size={12} />
                        Delete
                        </button>
                    )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap mt-3">
                    {hook.events.map((event) => (
                        <span key={event} className="badge badge-gray mono" style={{ fontSize: 10 }}>
                        {event}
                        </span>
                    ))}
                    </div>

                    <div className="flex items-center gap-4 mt-3 pt-3 text-xs" style={{ borderTop: "1px solid var(--color-hairline-soft)", color: "var(--text-tertiary)" }}>
                    <span>Created {formatDate(hook.createdAt)}</span>
                    <span>Last delivery {hook.lastDeliveryAt ? timeAgo(hook.lastDeliveryAt) : "Never"}</span>
                    {hook.lastResponseStatus !== null && responseBadge(hook.lastResponseStatus)}
                    </div>
                </div>
                ))}
            </div>
            )}
        </div>
        </AuthGuard>
    );
}

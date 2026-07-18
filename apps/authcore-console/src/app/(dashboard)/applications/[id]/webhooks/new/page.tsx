"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { ArrowLeft, Loader2, Copy, Check } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useApi } from "@/hooks/use-api"
import { platformLabel } from "@/lib/oauth-client-options"
import Link from "next/link"
import axios from "axios"

interface OAuthClientSummary {
    id: string;
    name: string;
    platform: string;
}

// Only events that are actually wired up to a real code path are selectable —
// the WebhookEvent type also has user.created/updated/deleted/login/logout, but
// nothing in the backend fires those yet, so offering them here would silently
// never deliver.
const EVENT_GROUPS = [
    {
        label: "This Application",
        events: [
            { value: "client.created", desc: "This application was registered" },
            { value: "client.updated", desc: "This application's settings changed" },
            { value: "client.deleted", desc: "This application was deactivated" },
        ],
    },
    {
        label: "Tokens & Consent",
        events: [
            { value: "token.issued", desc: "A user completed the OAuth flow for this application" },
            { value: "token.refreshed", desc: "An access token was refreshed" },
            { value: "token.revoked", desc: "A token was revoked" },
            { value: "consent.granted", desc: "A user approved access for this application" },
            { value: "consent.revoked", desc: "A user revoked access for this application" },
            { value: "consent.suspended", desc: "A developer suspended a user's access to this application" },
            { value: "consent.unsuspended", desc: "A developer restored a user's access to this application" },
            { value: "consent.deleted", desc: "A developer permanently removed a user's consent record" },
        ],
    },
];

export default function NewApplicationWebhookPage() {

    const params = useParams();
    const api = useApi();

    const applicationId = params.id as string;
    const backHref = `/applications/${applicationId}/webhooks`;

    const [clients, setClients] = useState<OAuthClientSummary[]>([]);
    const [clientId, setClientId] = useState("");
    const [form, setForm] = useState({ name: "", description: "", url: "" });
    const [selectedEvents, setSelectedEvents] = useState<Set<string>>(new Set(["client.created", "token.issued"]));
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [created, setCreated] = useState<{ id: string; secret: string } | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        api.get<OAuthClientSummary[]>(`/applications/${applicationId}/oauth-clients`)
            .then((res) => {
                setClients(res.data);
                if (res.data.length > 0) setClientId(res.data[0].id);
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [applicationId]);

    const toggleEvent = (event: string) => {

        setSelectedEvents((prev) => {

            const next = new Set(prev);

            if (next.has(event)) next.delete(event);
            else next.add(event);

            return next;
        });
    };

    const copySecret = async () => {

        if (!created) return;

        await navigator.clipboard.writeText(created.secret);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();

        if (!form.name.trim()) {
            setError("Name is required.");
            return;
        }

        if (!form.url.trim()) {
            setError("Endpoint URL is required.");
            return;
        }

        if (!clientId) {
            setError("Select an OAuth client.");
            return;
        }

        if (selectedEvents.size === 0) {
            setError("Select at least one event.");
            return;
        }

        setLoading(true);
        setError("");

        try {

            const res = await api.post<{ id: string; secret: string }>(`/clients/${clientId}/webhooks`, {
                name: form.name,
                description: form.description || undefined,
                url: form.url,
                events: Array.from(selectedEvents),
            });

            setCreated({ id: res.data.id, secret: res.data.secret });
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to create webhook.");
            }
        } finally {
            setLoading(false);
        }
    };

    if (created) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7 fade-up max-w-xl mx-auto">
                <div className="card p-6" style={{ borderColor: "var(--success)", background: "var(--success-bg)" }}>
                    <div className="flex items-center gap-2 mb-4">
                    <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "var(--success-bg)" }}>
                        <Check size={14} style={{ color: "var(--success)" }} />
                    </div>
                    <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                        Webhook created
                    </h2>
                    </div>

                    <div className="rounded-lg p-3 mb-4" style={{ background: "var(--warning-bg)", border: "1px solid var(--warning)" }}>
                    <p className="text-xs font-medium mb-1" style={{ color: "var(--warning)" }}>
                        This signing secret will only be shown once
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Use it to verify the <code className="mono">X-Webhook-Signature</code> header on incoming requests. Store it securely — it won&apos;t be shown again.
                    </p>
                    </div>

                    <div>
                    <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                        Signing Secret
                    </p>
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                        <code className="mono text-xs break-all" style={{ color: "var(--text-primary)" }}>
                        {created.secret}
                        </code>
                        <button onClick={copySecret} className="shrink-0 ml-2" style={{ color: "var(--text-tertiary)" }}>
                        {copied ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                        </button>
                    </div>
                    </div>

                    <div className="flex gap-2 mt-5">
                    <Link href={backHref} className="btn-primary">
                        Done
                    </Link>
                    </div>
                </div>
                </div>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up max-w-5xl mx-auto">
            <div className="flex items-center gap-3 mb-7">
            <Link href={backHref} className="btn-secondary" style={{ padding: "7px 10px" }}>
                <ArrowLeft size={13} />
            </Link>
            <div>
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Create Webhook
                </h1>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Get notified when events happen on this application
                </p>
            </div>
            </div>

            {error && <div className="error-msg mb-5">{error}</div>}

            <form onSubmit={handleSubmit}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Left column */}
                <div className="card p-5 self-start">
                <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                    Basic information
                </h2>
                <div className="space-y-3">
                    <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        OAuth Client <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <select
                        className="input-base"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        required
                    >
                        {clients.map((c) => (
                            <option key={c.id} value={c.id}>{c.name} ({platformLabel(c.platform)})</option>
                        ))}
                    </select>
                    </div>
                    <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        Name <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <input
                        type="text"
                        className="input-base"
                        placeholder="Production Backend"
                        value={form.name}
                        onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                        required
                        autoFocus
                    />
                    </div>
                    <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        Endpoint URL <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <input
                        type="url"
                        className="input-base"
                        placeholder="https://api.example.com/webhooks/authcore"
                        value={form.url}
                        onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                        required
                    />
                    </div>
                    <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        Description
                    </label>
                    <input
                        type="text"
                        className="input-base"
                        placeholder="Receives production AuthCore events."
                        value={form.description}
                        onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    />
                    </div>
                </div>
                </div>

                {/* Right column */}
                <div className="card p-5">
                <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                    Events <span style={{ color: "var(--danger)" }}>*</span>
                </h2>
                <div className="grid grid-cols-2 gap-4">
                    {EVENT_GROUPS.map((group) => (
                    <div key={group.label}>
                        <p className="text-xs font-medium mb-2" style={{ color: "var(--text-tertiary)" }}>
                        {group.label}
                        </p>
                        <div className="space-y-1.5">
                        {group.events.map(({ value, desc }) => {
                            const selected = selectedEvents.has(value);
                            return (
                            <button
                                key={value}
                                type="button"
                                onClick={() => toggleEvent(value)}
                                className="w-full flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all"
                                style={{
                                background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                }}
                            >
                                <div
                                className="w-3.5 h-3.5 rounded flex items-center justify-center shrink-0"
                                style={{
                                    background: selected ? "var(--accent)" : "transparent",
                                    border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
                                }}
                                >
                                {selected && <Check size={9} color="white" strokeWidth={3} />}
                                </div>
                                <div>
                                <p className="mono" style={{ color: "var(--text-primary)" }}>{value}</p>
                                <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: "10px" }}>{desc}</p>
                                </div>
                            </button>
                            );
                        })}
                        </div>
                    </div>
                    ))}
                </div>
                </div>
            </div>

            <div className="flex gap-2 mt-5">
                <button type="submit" className="btn-primary" disabled={loading || !clientId}>
                {loading && <Loader2 size={13} className="animate-spin" />}
                {loading ? "Creating…" : "Create webhook"}
                </button>
                <Link href={backHref} className="btn-secondary">
                Cancel
                </Link>
            </div>
            </form>
        </div>
        </AuthGuard>
    );
}

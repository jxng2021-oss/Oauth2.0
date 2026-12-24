"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Loader2, Check } from "lucide-react";
import { Page, PageHeader, Section, FormField } from "@/components/ui/page";
import { SecretReveal, CopyField } from "@/components/ui/secret";
import { docs } from "@/lib/links";
import { AuthGuard } from "@/components/auth-guard";
import { useApi } from "@/hooks/use-api";
import { platformLabel } from "@/lib/oauth-client-options";
import Link from "next/link";
import axios from "axios";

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

    useEffect(() => {
        api.get<OAuthClientSummary[]>(`/applications/${applicationId}/oauth-clients`).then((res) => {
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

    const back = { href: backHref, label: "Webhooks" };

    if (created) {
        return (
            <AuthGuard>
                <Page width="narrow">
                    <PageHeader back={back} title="New webhook" />
                    <SecretReveal
                        title="Webhook created"
                        actions={
                            <>
                                <Link href={backHref} className="btn-primary">
                                    Done
                                </Link>
                                <a
                                    href={docs("/guides/webhooks")}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="btn-secondary"
                                >
                                    Verifying signatures ↗
                                </a>
                            </>
                        }
                    >
                        <CopyField label="Signing secret" value={created.secret} />
                        <p className="text-xs" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                            Use it to verify the{" "}
                            <code className="mono" style={{ color: "var(--color-body)" }}>
                                X-Webhook-Signature
                            </code>{" "}
                            header (HMAC-SHA256) on each delivery.
                        </p>
                    </SecretReveal>
                </Page>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    back={back}
                    title="New webhook"
                    description="Get a signed POST to your endpoint when events happen on this application."
                />

                {error && <div className="error-msg mb-5">{error}</div>}

                <form
                    onSubmit={handleSubmit}
                    className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 items-start"
                >
                    <div className="space-y-4">
                        <Section title="Endpoint">
                            <div className="space-y-4">
                                <FormField label="OAuth client" hint="Events from this client are delivered.">
                                    <select
                                        className="select-base w-full"
                                        value={clientId}
                                        onChange={(e) => setClientId(e.target.value)}
                                        required
                                    >
                                        {clients.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.name} ({platformLabel(c.platform)})
                                            </option>
                                        ))}
                                    </select>
                                </FormField>
                                <FormField label="Name">
                                    <input
                                        type="text"
                                        className="input-base"
                                        placeholder="Production events"
                                        value={form.name}
                                        onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                        required
                                        autoFocus
                                    />
                                </FormField>
                                <FormField label="Endpoint URL" hint="Must accept POST requests with a JSON body.">
                                    <input
                                        type="url"
                                        className="input-base mono"
                                        placeholder="https://api.example.com/webhooks/authcore"
                                        value={form.url}
                                        onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                                        required
                                    />
                                </FormField>
                                <FormField label="Description" hint="Optional">
                                    <input
                                        type="text"
                                        className="input-base"
                                        value={form.description}
                                        onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                                    />
                                </FormField>
                            </div>
                        </Section>
                        <p className="text-xs px-1" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                            Failed deliveries are retried up to 3 times. Each request carries an{" "}
                            <code className="mono">X-Webhook-Signature</code> header you can check with the signing
                            secret shown after you create it.
                        </p>
                    </div>

                    <Section
                        title="Events"
                        description="Only events AuthCore currently emits are listed."
                        actions={
                            <span className="mono text-xs" style={{ color: "var(--color-muted)" }}>
                                {selectedEvents.size} selected
                            </span>
                        }
                    >
                        <div className="space-y-5">
                            {EVENT_GROUPS.map((group) => (
                                <div key={group.label}>
                                    <div className="eyebrow mb-2" style={{ fontSize: 10 }}>
                                        {group.label}
                                    </div>
                                    <div className="space-y-1">
                                        {group.events.map(({ value, desc }) => {
                                            const on = selectedEvents.has(value);
                                            return (
                                                <button
                                                    key={value}
                                                    type="button"
                                                    onClick={() => toggleEvent(value)}
                                                    aria-pressed={on}
                                                    className="w-full flex items-start gap-3 px-3 py-2 rounded-lg text-left transition-colors hover:bg-[var(--color-surface-soft)]"
                                                >
                                                    <span
                                                        className="mt-0.5 shrink-0 flex items-center justify-center"
                                                        style={{
                                                            width: 16,
                                                            height: 16,
                                                            borderRadius: 4,
                                                            background: on ? "var(--brand)" : "transparent",
                                                            border: `1.5px solid ${on ? "var(--brand)" : "var(--color-surface-strong)"}`,
                                                        }}
                                                    >
                                                        {on && (
                                                            <Check size={11} strokeWidth={3} color="var(--brand-ink)" />
                                                        )}
                                                    </span>
                                                    <span className="min-w-0">
                                                        <code
                                                            className="mono text-[12.5px] block"
                                                            style={{ color: "var(--color-ink)" }}
                                                        >
                                                            {value}
                                                        </code>
                                                        <span
                                                            className="text-xs"
                                                            style={{ color: "var(--color-muted)" }}
                                                        >
                                                            {desc}
                                                        </span>
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </Section>

                    <div className="lg:col-span-2 flex justify-end gap-2 pt-2">
                        <Link href={backHref} className="btn-secondary">
                            Cancel
                        </Link>
                        <button type="submit" className="btn-primary" disabled={loading}>
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Creating…" : "Create webhook"}
                        </button>
                    </div>
                </form>
            </Page>
        </AuthGuard>
    );
}

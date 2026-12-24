"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Page, PageHeader, Section, FormField } from "@/components/ui/page";
import { SecretReveal, CopyField, OptionCard } from "@/components/ui/secret";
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

const EXPIRY_OPTIONS = [
    { value: "30d", label: "30 days" },
    { value: "90d", label: "90 days" },
    { value: "180d", label: "180 days" },
    { value: "365d", label: "365 days" },
    { value: "never", label: "Never" },
];

export default function NewApplicationApiKeyPage() {
    const params = useParams();
    const api = useApi();

    const applicationId = params.id as string;
    const backHref = `/applications/${applicationId}/api-keys`;

    const [clients, setClients] = useState<OAuthClientSummary[]>([]);
    const [clientId, setClientId] = useState("");
    const [form, setForm] = useState({ name: "", description: "" });
    const [expiresIn, setExpiresIn] = useState("never");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [created, setCreated] = useState<{ id: string; key: string } | null>(null);

    useEffect(() => {
        api.get<OAuthClientSummary[]>(`/applications/${applicationId}/oauth-clients`).then((res) => {
            setClients(res.data);
            if (res.data.length > 0) setClientId(res.data[0].id);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [applicationId]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!form.name.trim()) {
            setError("Name is required.");
            return;
        }

        if (!clientId) {
            setError("Select an OAuth client.");
            return;
        }

        setLoading(true);
        setError("");

        try {
            const res = await api.post<{ id: string; key: string }>(`/clients/${clientId}/api-keys`, {
                name: form.name,
                description: form.description || undefined,
                expiresIn,
            });

            setCreated({ id: res.data.id, key: res.data.key });
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to create API key.");
            }
        } finally {
            setLoading(false);
        }
    };

    const back = { href: backHref, label: "API keys" };

    if (created) {
        return (
            <AuthGuard>
                <Page width="narrow">
                    <PageHeader back={back} title="New API key" />
                    <SecretReveal
                        title="API key created"
                        actions={
                            <Link href={backHref} className="btn-primary">
                                Done
                            </Link>
                        }
                    >
                        <CopyField label="API key" value={created.key} />
                    </SecretReveal>
                </Page>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <Page width="narrow">
                <PageHeader
                    back={back}
                    title="New API key"
                    description="Generate a key for scripts and automation to call the AuthCore Management API."
                />

                {error && <div className="error-msg mb-5">{error}</div>}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <Section title="Details">
                        <div className="space-y-4">
                            <FormField label="OAuth client" hint="The key acts on behalf of this client.">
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
                                    placeholder="Production deploy"
                                    value={form.name}
                                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                    required
                                    autoFocus
                                />
                            </FormField>
                            <FormField label="Description" hint="Optional">
                                <input
                                    type="text"
                                    className="input-base"
                                    placeholder="Used by GitHub Actions for production deployments."
                                    value={form.description}
                                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                                />
                            </FormField>
                        </div>
                    </Section>

                    <Section title="Expiration" description="Shorter-lived keys limit the damage if one leaks.">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            {EXPIRY_OPTIONS.map(({ value, label }) => (
                                <OptionCard
                                    key={value}
                                    selected={expiresIn === value}
                                    onClick={() => setExpiresIn(value)}
                                    title={label}
                                />
                            ))}
                        </div>
                    </Section>

                    <div className="flex justify-end gap-2 pt-2">
                        <Link href={backHref} className="btn-secondary">
                            Cancel
                        </Link>
                        <button type="submit" className="btn-primary" disabled={loading || !clientId}>
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Generating…" : "Generate key"}
                        </button>
                    </div>
                </form>
            </Page>
        </AuthGuard>
    );
}

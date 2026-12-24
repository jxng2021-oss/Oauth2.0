"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Plus, Trash2, Loader2, Check } from "lucide-react";
import { Page, PageHeader, Section, FormField } from "@/components/ui/page";
import { SecretReveal, CopyField, OptionCard } from "@/components/ui/secret";
import { AuthGuard } from "@/components/auth-guard";
import { useApi } from "@/hooks/use-api";
import { PLATFORMS, SCOPES, PLATFORM_ICONS, type Platform } from "@/lib/oauth-client-options";
import Link from "next/link";
import axios from "axios";

export default function NewOAuthClientPage() {
    const params = useParams();
    const router = useRouter();
    const api = useApi();

    const applicationId = params.id as string;
    const backHref = `/applications/${applicationId}/oauth-clients`;

    const [platform, setPlatform] = useState<Platform>("web");
    const [form, setForm] = useState({ name: "", clientType: "CONFIDENTIAL" as "CONFIDENTIAL" | "PUBLIC" });
    const [selectedScopes, setSelectedScopes] = useState<Set<string>>(new Set(["openid", "profile", "email"]));
    const [redirectUris, setRedirectUris] = useState(["https://yourapp.com/callback"]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [created, setCreated] = useState<{ id: string; clientId: string; clientSecret?: string } | null>(null);

    const selectedPlatformMeta = PLATFORMS.find((p) => p.value === platform)!;
    const nameValue = form.name.trim() || selectedPlatformMeta.defaultName;

    const toggleScope = (scope: string) => {
        setSelectedScopes((prev) => {
            const next = new Set(prev);
            if (next.has(scope)) next.delete(scope);
            else next.add(scope);
            return next;
        });
    };

    const addRedirectUri = () => setRedirectUris((prev) => [...prev, ""]);
    const updateRedirectUri = (i: number, val: string) =>
        setRedirectUris((prev) => prev.map((u, idx) => (idx === i ? val : u)));
    const removeRedirectUri = (i: number) => setRedirectUris((prev) => prev.filter((_, idx) => idx !== i));

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (selectedScopes.size === 0) {
            setError("Select at least one scope.");
            return;
        }

        const validUris = redirectUris.filter((u) => u.trim());

        if (validUris.length === 0) {
            setError("Add at least one redirect URI.");
            return;
        }

        setLoading(true);
        setError("");

        try {
            const res = await api.post<{
                client: { id: string; clientId: string };
                clientSecret?: string;
            }>(`/applications/${applicationId}/oauth-clients`, {
                name: nameValue,
                platform,
                clientType: form.clientType,
                allowedScopes: Array.from(selectedScopes).join(" "),
                redirectUris: validUris,
            });

            setCreated({
                id: res.data.client.id,
                clientId: res.data.client.clientId,
                clientSecret: res.data.clientSecret,
            });
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to create OAuth client.");
            }
        } finally {
            setLoading(false);
        }
    };

    const back = { href: backHref, label: "OAuth clients" };

    if (created) {
        return (
            <AuthGuard>
                <Page width="narrow">
                    <PageHeader back={back} title="New OAuth client" />
                    <SecretReveal
                        title="OAuth client created"
                        actions={
                            <>
                                <button
                                    type="button"
                                    onClick={() =>
                                        router.push(`/applications/${applicationId}/oauth-clients/${created.id}`)
                                    }
                                    className="btn-primary"
                                >
                                    View client
                                </button>
                                <Link href={backHref} className="btn-secondary">
                                    All OAuth clients
                                </Link>
                            </>
                        }
                    >
                        <CopyField label="Client ID" value={created.clientId} />
                        {created.clientSecret ? (
                            <CopyField label="Client secret" value={created.clientSecret} />
                        ) : (
                            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                                Public clients have no secret. They prove themselves with PKCE instead.
                            </p>
                        )}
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
                    title="New OAuth client"
                    description="Add another platform that signs users in to this application."
                />

                {error && <div className="error-msg mb-5">{error}</div>}

                <form onSubmit={handleSubmit}>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                        <div className="space-y-4">
                            <Section title="Platform">
                                <div className="grid grid-cols-2 gap-2">
                                    {PLATFORMS.map(({ value, label, desc }) => {
                                        const Icon = PLATFORM_ICONS[value];
                                        return (
                                            <OptionCard
                                                key={value}
                                                selected={platform === value}
                                                onClick={() => setPlatform(value)}
                                                icon={Icon ? <Icon size={14} /> : undefined}
                                                title={label}
                                                description={desc}
                                            />
                                        );
                                    })}
                                </div>
                            </Section>

                            <Section title="Name and type">
                                <div className="space-y-4">
                                    <FormField
                                        label="Name"
                                        hint={`Defaults to "${selectedPlatformMeta.defaultName}" if left blank.`}
                                    >
                                        <input
                                            type="text"
                                            className="input-base"
                                            placeholder={selectedPlatformMeta.defaultName}
                                            value={form.name}
                                            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                        />
                                    </FormField>
                                    <div>
                                        <div
                                            className="text-xs mb-1.5"
                                            style={{ color: "var(--color-body)", fontWeight: 500 }}
                                        >
                                            Client type
                                        </div>
                                        <div className="grid grid-cols-2 gap-2">
                                            {(["CONFIDENTIAL", "PUBLIC"] as const).map((type) => (
                                                <OptionCard
                                                    key={type}
                                                    selected={form.clientType === type}
                                                    onClick={() => setForm((p) => ({ ...p, clientType: type }))}
                                                    title={type === "CONFIDENTIAL" ? "Confidential" : "Public"}
                                                    description={
                                                        type === "CONFIDENTIAL"
                                                            ? "Server-side apps that can keep a client secret"
                                                            : "SPAs and mobile apps. No secret; uses PKCE"
                                                    }
                                                />
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </Section>
                        </div>

                        <div className="space-y-4">
                            <Section title="Allowed scopes" description="What this client may ask users to share.">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {SCOPES.map(({ value, label, desc }) => {
                                        const selected = selectedScopes.has(value);
                                        return (
                                            <button
                                                key={value}
                                                type="button"
                                                onClick={() => toggleScope(value)}
                                                aria-pressed={selected}
                                                className="flex items-start gap-2.5 p-2.5 rounded-lg text-left transition-colors"
                                                style={{
                                                    background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                                                    border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                                }}
                                            >
                                                <span
                                                    className="mt-0.5 shrink-0 flex items-center justify-center"
                                                    style={{
                                                        width: 15,
                                                        height: 15,
                                                        borderRadius: 4,
                                                        background: selected ? "var(--brand)" : "transparent",
                                                        border: `1.5px solid ${selected ? "var(--brand)" : "var(--color-surface-strong)"}`,
                                                    }}
                                                >
                                                    {selected && (
                                                        <Check size={10} color="var(--brand-ink)" strokeWidth={3} />
                                                    )}
                                                </span>
                                                <span className="min-w-0">
                                                    <code
                                                        className="mono text-[12.5px] block"
                                                        style={{ color: "var(--color-ink)" }}
                                                    >
                                                        {label}
                                                    </code>
                                                    <span
                                                        className="text-[11px]"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        {desc}
                                                    </span>
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </Section>

                            <Section
                                title="Redirect URIs"
                                description="Where users are sent back after signing in. Must match exactly."
                                actions={
                                    <button type="button" onClick={addRedirectUri} className="btn-secondary btn-sm">
                                        <Plus size={13} /> Add
                                    </button>
                                }
                            >
                                <div className="space-y-2">
                                    {redirectUris.map((uri, i) => (
                                        <div key={i} className="flex gap-2">
                                            <input
                                                type="text"
                                                className="input-base mono text-[12.5px]"
                                                placeholder="https://yourapp.com/callback"
                                                value={uri}
                                                onChange={(e) => updateRedirectUri(i, e.target.value)}
                                                aria-label={`Redirect URI ${i + 1}`}
                                            />
                                            {redirectUris.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => removeRedirectUri(i)}
                                                    className="btn-ghost shrink-0 hover:text-[var(--color-error-text)]"
                                                    style={{ width: 36, padding: 0 }}
                                                    aria-label="Remove redirect URI"
                                                >
                                                    <Trash2 size={14} />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </Section>
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 mt-5">
                        <Link href={backHref} className="btn-secondary">
                            Cancel
                        </Link>
                        <button type="submit" className="btn-primary" disabled={loading}>
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Creating…" : "Create OAuth client"}
                        </button>
                    </div>
                </form>
            </Page>
        </AuthGuard>
    );
}

"use client"

import { useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { ArrowLeft, Plus, Trash2, Loader2, Copy, Check, Eye, EyeOff } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useApi } from "@/hooks/use-api"
import { PLATFORMS, SCOPES, type Platform } from "@/lib/oauth-client-options"
import Link from "next/link"
import axios from "axios"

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
    const [copied, setCopied] = useState<string | null>(null);
    const [showSecret, setShowSecret] = useState(false);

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
    const updateRedirectUri = (i: number, val: string) => setRedirectUris((prev) => prev.map((u, idx) => (idx === i ? val : u)));
    const removeRedirectUri = (i: number) => setRedirectUris((prev) => prev.filter((_, idx) => idx !== i));

    const copyToClipboard = async (text: string, type: string) => {
        await navigator.clipboard.writeText(text);
        setCopied(type);
        setTimeout(() => setCopied(null), 2000);
    };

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

            setCreated({ id: res.data.client.id, clientId: res.data.client.clientId, clientSecret: res.data.clientSecret });
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to create OAuth client.");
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
                            OAuth client created
                        </h2>
                    </div>

                    {created.clientSecret && (
                        <div className="rounded-lg p-3 mb-4" style={{ background: "var(--warning-bg)", border: "1px solid var(--warning)" }}>
                            <p className="text-xs font-medium mb-1" style={{ color: "var(--warning)" }}>
                                Save your client secret — it won&apos;t be shown again
                            </p>
                            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                Store this somewhere secure like a password manager or environment variable.
                            </p>
                        </div>
                    )}

                    <div className="space-y-3">
                        <div>
                            <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>Client ID</p>
                            <div
                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                                style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                            >
                                <code className="mono text-xs flex-1 min-w-0 overflow-x-auto whitespace-nowrap" style={{ color: "var(--text-primary)" }}>
                                    {created.clientId}
                                </code>
                                <button onClick={() => copyToClipboard(created.clientId, "id")} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                    {copied === "id" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                </button>
                            </div>
                        </div>

                        {created.clientSecret && (
                            <div>
                                <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>Client Secret</p>
                                <div
                                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                                    style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                                >
                                    <code className="mono text-xs flex-1 min-w-0 overflow-x-auto whitespace-nowrap" style={{ color: "var(--text-primary)" }}>
                                        {showSecret ? created.clientSecret : "•".repeat(32)}
                                    </code>
                                    <button onClick={() => setShowSecret((s) => !s)} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                        {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                                    </button>
                                    <button onClick={() => copyToClipboard(created.clientSecret!, "secret")} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                        {copied === "secret" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex gap-2 mt-5">
                        <button onClick={() => router.push(`/applications/${applicationId}/oauth-clients/${created.id}`)} className="btn-primary">
                            View client
                        </button>
                        <Link href={backHref} className="btn-secondary">
                            All OAuth clients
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
                        Create OAuth Client
                    </h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Add another platform that authenticates against this application
                    </p>
                </div>
            </div>

            {error && <div className="error-msg mb-5">{error}</div>}

            <form onSubmit={handleSubmit}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Left column */}
                <div className="space-y-5">
                    <div className="card p-5">
                        <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                            Platform
                        </h2>
                        <div className="grid grid-cols-2 gap-2">
                            {PLATFORMS.map(({ value, label, desc }) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => setPlatform(value)}
                                    className="p-3 rounded-lg text-left transition-all"
                                    style={{
                                        background: platform === value ? "var(--color-surface-card)" : "var(--color-canvas)",
                                        border: `1px solid ${platform === value ? "var(--color-ink)" : "var(--border)"}`,
                                    }}
                                >
                                    <p className="text-xs font-medium mb-1" style={{ color: platform === value ? "var(--text-primary)" : "var(--text-secondary)" }}>
                                        {label}
                                    </p>
                                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>{desc}</p>
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="card p-5">
                        <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                            Name
                        </h2>
                        <input
                            type="text"
                            className="input-base"
                            placeholder={selectedPlatformMeta.defaultName}
                            value={form.name}
                            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                        />
                    </div>

                    <div className="card p-5">
                        <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                            Client type
                        </h2>
                        <div className="grid grid-cols-2 gap-2">
                            {(["CONFIDENTIAL", "PUBLIC"] as const).map((type) => (
                                <button
                                    key={type}
                                    type="button"
                                    onClick={() => setForm((p) => ({ ...p, clientType: type }))}
                                    className="p-3 rounded-lg text-left transition-all"
                                    style={{
                                        background: form.clientType === type ? "var(--color-surface-card)" : "var(--color-canvas)",
                                        border: `1px solid ${form.clientType === type ? "var(--color-ink)" : "var(--border)"}`,
                                    }}
                                >
                                    <p className="text-xs font-medium mb-1" style={{ color: form.clientType === type ? "var(--text-primary)" : "var(--text-secondary)" }}>
                                        {type === "CONFIDENTIAL" ? "Confidential" : "Public"}
                                    </p>
                                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                        {type === "CONFIDENTIAL" ? "Server-side apps with a client secret" : "SPAs and mobile apps — no secret"}
                                    </p>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Right column */}
                <div className="space-y-5">
                    <div className="card p-5">
                        <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                            Allowed scopes
                        </h2>
                        <div className="grid grid-cols-2 gap-2">
                            {SCOPES.map(({ value, label, desc }) => {
                                const selected = selectedScopes.has(value);
                                return (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => toggleScope(value)}
                                        className="flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all"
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
                                            <p className="mono" style={{ color: "var(--text-primary)" }}>{label}</p>
                                            <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: "10px" }}>{desc}</p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="card p-5">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                                Redirect URIs
                            </h2>
                            <button type="button" onClick={addRedirectUri} className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }}>
                                <Plus size={11} /> Add URI
                            </button>
                        </div>
                        <div className="space-y-2">
                            {redirectUris.map((uri, i) => (
                                <div key={i} className="flex gap-2">
                                    <input
                                        type="text"
                                        className="input-base"
                                        placeholder="https://yourapp.com/callback"
                                        value={uri}
                                        onChange={(e) => updateRedirectUri(i, e.target.value)}
                                    />
                                    {redirectUris.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => removeRedirectUri(i)}
                                            className="shrink-0 p-2 rounded-lg transition-colors"
                                            style={{ color: "var(--text-tertiary)" }}
                                            onMouseEnter={(e) => { e.currentTarget.style.color = "var(--danger)"; e.currentTarget.style.background = "var(--danger-bg)"; }}
                                            onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-tertiary)"; e.currentTarget.style.background = "transparent"; }}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex gap-2 mt-5">
                <button type="submit" className="btn-primary" disabled={loading}>
                    {loading && <Loader2 size={13} className="animate-spin" />}
                    {loading ? "Creating…" : "Create OAuth client"}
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

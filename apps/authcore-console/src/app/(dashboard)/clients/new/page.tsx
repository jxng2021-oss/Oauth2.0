"use client"

import { use, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, Plus, Trash2, Loader2, Copy, Check } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useApi } from "@/hooks/use-api"
import Link from "next/link"
import axios from "axios"

const SCOPES = [
    { value: "openid", label: "openid", desc: "Identity verification" },
    { value: "profile", label: "profile", desc: "Name and picture" },
    { value: "email", label: "email", desc: "Email address" },
    { value: "offline_access", label: "offline_access", desc: "Refresh tokens" },
    { value: "read", label: "read", desc: "Read user data" },
    { value: "write", label: "write", desc: "Write user data" },
];

export default function NewClientPage() {

    const router = useRouter();
    const api = useApi();

    const [form, setForm] = useState({ name: "", description: "", clientType: "CONFIDENTIAL" as "CONFIDENTIAL" | "PUBLIC", websiteUri: "" });
    const [selectedScopes, setSelectedScopes] = useState<Set<string>>(new Set(["openid", "profile", "email"]));
    const [redirectUris, setRedirectUris] = useState(["http://localhost:3000/callback"]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [created, setCreated] = useState<{ clientId: string; clientSecret?: string; } | null>(null);
    const [copied, setCopied] = useState<"id" | "secret" | null>(null);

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
    const removeRedirectUri = (i: number) => setRedirectUris((prev) => prev.filter((_, idx) => (idx !== i)));

    const copyToClipboard = async (text: string, type: "id" | "secret") => {
        await navigator.clipboard.writeText(text);
        setCopied(type);
        setTimeout(() => setCopied(null), 2000);
    };

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();

        if (selectedScopes.size === 0) {
            setError("Select at least one scope");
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

            const res = await api.post<{ client: { id: string, name: string }; clientSecret?: string }>("/clients", {
                name: form.name,
                description: form.description || undefined,
                clientType: form.clientType,
                websiteUri: form.websiteUri || undefined,
                allowedScopes: Array.from(selectedScopes).join(" "),
                redirectUris: validUris,
            });

            setCreated({
                clientId: res.data.client.id,
                clientSecret: res.data.clientSecret,
            });
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to create client.");
            }
        } finally {
            setLoading(false);
        }
    };

    if (created) {
        return (
            <AuthGuard>
                <div className="flex-1 p-7 fade-up max-w-xl">
                <div
                    className="card p-6"
                    style={{
                    borderColor: "rgba(52,211,153,0.2)",
                    background: "rgba(52,211,153,0.03)",
                    }}
                >
                    <div className="flex items-center gap-2 mb-4">
                    <div
                        className="w-7 h-7 rounded-full flex items-center justify-center"
                        style={{ background: "rgba(52,211,153,0.15)" }}
                    >
                        <Check size={14} style={{ color: "var(--success)" }} />
                    </div>
                    <h2
                        className="text-sm font-semibold"
                        style={{ color: "var(--text-primary)" }}
                    >
                        Client created successfully
                    </h2>
                    </div>

                    {created.clientSecret && (
                    <div
                        className="rounded-lg p-3 mb-4"
                        style={{
                        background: "rgba(251,191,36,0.06)",
                        border: "1px solid rgba(251,191,36,0.2)",
                        }}
                    >
                        <p
                        className="text-xs font-medium mb-1"
                        style={{ color: "var(--warning)" }}
                        >
                        Save your client secret — it won&apos;t be shown again
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Store this somewhere secure like a password manager or environment variable.
                        </p>
                    </div>
                    )}

                    <div className="space-y-3">
                    <div>
                        <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                        Client ID
                        </p>
                        <div
                        className="flex items-center justify-between px-3 py-2 rounded-lg"
                        style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--border)" }}
                        >
                        <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>
                            {created.clientId}
                        </code>
                        <button
                            onClick={() => copyToClipboard(created.clientId, "id")}
                            style={{ color: "var(--text-tertiary)" }}
                        >
                            {copied === "id" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                        </button>
                        </div>
                    </div>

                    {created.clientSecret && (
                        <div>
                        <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                            Client Secret
                        </p>
                        <div
                            className="flex items-center justify-between px-3 py-2 rounded-lg"
                            style={{ background: "rgba(255,255,255,0.04)", border: "1px solid var(--border)" }}
                        >
                            <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>
                            {created.clientSecret}
                            </code>
                            <button
                            onClick={() => copyToClipboard(created.clientSecret!, "secret")}
                            style={{ color: "var(--text-tertiary)" }}
                            >
                            {copied === "secret" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                            </button>
                        </div>
                        </div>
                    )}
                    </div>

                    <div className="flex gap-2 mt-5">
                    <Link href={`/clients/${created.clientId}`} className="btn-primary">
                        View client
                    </Link>
                    <Link href="/clients" className="btn-secondary">
                        All clients
                    </Link>
                    </div>
                </div>
                </div>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up max-w-2xl">
            {/* Header */}
            <div className="flex items-center gap-3 mb-7">
            <Link
                href="/clients"
                className="btn-secondary"
                style={{ padding: "7px 10px" }}
            >
                <ArrowLeft size={13} />
            </Link>
            <div>
                <h1
                className="text-lg font-semibold mb-0.5"
                style={{ color: "var(--text-primary)" }}
                >
                New OAuth Client
                </h1>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Register a new application to use AuthCore OAuth
                </p>
            </div>
            </div>

            {error && <div className="error-msg mb-5">{error}</div>}

            <form onSubmit={handleSubmit} className="space-y-5">
            {/* Basic info */}
            <div className="card p-5">
                <h2
                className="text-xs font-medium mb-4"
                style={{ color: "var(--text-secondary)" }}
                >
                Application details
                </h2>
                <div className="space-y-3">
                <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Application name <span style={{ color: "var(--danger)" }}>*</span>
                    </label>
                    <input
                    type="text"
                    className="input-base"
                    placeholder="My Application"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    required
                    autoFocus
                    />
                </div>
                <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Description
                    </label>
                    <input
                    type="text"
                    className="input-base"
                    placeholder="What does your app do?"
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    />
                </div>
                <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Website URL
                    </label>
                    <input
                    type="url"
                    className="input-base"
                    placeholder="https://yourapp.com"
                    value={form.websiteUri}
                    onChange={(e) => setForm((p) => ({ ...p, websiteUri: e.target.value }))}
                    />
                </div>
                </div>
            </div>

            {/* Client type */}
            <div className="card p-5">
                <h2
                className="text-xs font-medium mb-4"
                style={{ color: "var(--text-secondary)" }}
                >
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
                        background:
                        form.clientType === type
                            ? "rgba(99,102,241,0.08)"
                            : "rgba(255,255,255,0.02)",
                        border: `1px solid ${
                        form.clientType === type
                            ? "rgba(99,102,241,0.3)"
                            : "var(--border)"
                        }`,
                    }}
                    >
                    <p
                        className="text-xs font-medium mb-1"
                        style={{
                        color:
                            form.clientType === type
                            ? "var(--text-primary)"
                            : "var(--text-secondary)",
                        }}
                    >
                        {type === "CONFIDENTIAL" ? "Confidential" : "Public"}
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        {type === "CONFIDENTIAL"
                        ? "Server-side apps with a client secret"
                        : "SPAs and mobile apps — no secret"}
                    </p>
                    </button>
                ))}
                </div>
            </div>

            {/* Scopes */}
            <div className="card p-5">
                <h2
                className="text-xs font-medium mb-4"
                style={{ color: "var(--text-secondary)" }}
                >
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
                        background: selected
                            ? "rgba(99,102,241,0.06)"
                            : "rgba(255,255,255,0.02)",
                        border: `1px solid ${
                            selected
                            ? "rgba(99,102,241,0.2)"
                            : "var(--border)"
                        }`,
                        }}
                    >
                        <div
                        className="w-3.5 h-3.5 rounded flex items-center justify-center flex-shrink-0"
                        style={{
                            background: selected ? "var(--accent)" : "transparent",
                            border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
                        }}
                        >
                        {selected && <Check size={9} color="white" strokeWidth={3} />}
                        </div>
                        <div>
                        <p
                            className="mono"
                            style={{ color: "var(--text-primary)" }}
                        >
                            {label}
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: "10px" }}>
                            {desc}
                        </p>
                        </div>
                    </button>
                    );
                })}
                </div>
            </div>

            {/* Redirect URIs */}
            <div className="card p-5">
                <div className="flex items-center justify-between mb-4">
                <h2
                    className="text-xs font-medium"
                    style={{ color: "var(--text-secondary)" }}
                >
                    Redirect URIs
                </h2>
                <button
                    type="button"
                    onClick={addRedirectUri}
                    className="btn-secondary"
                    style={{ padding: "5px 10px", fontSize: "11px" }}
                >
                    <Plus size={11} />
                    Add URI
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
                        className="flex-shrink-0 p-2 rounded-lg transition-colors"
                        style={{ color: "var(--text-tertiary)" }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.color = "var(--danger)";
                            e.currentTarget.style.background = "var(--danger-bg)";
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.color = "var(--text-tertiary)";
                            e.currentTarget.style.background = "transparent";
                        }}
                        >
                        <Trash2 size={13} />
                        </button>
                    )}
                    </div>
                ))}
                </div>
            </div>

            {/* Submit */}
            <div className="flex gap-2">
                <button type="submit" className="btn-primary" disabled={loading}>
                {loading && <Loader2 size={13} className="animate-spin" />}
                {loading ? "Creating..." : "Create client"}
                </button>
                <Link href="/clients" className="btn-secondary">
                Cancel
                </Link>
            </div>
            </form>
        </div>
        </AuthGuard>
    );
}
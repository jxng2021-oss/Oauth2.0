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
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        api.get<OAuthClientSummary[]>(`/applications/${applicationId}/oauth-clients`)
            .then((res) => {
                setClients(res.data);
                if (res.data.length > 0) setClientId(res.data[0].id);
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [applicationId]);

    const copyKey = async () => {

        if (!created) return;

        await navigator.clipboard.writeText(created.key);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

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

    if (created) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7 fade-up max-w-xl">
                <div className="card p-6" style={{ borderColor: "var(--success)", background: "var(--success-bg)" }}>
                    <div className="flex items-center gap-2 mb-4">
                    <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: "var(--success-bg)" }}>
                        <Check size={14} style={{ color: "var(--success)" }} />
                    </div>
                    <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                        API key created
                    </h2>
                    </div>

                    <div className="rounded-lg p-3 mb-4" style={{ background: "var(--warning-bg)", border: "1px solid var(--warning)" }}>
                    <p className="text-xs font-medium mb-1" style={{ color: "var(--warning)" }}>
                        This API key will only be shown once
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Store it somewhere secure — like a password manager or environment variable — before leaving this page.
                    </p>
                    </div>

                    <div>
                    <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                        API Key
                    </p>
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                        <code className="mono text-xs break-all" style={{ color: "var(--text-primary)" }}>
                        {created.key}
                        </code>
                        <button onClick={copyKey} className="shrink-0 ml-2" style={{ color: "var(--text-tertiary)" }}>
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
        <div className="flex-1 p-4 md:p-7 fade-up max-w-xl">
            <div className="flex items-center gap-3 mb-7">
            <Link href={backHref} className="btn-secondary" style={{ padding: "7px 10px" }}>
                <ArrowLeft size={13} />
            </Link>
            <div>
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Create API Key
                </h1>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                Generate a key for scripts and automation to call the AuthCore Management API
                </p>
            </div>
            </div>

            {error && <div className="error-msg mb-5">{error}</div>}

            <form onSubmit={handleSubmit} className="space-y-5">
            <div className="card p-5">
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
                    placeholder="Production Deploy"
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
                    placeholder="Used by GitHub Actions for production deployments."
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    />
                </div>
                </div>
            </div>

            <div className="card p-5">
                <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                Expiration
                </h2>
                <div className="grid grid-cols-3 gap-2">
                {EXPIRY_OPTIONS.map(({ value, label }) => (
                    <button
                    key={value}
                    type="button"
                    onClick={() => setExpiresIn(value)}
                    className="p-2.5 rounded-lg text-xs font-medium transition-all"
                    style={{
                        background: expiresIn === value ? "var(--color-surface-card)" : "var(--color-canvas)",
                        border: `1px solid ${expiresIn === value ? "var(--color-ink)" : "var(--border)"}`,
                        color: expiresIn === value ? "var(--text-primary)" : "var(--text-secondary)",
                    }}
                    >
                    {label}
                    </button>
                ))}
                </div>
            </div>

            <div className="flex gap-2">
                <button type="submit" className="btn-primary" disabled={loading || !clientId}>
                {loading && <Loader2 size={13} className="animate-spin" />}
                {loading ? "Generating…" : "Generate key"}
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

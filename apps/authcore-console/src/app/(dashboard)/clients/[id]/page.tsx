"use client"

import { useState, useEffect } from "react"
import { redirect, useParams, useRouter } from "next/navigation"
import { ArrowLeft, Copy, Check, RefreshCw, Trash2, Loader2, ExternalLink, Shield, Globe, Plus } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import Link from "next/link"
import axios from "axios"

interface Client {
    id: string;
    name: string;
    description: string | null;
    clientType: string;
    allowedScopes: string;
    isActive: boolean;
    websiteUri: string | null;
    logoUri: string | null;
    createdAt: string;
    updatedAt: string;
    redirectUris: { id: string; redirectUri: string }[];
}

export default function ClientDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const clientId = params.id as string

    const [client, setClient] = useState<Client | null>(null);
    const [loading, setloading] = useState(true);
    const [error, setError] = useState("");

    // Secret rotation
    const [rotating, setRotating] = useState(false);
    const [newSecret, setNewSecret] = useState<string | null>(null);
    const [copied, setCopied] = useState<string | null>(null);

    // Deactivate
    const [deactivating, setDeactivating] = useState(false);
    const [confirmDeactivate, setConfirmDeactivate] = useState(false);

    // Edit client config
    const [editing, setEditing] = useState(false);
    const [editForm, setEditForm] = useState({
        name: "",
        description: "",
        websiteUri: "",
        allowedScopes: [] as string[],
        redirectUris: [] as string[],
    });
    const [saving, setSaving] = useState(false);

    useEffect(() => {

        if (!user) return;

        api.get<Client>(`/clients/${clientId}`)
            .then((res) => setClient(res.data))
            .catch(() => setError("Client not found"))
            .finally(() => setloading(false));
    }, [clientId, user]);

    const copy = async (text: string, key: string) => {

        await navigator.clipboard.writeText(text);

        setCopied(key);
        setTimeout(() => setCopied(null), 2000);
    };

    const rotateSecret = async () => {

        setRotating(true);

        try {

            const res = await api.post<{ clientSecret: string }>(`/clients/${clientId}/rotate-secret`);

            setNewSecret(res.data.clientSecret);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to rotate secret");
            }
        } finally {
            setRotating(false);
        }
    };

    const deactivate = async () => {

        setDeactivating(true);

        try {

            await api.delete(`/clients/${clientId}`);
            router.push("/clients");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to deactivate.");
            }
        } finally {
            setDeactivating(false);
            setConfirmDeactivate(false);
        }
    };

    const openEdit = () => {

        setEditForm({
            name: client?.name ?? "",
            description: client?.description ?? "",
            websiteUri: client?.websiteUri ?? "",
            allowedScopes: client?.allowedScopes.split("") ?? [],
            redirectUris: client?.redirectUris.map(r => r.redirectUri) ?? [],
        });
        setEditing(true);
    };

    const saveEdit = async () => {
        setSaving(true);
        setError("");

        try {

            const res = await api.put<Client>(`/clients/${clientId}`, {
                name: editForm.name,
                description: editForm.description || undefined,
                websiteUri: editForm.websiteUri || undefined,
                allowedScopes: editForm.allowedScopes.join(" "),
                redirectUris: editForm.redirectUris.filter(u => u.trim()),
            });

            setClient(res.data);
            setEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setSaving(false);
        }
    }

    if (loading) {
        return (
            <AuthGuard>
                <div
                className="flex-1 flex items-center justify-center"
                style={{ color: "var(--text-tertiary)" }}
                >
                <Loader2 size={18} className="animate-spin" />
                </div>
            </AuthGuard>
        );
    }

    if (error || !client) {
        return (
            <AuthGuard>
                <div className="flex-1 p-7">
                <div className="error-msg">{error || "Client not found."}</div>
                </div>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up max-w-2xl">
            {/* Header */}
            <div className="flex items-start justify-between mb-7">
            <div className="flex items-center gap-3">
                <Link href="/clients" className="btn-secondary" style={{ padding: "7px 10px" }}>
                <ArrowLeft size={13} />
                </Link>
                <div className="flex items-center gap-3">
                <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-base font-semibold"
                    style={{ background: "rgba(99,102,241,0.1)", color: "var(--accent)" }}
                >
                    {client.name[0]?.toUpperCase()}
                </div>
                <div>
                    <div className="flex items-center gap-2">
                    <h1
                        className="text-base font-semibold"
                        style={{ color: "var(--text-primary)" }}
                    >
                        {client.name}
                    </h1>
                    <span className={`badge ${client.isActive ? "badge-green" : "badge-red"}`}>
                        {client.isActive ? "Active" : "Inactive"}
                    </span>
                    </div>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {client.description ?? "No description"}
                    </p>
                </div>
                </div>
            </div>
            {client.websiteUri && (
                <a
                href={client.websiteUri}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ padding: "7px 10px" }}
                >
                <ExternalLink size={13} />
                </a>
            )}
            </div>

            {/* Client ID */}
            <div className="card p-5 mb-4">
            <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>
                Client credentials
            </h2>
            <div className="space-y-3">
                <div>
                <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                    Client ID
                </p>
                <div
                    className="flex items-center justify-between px-3 py-2 rounded-lg"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--border)" }}
                >
                    <code className="mono" style={{ color: "var(--text-primary)" }}>
                    {client.id}
                    </code>
                    <button onClick={() => copy(client.id, "id")} style={{ color: "var(--text-tertiary)" }}>
                    {copied === "id"
                        ? <Check size={13} style={{ color: "var(--success)" }} />
                        : <Copy size={13} />}
                    </button>
                </div>
                </div>

                {client.clientType === "CONFIDENTIAL" && (
                <div>
                    <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                    Client Secret
                    </p>
                    {newSecret ? (
                    <div>
                        <div
                        className="flex items-center justify-between px-3 py-2 rounded-lg mb-2"
                        style={{
                            background: "rgba(52,211,153,0.04)",
                            border: "1px solid rgba(52,211,153,0.2)",
                        }}
                        >
                        <code className="mono" style={{ color: "var(--text-primary)" }}>
                            {newSecret}
                        </code>
                        <button
                            onClick={() => copy(newSecret, "secret")}
                            style={{ color: "var(--text-tertiary)" }}
                        >
                            {copied === "secret"
                            ? <Check size={13} style={{ color: "var(--success)" }} />
                            : <Copy size={13} />}
                        </button>
                        </div>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        Copy this now — it won&apos;t be shown again.
                        </p>
                    </div>
                    ) : (
                    <div className="flex items-center justify-between">
                        <p className="text-xs mono" style={{ color: "var(--text-tertiary)" }}>
                        ••••••••••••••••••••••••••••••••
                        </p>
                        <button
                        onClick={rotateSecret}
                        disabled={rotating}
                        className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
                        style={{
                            border: "1px solid var(--border)",
                            color: "var(--text-secondary)",
                        }}
                        onMouseEnter={(e) => {
                            e.currentTarget.style.borderColor = "var(--border-strong)";
                            e.currentTarget.style.color = "var(--text-primary)";
                        }}
                        onMouseLeave={(e) => {
                            e.currentTarget.style.borderColor = "var(--border)";
                            e.currentTarget.style.color = "var(--text-secondary)";
                        }}
                        >
                        {rotating
                            ? <Loader2 size={11} className="animate-spin" />
                            : <RefreshCw size={11} />}
                        Rotate secret
                        </button>
                    </div>
                    )}
                </div>
                )}
            </div>
            </div>

            {/* Config */}
            <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Configuration
                </h2>
                {!editing ? (
                <button
                    onClick={openEdit}
                    className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                    style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                    onMouseEnter={e => {
                    e.currentTarget.style.borderColor = "var(--border-strong)";
                    e.currentTarget.style.color = "var(--text-primary)";
                    }}
                    onMouseLeave={e => {
                    e.currentTarget.style.borderColor = "var(--border)";
                    e.currentTarget.style.color = "var(--text-secondary)";
                    }}
                >
                    Edit
                </button>
                ) : (
                <div className="flex gap-2">
                    <button
                    onClick={() => setEditing(false)}
                    className="text-xs px-3 py-1.5 rounded-lg"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Cancel
                    </button>
                    <button
                    onClick={saveEdit}
                    disabled={saving}
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                    {saving && <Loader2 size={11} className="animate-spin" />}
                    Save
                    </button>
                </div>
                )}
            </div>

            {editing ? (
                // ── Edit mode ───────────────────────────────────────────────
                <div className="space-y-4">
                <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Name
                    </label>
                    <input
                    type="text"
                    className="input-base"
                    value={editForm.name}
                    onChange={e => setEditForm(p => ({ ...p, name: e.target.value }))}
                    />
                </div>

                <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Description
                    </label>
                    <input
                    type="text"
                    className="input-base"
                    value={editForm.description}
                    onChange={e => setEditForm(p => ({ ...p, description: e.target.value }))}
                    placeholder="What does your app do?"
                    />
                </div>

                <div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                    Website URL
                    </label>
                    <input
                    type="text"
                    className="input-base"
                    value={editForm.websiteUri}
                    onChange={e => setEditForm(p => ({ ...p, websiteUri: e.target.value }))}
                    placeholder="https://yourapp.com"
                    />
                </div>

                {/* Scopes */}
                <div>
                    <label className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                    Allowed scopes
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                    {["openid","profile","email","offline_access","read","write"].map(scope => {
                        const selected = editForm.allowedScopes.includes(scope);
                        return (
                        <button
                            key={scope}
                            type="button"
                            onClick={() => setEditForm(p => ({
                            ...p,
                            allowedScopes: selected
                                ? p.allowedScopes.filter(s => s !== scope)
                                : [...p.allowedScopes, scope],
                            }))}
                            className="flex items-center gap-2 p-2 rounded-lg text-left transition-all"
                            style={{
                            background: selected ? "rgba(99,102,241,0.08)" : "rgba(255,255,255,0.02)",
                            border: `1px solid ${selected ? "rgba(99,102,241,0.25)" : "var(--border)"}`,
                            }}
                        >
                            <div style={{
                            width: 13, height: 13, borderRadius: 3, flexShrink: 0,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            background: selected ? "var(--accent)" : "transparent",
                            border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}`,
                            }}>
                            {selected && <Check size={9} color="white" strokeWidth={3} />}
                            </div>
                            <code className="mono" style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>
                            {scope}
                            </code>
                        </button>
                        );
                    })}
                    </div>
                </div>

                {/* Redirect URIs */}
                <div>
                    <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                        Redirect URIs
                    </label>
                    <button
                        type="button"
                        onClick={() => setEditForm(p => ({ ...p, redirectUris: [...p.redirectUris, ""] }))}
                        className="text-xs flex items-center gap-1"
                        style={{ color: "var(--accent)" }}
                    >
                        <Plus size={11} /> Add
                    </button>
                    </div>
                    <div className="space-y-2">
                    {editForm.redirectUris.map((uri, i) => (
                        <div key={i} className="flex gap-2">
                        <input
                            type="text"
                            className="input-base"
                            value={uri}
                            onChange={e => setEditForm(p => ({
                            ...p,
                            redirectUris: p.redirectUris.map((u, idx) => idx === i ? e.target.value : u),
                            }))}
                            placeholder="https://yourapp.com/callback"
                        />
                        {editForm.redirectUris.length > 1 && (
                            <button
                            type="button"
                            onClick={() => setEditForm(p => ({
                                ...p,
                                redirectUris: p.redirectUris.filter((_, idx) => idx !== i),
                            }))}
                            className="flex-shrink-0 p-2 rounded-lg transition-colors"
                            style={{ color: "var(--text-tertiary)" }}
                            onMouseEnter={e => {
                                e.currentTarget.style.color = "var(--danger)";
                                e.currentTarget.style.background = "var(--danger-bg)";
                            }}
                            onMouseLeave={e => {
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
                </div>
            ) : (
                // ── View mode (existing display code) ───────────────────────
                <div className="space-y-3">
                <div
                    className="flex items-center justify-between py-2"
                    style={{ borderBottom: "1px solid var(--border)" }}
                >
                    <div className="flex items-center gap-2">
                    <Shield size={12} style={{ color: "var(--text-tertiary)" }} />
                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Client type</span>
                    </div>
                    <span className={`badge ${client.clientType === "CONFIDENTIAL" ? "badge-purple" : "badge-gray"}`}>
                    {client.clientType === "CONFIDENTIAL" ? "Confidential" : "Public"}
                    </span>
                </div>

                <div
                    className="flex items-start justify-between py-2"
                    style={{ borderBottom: "1px solid var(--border)" }}
                >
                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Allowed scopes</span>
                    <div className="flex flex-wrap gap-1 justify-end max-w-xs">
                    {client.allowedScopes.split(" ").map(s => (
                        <span key={s} className="badge badge-gray">{s}</span>
                    ))}
                    </div>
                </div>

                <div className="py-2">
                    <div className="flex items-center justify-between mb-2">
                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Redirect URIs</span>
                    </div>
                    <div className="space-y-1.5">
                    {client.redirectUris.map(r => (
                        <div
                        key={r.id}
                        className="flex items-center justify-between px-3 py-1.5 rounded-lg"
                        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid var(--border)" }}
                        >
                        <div className="flex items-center gap-2">
                            <Globe size={11} style={{ color: "var(--text-tertiary)" }} />
                            <code className="mono" style={{ color: "var(--text-secondary)" }}>
                            {r.redirectUri}
                            </code>
                        </div>
                        <button
                            onClick={() => copy(r.redirectUri, r.id)}
                            style={{ color: "var(--text-tertiary)" }}
                        >
                            {copied === r.id
                            ? <Check size={11} style={{ color: "var(--success)" }} />
                            : <Copy size={11} />}
                        </button>
                        </div>
                    ))}
                    </div>
                </div>
                </div>
            )}
            </div>

            {/* Danger zone */}
            {client.isActive && (
            <div
                className="card p-5"
                style={{ borderColor: "var(--danger-border)" }}
            >
                <h2
                className="text-xs font-medium mb-3"
                style={{ color: "var(--danger)" }}
                >
                Danger zone
                </h2>
                {confirmDeactivate ? (
                <div>
                    <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                    This will deactivate the client and revoke all issued tokens. Are you sure?
                    </p>
                    <div className="flex gap-2">
                    <button
                        onClick={deactivate}
                        disabled={deactivating}
                        className="btn-danger"
                    >
                        {deactivating && <Loader2 size={12} className="animate-spin" />}
                        Yes, deactivate
                    </button>
                    <button
                        onClick={() => setConfirmDeactivate(false)}
                        className="btn-secondary"
                    >
                        Cancel
                    </button>
                    </div>
                </div>
                ) : (
                <div className="flex items-center justify-between">
                    <div>
                    <p className="text-xs font-medium mb-0.5" style={{ color: "var(--text-primary)" }}>
                        Deactivate client
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Revokes all tokens and disables this client
                    </p>
                    </div>
                    <button
                    onClick={() => setConfirmDeactivate(true)}
                    className="btn-danger"
                    >
                    <Trash2 size={13} />
                    Deactivate
                    </button>
                </div>
                )}
            </div>
            )}
        </div>
        </AuthGuard>
    );
}
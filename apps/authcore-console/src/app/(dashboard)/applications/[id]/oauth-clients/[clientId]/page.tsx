"use client"

import { useState, useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { Copy, Check, RefreshCw, Trash2, Loader2, Eye, EyeOff, Plus, Globe } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { Skeleton } from "@/components/ui/skeleton"
import {
    SCOPES,
    PLATFORMS,
    platformLabel,
    GRANT_TYPE_LABELS,
    RESPONSE_TYPE_LABELS,
    TOKEN_ENDPOINT_AUTH_METHOD_LABELS,
} from "@/lib/oauth-client-options"
import axios from "axios"

interface OAuthClient {
    id: string;
    applicationId: string;
    name: string;
    platform: string;
    clientId: string;
    clientType: "PUBLIC" | "CONFIDENTIAL";
    allowedScopes: string;
    grantTypes: string[];
    responseTypes: string[];
    tokenEndpointAuthMethod: string;
    pkceRequired: boolean;
    accessTokenLifetimeSeconds: number | null;
    refreshTokenLifetimeSeconds: number | null;
    refreshRotationEnabled: boolean;
    enabled: boolean;
    createdAt: string;
    redirectUris: { id: string; redirectUri: string }[];
}

export default function OAuthClientDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string;
    const clientId = params.clientId as string;

    const [client, setClient] = useState<OAuthClient | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    // General
    const [nameEditing, setNameEditing] = useState(false);
    const [nameForm, setNameForm] = useState("");
    const [nameSaving, setNameSaving] = useState(false);

    // Credentials
    const [rotating, setRotating] = useState(false);
    const [newSecret, setNewSecret] = useState<string | null>(null);
    const [showSecret, setShowSecret] = useState(false);
    const [copied, setCopied] = useState<string | null>(null);

    // OAuth section
    const [oauthEditing, setOauthEditing] = useState(false);
    const [oauthForm, setOauthForm] = useState({ allowedScopes: [] as string[], redirectUris: [] as string[] });
    const [oauthSaving, setOauthSaving] = useState(false);

    // Security section
    const [securityEditing, setSecurityEditing] = useState(false);
    const [securityForm, setSecurityForm] = useState({ accessTokenLifetimeSeconds: "", refreshTokenLifetimeSeconds: "", refreshRotationEnabled: true });
    const [securitySaving, setSecuritySaving] = useState(false);

    // Danger zone
    const [togglingEnabled, setTogglingEnabled] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {

        if (!user) return;

        api.get<OAuthClient>(`/clients/${clientId}`)
            .then((res) => setClient(res.data))
            .catch(() => setError("OAuth client not found"))
            .finally(() => setLoading(false));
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
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to rotate secret");
        } finally {
            setRotating(false);
        }
    };

    const openNameEdit = () => {
        setNameForm(client?.name ?? "");
        setNameEditing(true);
    };

    const saveName = async () => {
        setNameSaving(true);
        setError("");
        try {
            const res = await api.put<OAuthClient>(`/clients/${clientId}`, { name: nameForm });
            setClient(res.data);
            setNameEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setNameSaving(false);
        }
    };

    const openOauthEdit = () => {
        setOauthForm({
            allowedScopes: client?.allowedScopes.split(" ") ?? [],
            redirectUris: client?.redirectUris.map((r) => r.redirectUri) ?? [],
        });
        setOauthEditing(true);
    };

    const saveOauthEdit = async () => {
        setOauthSaving(true);
        setError("");
        try {
            const res = await api.put<OAuthClient>(`/clients/${clientId}`, {
                allowedScopes: oauthForm.allowedScopes.join(" "),
                redirectUris: oauthForm.redirectUris.filter((u) => u.trim()),
            });
            setClient(res.data);
            setOauthEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setOauthSaving(false);
        }
    };

    const openSecurityEdit = () => {
        setSecurityForm({
            accessTokenLifetimeSeconds: client?.accessTokenLifetimeSeconds?.toString() ?? "",
            refreshTokenLifetimeSeconds: client?.refreshTokenLifetimeSeconds?.toString() ?? "",
            refreshRotationEnabled: client?.refreshRotationEnabled ?? true,
        });
        setSecurityEditing(true);
    };

    const saveSecurityEdit = async () => {
        setSecuritySaving(true);
        setError("");
        try {
            const res = await api.put<OAuthClient>(`/clients/${clientId}`, {
                accessTokenLifetimeSeconds: securityForm.accessTokenLifetimeSeconds.trim() ? Number(securityForm.accessTokenLifetimeSeconds) : null,
                refreshTokenLifetimeSeconds: securityForm.refreshTokenLifetimeSeconds.trim() ? Number(securityForm.refreshTokenLifetimeSeconds) : null,
                refreshRotationEnabled: securityForm.refreshRotationEnabled,
            });
            setClient(res.data);
            setSecurityEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setSecuritySaving(false);
        }
    };

    const toggleEnabled = async () => {
        if (!client) return;
        setTogglingEnabled(true);
        try {
            const res = await api.put<OAuthClient>(`/clients/${clientId}`, { enabled: !client.enabled });
            setClient(res.data);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to update status.");
        } finally {
            setTogglingEnabled(false);
        }
    };

    const deleteClient = async () => {
        setDeleting(true);
        try {
            await api.delete(`/clients/${clientId}`);
            router.push(`/applications/${applicationId}/oauth-clients`);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to delete OAuth client.");
                setDeleting(false);
                setConfirmDelete(false);
            }
        }
    };

    if (loading) {
        return (
            <AuthGuard>
                <div className="flex-1 p-7 fade-up">
                    <div className="flex items-center gap-3 mb-7">
                        <Skeleton className="w-10 h-10 rounded-xl" />
                        <div>
                            <Skeleton className="h-4 w-32 mb-2" />
                            <Skeleton className="h-3 w-44" />
                        </div>
                    </div>
                    <div className="space-y-4">
                        {[1, 2, 3].map((i) => (
                            <div key={i} className="card p-5">
                                <Skeleton className="h-3 w-32 mb-3" />
                                <Skeleton className="h-9 w-full rounded-lg" />
                            </div>
                        ))}
                    </div>
                </div>
            </AuthGuard>
        );
    }

    if (error && !client) {
        return (
            <AuthGuard>
                <div className="flex-1 p-7">
                    <div className="error-msg">{error}</div>
                </div>
            </AuthGuard>
        );
    }

    if (!client) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-7">
                <div>
                    <h1 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>
                        {client.name}
                    </h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {platformLabel(client.platform)} OAuth client
                    </p>
                </div>
                <span className={`badge ${client.enabled ? "badge-green" : "badge-amber"}`}>
                    {client.enabled ? "Enabled" : "Disabled"}
                </span>
            </div>

            {error && <div className="error-msg mb-4">{error}</div>}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <div className="lg:col-span-3 space-y-4">

                {/* 1. General */}
                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>General</h2>
                        {!nameEditing ? (
                            <button onClick={openNameEdit} className="text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                                Edit
                            </button>
                        ) : (
                            <div className="flex gap-2">
                                <button onClick={() => setNameEditing(false)} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--text-secondary)" }}>Cancel</button>
                                <button onClick={saveName} disabled={nameSaving} className="btn-primary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                                    {nameSaving && <Loader2 size={11} className="animate-spin" />}
                                    Save
                                </button>
                            </div>
                        )}
                    </div>
                    {nameEditing ? (
                        <div>
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Name</label>
                            <input type="text" className="input-base" value={nameForm} onChange={(e) => setNameForm(e.target.value)} />
                        </div>
                    ) : (
                        <div className="flex items-center justify-between py-2">
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Name</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>{client.name}</span>
                        </div>
                    )}
                </div>

                {/* 3. Credentials */}
                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>Credentials</h2>
                    <div className="space-y-3">
                        <div>
                            <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>Client ID</p>
                            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                <code className="mono flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>{client.clientId}</code>
                                <button onClick={() => copy(client.clientId, "id")} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                    {copied === "id" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                </button>
                            </div>
                        </div>

                        {client.clientType === "CONFIDENTIAL" && (
                            <div>
                                <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>Client Secret</p>
                                {newSecret ? (
                                    <div>
                                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2" style={{ background: "var(--success-bg)", border: "1px solid var(--success)" }}>
                                            <code className="mono flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                                                {showSecret ? newSecret : "•".repeat(32)}
                                            </code>
                                            <button onClick={() => setShowSecret((s) => !s)} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                                {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                                            </button>
                                            <button onClick={() => copy(newSecret, "secret")} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                                {copied === "secret" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                            </button>
                                        </div>
                                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Copy this now — it won&apos;t be shown again.</p>
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-between">
                                        <p className="text-xs mono" style={{ color: "var(--text-tertiary)" }}>••••••••••••••••••••••••••••••••</p>
                                        <button
                                            onClick={rotateSecret}
                                            disabled={rotating}
                                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
                                            style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                        >
                                            {rotating ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
                                            Rotate secret
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* 4. OAuth */}
                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>OAuth</h2>
                        {!oauthEditing ? (
                            <button onClick={openOauthEdit} className="text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                                Edit
                            </button>
                        ) : (
                            <div className="flex gap-2">
                                <button onClick={() => setOauthEditing(false)} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--text-secondary)" }}>Cancel</button>
                                <button onClick={saveOauthEdit} disabled={oauthSaving} className="btn-primary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                                    {oauthSaving && <Loader2 size={11} className="animate-spin" />}
                                    Save
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="space-y-3">
                        {oauthEditing ? (
                            <>
                                <div>
                                    <label className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>Allowed scopes</label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {SCOPES.map(({ value }) => {
                                            const selected = oauthForm.allowedScopes.includes(value);
                                            return (
                                                <button
                                                    key={value}
                                                    type="button"
                                                    onClick={() => setOauthForm((p) => ({
                                                        ...p,
                                                        allowedScopes: selected ? p.allowedScopes.filter((s) => s !== value) : [...p.allowedScopes, value],
                                                    }))}
                                                    className="flex items-center gap-2 p-2 rounded-lg text-left transition-all"
                                                    style={{ background: selected ? "var(--color-surface-card)" : "var(--color-canvas)", border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}` }}
                                                >
                                                    <div style={{ width: 13, height: 13, borderRadius: 3, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: selected ? "var(--accent)" : "transparent", border: `1.5px solid ${selected ? "var(--accent)" : "var(--border-strong)"}` }}>
                                                        {selected && <Check size={9} color="white" strokeWidth={3} />}
                                                    </div>
                                                    <code className="mono" style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>{value}</code>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Redirect URIs</label>
                                        <button type="button" onClick={() => setOauthForm((p) => ({ ...p, redirectUris: [...p.redirectUris, ""] }))} className="text-xs flex items-center gap-1" style={{ color: "var(--accent)" }}>
                                            <Plus size={11} /> Add
                                        </button>
                                    </div>
                                    <div className="space-y-2">
                                        {oauthForm.redirectUris.map((uri, i) => (
                                            <div key={i} className="flex gap-2">
                                                <input
                                                    type="text"
                                                    className="input-base"
                                                    value={uri}
                                                    onChange={(e) => setOauthForm((p) => ({ ...p, redirectUris: p.redirectUris.map((u, idx) => (idx === i ? e.target.value : u)) }))}
                                                    placeholder="https://yourapp.com/callback"
                                                />
                                                {oauthForm.redirectUris.length > 1 && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setOauthForm((p) => ({ ...p, redirectUris: p.redirectUris.filter((_, idx) => idx !== i) }))}
                                                        className="shrink-0 p-2 rounded-lg transition-colors"
                                                        style={{ color: "var(--text-tertiary)" }}
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="flex items-start justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Allowed scopes</span>
                                    <div className="flex flex-wrap gap-1 justify-end max-w-xs">
                                        {client.allowedScopes.split(" ").map((s) => (
                                            <span key={s} className="badge badge-gray">{s}</span>
                                        ))}
                                    </div>
                                </div>

                                <div className="py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                    <span className="text-xs block mb-2" style={{ color: "var(--text-secondary)" }}>Redirect URIs</span>
                                    <div className="space-y-1.5">
                                        {client.redirectUris.map((r) => (
                                            <div key={r.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                                <div className="flex items-center gap-2">
                                                    <Globe size={11} style={{ color: "var(--text-tertiary)" }} />
                                                    <code className="mono" style={{ color: "var(--text-secondary)" }}>{r.redirectUri}</code>
                                                </div>
                                                <button onClick={() => copy(r.redirectUri, r.id)} style={{ color: "var(--text-tertiary)" }}>
                                                    {copied === r.id ? <Check size={11} style={{ color: "var(--success)" }} /> : <Copy size={11} />}
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Grant types</span>
                                    <div className="flex flex-wrap gap-1 justify-end max-w-xs">
                                        {client.grantTypes.map((g) => <span key={g} className="badge badge-gray">{GRANT_TYPE_LABELS[g] ?? g}</span>)}
                                    </div>
                                </div>

                                <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Response types</span>
                                    <div className="flex flex-wrap gap-1 justify-end max-w-xs">
                                        {client.responseTypes.map((r) => <span key={r} className="badge badge-gray">{RESPONSE_TYPE_LABELS[r] ?? r}</span>)}
                                    </div>
                                </div>

                                <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>PKCE</span>
                                    <span className={`badge ${client.pkceRequired ? "badge-green" : "badge-gray"}`}>{client.pkceRequired ? "Required" : "Not required"}</span>
                                </div>

                                <div className="flex items-center justify-between py-2">
                                    <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Token endpoint auth method</span>
                                    <span className="badge badge-gray">{TOKEN_ENDPOINT_AUTH_METHOD_LABELS[client.tokenEndpointAuthMethod] ?? client.tokenEndpointAuthMethod}</span>
                                </div>
                            </>
                        )}
                    </div>
                </div>

            </div>

            <div className="lg:col-span-2 space-y-4">

                {/* 2. Platform */}
                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>Platform</h2>
                    <div className="flex items-center justify-between py-2">
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Platform type</span>
                        <span className="badge badge-gray">{PLATFORMS.find((p) => p.value === client.platform)?.label ?? client.platform}</span>
                    </div>
                    <div className="flex items-center justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Status</span>
                        <span className={`badge ${client.enabled ? "badge-green" : "badge-amber"}`}>
                            {client.enabled ? "Enabled" : "Disabled"}
                        </span>
                    </div>
                </div>

                {/* 5. Security */}
                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Security</h2>
                        {!securityEditing ? (
                            <button onClick={openSecurityEdit} className="text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                                Edit
                            </button>
                        ) : (
                            <div className="flex gap-2">
                                <button onClick={() => setSecurityEditing(false)} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--text-secondary)" }}>Cancel</button>
                                <button onClick={saveSecurityEdit} disabled={securitySaving} className="btn-primary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                                    {securitySaving && <Loader2 size={11} className="animate-spin" />}
                                    Save
                                </button>
                            </div>
                        )}
                    </div>

                    {securityEditing ? (
                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Access token lifetime (seconds)</label>
                                <input
                                    type="number"
                                    className="input-base"
                                    placeholder="Platform default"
                                    value={securityForm.accessTokenLifetimeSeconds}
                                    onChange={(e) => setSecurityForm((p) => ({ ...p, accessTokenLifetimeSeconds: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Refresh token lifetime (seconds)</label>
                                <input
                                    type="number"
                                    className="input-base"
                                    placeholder="Platform default"
                                    value={securityForm.refreshTokenLifetimeSeconds}
                                    onChange={(e) => setSecurityForm((p) => ({ ...p, refreshTokenLifetimeSeconds: e.target.value }))}
                                />
                            </div>
                            <div className="flex items-center justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                                <div>
                                    <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Refresh token rotation</p>
                                    <p className="text-xs mt-0.5 max-w-sm" style={{ color: "var(--text-tertiary)" }}>
                                        Disabling this removes reuse-detection for this client&apos;s refresh tokens.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSecurityForm((p) => ({ ...p, refreshRotationEnabled: !p.refreshRotationEnabled }))}
                                    role="switch"
                                    aria-checked={securityForm.refreshRotationEnabled}
                                    className="shrink-0 relative rounded-full transition-colors"
                                    style={{ width: 36, height: 20, background: securityForm.refreshRotationEnabled ? "var(--accent)" : "var(--border-strong)" }}
                                >
                                    <span className="absolute rounded-full transition-transform" style={{ width: 16, height: 16, top: 2, left: 2, background: "white", transform: securityForm.refreshRotationEnabled ? "translateX(16px)" : "translateX(0)" }} />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-0">
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Access token lifetime</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>
                                    {client.accessTokenLifetimeSeconds ? `${client.accessTokenLifetimeSeconds}s` : "Platform default"}
                                </span>
                            </div>
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Refresh token lifetime</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>
                                    {client.refreshTokenLifetimeSeconds ? `${client.refreshTokenLifetimeSeconds}s` : "Platform default"}
                                </span>
                            </div>
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Refresh token rotation</span>
                                <span className={`badge ${client.refreshRotationEnabled ? "badge-green" : "badge-amber"}`}>
                                    {client.refreshRotationEnabled ? "Enabled" : "Disabled"}
                                </span>
                            </div>
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>DPoP</span>
                                <span className="badge badge-gray">Coming soon</span>
                            </div>
                            <div className="flex items-center justify-between py-2">
                                <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>mTLS</span>
                                <span className="badge badge-gray">Coming soon</span>
                            </div>
                        </div>
                    )}
                </div>

            </div>
            </div>

            {/* 6. Danger zone — full-width, bottom of page */}
            <div className="card p-5 mt-5" style={{ borderColor: "var(--danger-border)" }}>
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--danger)" }}>Danger zone</h2>

                    <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                        <div>
                            <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                                {client.enabled ? "Disable OAuth Client" : "Enable OAuth Client"}
                            </p>
                            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                {client.enabled ? "Blocks this client immediately — reversible." : "Re-enables this client."}
                            </p>
                        </div>
                        <button onClick={toggleEnabled} disabled={togglingEnabled} className={client.enabled ? "btn-danger" : "btn-primary"}>
                            {togglingEnabled && <Loader2 size={12} className="animate-spin" />}
                            {client.enabled ? "Disable" : "Enable"}
                        </button>
                    </div>

                    <div className="pt-3">
                        {confirmDelete ? (
                            <div>
                                <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                                    This immediately and permanently deletes this OAuth client and its credentials — no
                                    retention window. This can&apos;t be undone.
                                </p>
                                <div className="flex gap-2">
                                    <button onClick={deleteClient} disabled={deleting} className="btn-danger">
                                        {deleting && <Loader2 size={12} className="animate-spin" />}
                                        Yes, delete permanently
                                    </button>
                                    <button onClick={() => setConfirmDelete(false)} className="btn-secondary">Cancel</button>
                                </div>
                            </div>
                        ) : (
                            <div className="flex items-center justify-between">
                                <div>
                                    <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete OAuth Client</p>
                                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Immediately and permanently deletes this client</p>
                                </div>
                                <button onClick={() => setConfirmDelete(true)} className="btn-danger">
                                    <Trash2 size={13} />
                                    Delete
                                </button>
                            </div>
                        )}
                    </div>
                </div>
        </div>
        </AuthGuard>
    );
}

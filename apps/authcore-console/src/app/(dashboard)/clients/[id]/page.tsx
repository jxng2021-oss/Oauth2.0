"use client"

import { useState, useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { Copy, Check, RefreshCw, Trash2, Loader2, ExternalLink, Shield, Globe, Plus, Eye, EyeOff, RotateCcw, X } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { Skeleton } from "@/components/ui/skeleton"
import {
    type SignInOptionKey,
    type AppearanceKey,
    BASIC_METHOD_KEYS,
    IMPLEMENTED_OAUTH_PROVIDERS,
    OAUTH_PROVIDER_META,
    SIGNIN_OPTIONS,
    APPEARANCE_OPTIONS,
    toggleSignInOption,
} from "@/lib/signin-options"
import axios from "axios"

interface Client {
    id: string;
    publicClientId: string;
    name: string;
    description: string | null;
    clientType: string;
    allowedScopes: string;
    signInMethods: string;
    appearance: string;
    mfaEnabled: boolean;
    isActive: boolean;
    deactivatedAt: string | null;
    websiteUri: string | null;
    logoUri: string | null;
    createdAt: string;
    updatedAt: string;
    redirectUris: { id: string; redirectUri: string }[];
}

interface OAuthProviderInfo {
    provider: string;
    providerClientId: string;
    callbackUrl: string;
}

const RETENTION_DAYS = 30;

function daysLeft(deactivatedAt: string): number {
    const deadline = new Date(deactivatedAt).getTime() + RETENTION_DAYS * 86400000;
    return Math.max(0, Math.ceil((deadline - Date.now()) / 86400000));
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

    // Deactivate / reactivate / permanently delete
    const [deactivating, setDeactivating] = useState(false);
    const [confirmDeactivate, setConfirmDeactivate] = useState(false);
    const [activating, setActivating] = useState(false);
    const [showSecret, setShowSecret] = useState(false);
    const [purging, setPurging] = useState(false);
    const [confirmPurge, setConfirmPurge] = useState(false);

    // Application credentials: name / description / website / logo
    const [appEditing, setAppEditing] = useState(false);
    const [appForm, setAppForm] = useState({ name: "", description: "", websiteUri: "", logoUri: "" });
    const [appSaving, setAppSaving] = useState(false);

    // Configuration: allowed scopes + redirect URIs (client type is fixed at creation)
    const [configEditing, setConfigEditing] = useState(false);
    const [configForm, setConfigForm] = useState({ allowedScopes: [] as string[], redirectUris: [] as string[] });
    const [configSaving, setConfigSaving] = useState(false);

    // Sign-in methods: email/phone/username only — Google/GitHub are enabled by configuring
    // their credentials below, not toggled here.
    const [signInEditing, setSignInEditing] = useState(false);
    const [signInForm, setSignInForm] = useState<Set<SignInOptionKey>>(new Set());
    const [signInSaving, setSignInSaving] = useState(false);

    // Appearance
    const [appearanceEditing, setAppearanceEditing] = useState(false);
    const [appearanceForm, setAppearanceForm] = useState<AppearanceKey>("light");
    const [appearanceSaving, setAppearanceSaving] = useState(false);

    // Security: MFA toggle — drives whether the Users page shows the MFA column/filter
    const [mfaSaving, setMfaSaving] = useState(false);

    const toggleMfaEnabled = async () => {
        if (!client) return;
        setMfaSaving(true);
        try {
            const res = await api.put<Client>(`/clients/${clientId}`, { mfaEnabled: !client.mfaEnabled });
            setClient(res.data);
        } catch {
            // no-op — button just stays at its current state on failure
        } finally {
            setMfaSaving(false);
        }
    };

    // OAuth provider (bring-your-own Google/GitHub app) credentials
    const [oauthProviders, setOauthProviders] = useState<OAuthProviderInfo[]>([]);
    const [providerEditing, setProviderEditing] = useState<string | null>(null);
    const [providerForm, setProviderForm] = useState({ clientId: "", clientSecret: "" });
    const [providerShowSecret, setProviderShowSecret] = useState(false);
    const [providerSaving, setProviderSaving] = useState(false);
    const [providerError, setProviderError] = useState("");
    const [showAddProviderMenu, setShowAddProviderMenu] = useState(false);

    useEffect(() => {

        if (!user) return;

        api.get<Client>(`/clients/${clientId}`)
            .then((res) => setClient(res.data))
            .catch(() => setError("Client not found"))
            .finally(() => setloading(false));

        api.get<OAuthProviderInfo[]>(`/clients/${clientId}/oauth-providers`)
            .then((res) => setOauthProviders(res.data))
            .catch(() => {});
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

    const activate = async () => {

        setActivating(true);

        try {

            await api.post(`/clients/${clientId}/activate`);
            const res = await api.get<Client>(`/clients/${clientId}`);
            setClient(res.data);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to reactivate.");
            }
        } finally {
            setActivating(false);
        }
    };

    const purge = async () => {

        setPurging(true);

        try {

            await api.delete(`/clients/${clientId}/purge`);
            router.push("/clients");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to delete client.");
            }
        } finally {
            setPurging(false);
            setConfirmPurge(false);
        }
    };

    // ── Application credentials edit (name / description / website / logo) ──
    const openAppEdit = () => {
        setAppForm({
            name: client?.name ?? "",
            description: client?.description ?? "",
            websiteUri: client?.websiteUri ?? "",
            logoUri: client?.logoUri ?? "",
        });
        setAppEditing(true);
    };

    const saveAppEdit = async () => {
        setAppSaving(true);
        setError("");

        try {
            const res = await api.put<Client>(`/clients/${clientId}`, {
                name: appForm.name,
                description: appForm.description || undefined,
                websiteUri: appForm.websiteUri || undefined,
                logoUri: appForm.logoUri.trim() || undefined,
            });

            setClient(res.data);
            setAppEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setAppSaving(false);
        }
    };

    // ── Configuration edit (allowed scopes + redirect URIs) ──
    const openConfigEdit = () => {
        setConfigForm({
            allowedScopes: client?.allowedScopes.split(" ") ?? [],
            redirectUris: client?.redirectUris.map(r => r.redirectUri) ?? [],
        });
        setConfigEditing(true);
    };

    const saveConfigEdit = async () => {
        setConfigSaving(true);
        setError("");

        try {
            const res = await api.put<Client>(`/clients/${clientId}`, {
                allowedScopes: configForm.allowedScopes.join(" "),
                redirectUris: configForm.redirectUris.filter(u => u.trim()),
            });

            setClient(res.data);
            setConfigEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setConfigSaving(false);
        }
    };

    // ── Sign-in methods edit (email / phone / username only) ──
    const openSignInEdit = () => {
        const basics = (client?.signInMethods.split(" ") ?? [])
            .filter((m): m is SignInOptionKey => BASIC_METHOD_KEYS.includes(m as SignInOptionKey));
        setSignInForm(new Set(basics));
        setSignInEditing(true);
    };

    const saveSignInEdit = async () => {
        setSignInSaving(true);
        setError("");

        try {
            const oauthMethods = (client?.signInMethods.split(" ") ?? [])
                .filter(m => IMPLEMENTED_OAUTH_PROVIDERS.includes(m as SignInOptionKey));
            const combined = [...Array.from(signInForm), ...oauthMethods].join(" ");

            const res = await api.put<Client>(`/clients/${clientId}`, { signInMethods: combined });

            setClient(res.data);
            setSignInEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setSignInSaving(false);
        }
    };

    // ── Appearance edit ──
    const openAppearanceEdit = () => {
        setAppearanceForm((client?.appearance ?? "light") as AppearanceKey);
        setAppearanceEditing(true);
    };

    const saveAppearanceEdit = async () => {
        setAppearanceSaving(true);
        setError("");

        try {
            const res = await api.put<Client>(`/clients/${clientId}`, { appearance: appearanceForm });

            setClient(res.data);
            setAppearanceEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setAppearanceSaving(false);
        }
    };

    const openProviderEdit = (provider: string) => {
        const existing = oauthProviders.find((p) => p.provider === provider);
        setProviderForm({ clientId: existing?.providerClientId ?? "", clientSecret: "" });
        setProviderShowSecret(false);
        setProviderError("");
        setProviderEditing(provider);
    };

    const saveProviderCred = async (provider: string) => {

        setProviderSaving(true);
        setProviderError("");

        try {

            const res = await api.put<OAuthProviderInfo[]>(`/clients/${clientId}/oauth-providers/${provider}`, {
                providerClientId: providerForm.clientId,
                providerClientSecret: providerForm.clientSecret,
            });

            setOauthProviders(res.data);
            setProviderEditing(null);

            // Saving credentials auto-enables the provider as a sign-in method server-side —
            // refetch so the sign-in methods card reflects it.
            const refreshed = await api.get<Client>(`/clients/${clientId}`);
            setClient(refreshed.data);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setProviderError(err.response?.data?.message ?? "Failed to save credentials.");
            }
        } finally {
            setProviderSaving(false);
        }
    };

    const removeProviderCred = async (provider: string) => {

        setProviderSaving(true);

        try {

            await api.delete(`/clients/${clientId}/oauth-providers/${provider}`);
            setOauthProviders((prev) => prev.filter((p) => p.provider !== provider));

            // Removing credentials auto-disables the provider as a sign-in method server-side.
            const refreshed = await api.get<Client>(`/clients/${clientId}`);
            setClient(refreshed.data);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to remove credentials.");
            }
        } finally {
            setProviderSaving(false);
        }
    };

    if (loading) {
        return (
            <AuthGuard>
                <div className="flex-1 p-7 fade-up max-w-7xl mx-auto">
                    {/* Header */}
                    <div className="flex items-center gap-3 mb-7">
                        <Skeleton className="h-8 w-8 rounded-lg" />
                        <Skeleton className="w-10 h-10 rounded-xl" />
                        <div>
                            <Skeleton className="h-4 w-32 mb-2" />
                            <Skeleton className="h-3 w-44" />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                        <div className="lg:col-span-3 space-y-4">
                            <div className="card p-5">
                                <Skeleton className="h-3 w-32 mb-3" />
                                <div className="space-y-3">
                                    <div>
                                        <Skeleton className="h-3 w-16 mb-1.5" />
                                        <Skeleton className="h-9 w-full rounded-lg" />
                                    </div>
                                    <div>
                                        <Skeleton className="h-3 w-20 mb-1.5" />
                                        <Skeleton className="h-9 w-full rounded-lg" />
                                    </div>
                                </div>
                            </div>

                            <div className="card p-5">
                                <Skeleton className="h-3 w-28 mb-3" />
                                <div className="space-y-3">
                                    <Skeleton className="h-8 w-full rounded-lg" />
                                    <Skeleton className="h-8 w-full rounded-lg" />
                                    <Skeleton className="h-10 w-full rounded-lg" />
                                </div>
                            </div>
                        </div>

                        <div className="lg:col-span-2 space-y-4">
                            <div className="card p-5">
                                <Skeleton className="h-3 w-24 mb-3" />
                                <div className="flex items-center justify-between">
                                    <div>
                                        <Skeleton className="h-3 w-32 mb-1.5" />
                                        <Skeleton className="h-3 w-48" />
                                    </div>
                                    <Skeleton className="h-8 w-28 rounded-lg" />
                                </div>
                            </div>
                        </div>
                    </div>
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
        <div className="flex-1 p-7 fade-up max-w-7xl mx-auto">
            {/* Header */}
            <div className="flex items-start justify-between mb-7">
            <div className="flex items-center gap-3">
                <div className="flex items-center gap-3">
                <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-base font-semibold overflow-hidden shrink-0"
                    style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                >
                    {client.logoUri ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={client.logoUri} alt="" className="w-full h-full object-cover" />
                    ) : (
                        client.name[0]?.toUpperCase()
                    )}
                </div>
                <div>
                    <h1
                        className="text-base font-semibold"
                        style={{ color: "var(--text-primary)" }}
                    >
                        {client.name}
                    </h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {client.description ?? "No description"}
                    </p>
                </div>
                </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
            <span className={`badge ${client.isActive ? "badge-green" : "badge-amber"}`}>
                {client.isActive ? "Active" : "Deactivated"}
            </span>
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
            </div>

            {!client.isActive && client.deactivatedAt && (
            <div
                className="card p-4 mb-4"
                style={{ background: "var(--warning-bg)", borderColor: "var(--warning)" }}
            >
                <div className="flex items-center justify-between gap-3">
                <div>
                <p className="text-xs font-medium mb-0.5" style={{ color: "var(--warning)" }}>
                    Deactivated — {daysLeft(client.deactivatedAt)} day{daysLeft(client.deactivatedAt) !== 1 ? "s" : ""} left to reactivate
                </p>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    After that, this client and its credentials are permanently deleted.
                </p>
                </div>
                <div className="flex gap-2 shrink-0">
                    <button
                    onClick={activate}
                    disabled={activating}
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                    {activating ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                    Reactivate
                    </button>
                    {!confirmPurge && (
                        <button
                        onClick={() => setConfirmPurge(true)}
                        className="btn-danger"
                        style={{ padding: "6px 14px", fontSize: "12px" }}
                        >
                        <Trash2 size={12} />
                        Delete now
                        </button>
                    )}
                </div>
                </div>

                {confirmPurge && (
                    <div className="mt-3 pt-3" style={{ borderTop: "1px solid var(--warning)" }}>
                        <p className="text-xs mb-2" style={{ color: "var(--text-secondary)" }}>
                            This permanently deletes the client and all its credentials right now, skipping the rest of the
                            countdown above. This can&apos;t be undone.
                        </p>
                        <div className="flex gap-2">
                            <button onClick={purge} disabled={purging} className="btn-danger">
                                {purging && <Loader2 size={12} className="animate-spin" />}
                                Yes, delete permanently
                            </button>
                            <button onClick={() => setConfirmPurge(false)} className="btn-secondary">
                                Cancel
                            </button>
                        </div>
                    </div>
                )}
            </div>
            )}

            {error && <div className="error-msg mb-4">{error}</div>}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <div className="lg:col-span-3">

            {/* Application credentials */}
            <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Application credentials
                </h2>
                {!appEditing ? (
                <button
                    onClick={openAppEdit}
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
                    onClick={() => setAppEditing(false)}
                    className="text-xs px-3 py-1.5 rounded-lg"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Cancel
                    </button>
                    <button
                    onClick={saveAppEdit}
                    disabled={appSaving}
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                    {appSaving && <Loader2 size={11} className="animate-spin" />}
                    Save
                    </button>
                </div>
                )}
            </div>

            <div className="space-y-3">
                <div>
                <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>
                    Client ID
                </p>
                <div
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                    style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                >
                    <code className="mono flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                    {client.publicClientId}
                    </code>
                    <button onClick={() => copy(client.publicClientId, "id")} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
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
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                        style={{
                            background: "var(--success-bg)",
                            border: "1px solid var(--success)",
                        }}
                        >
                        <code className="mono flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                            {showSecret ? newSecret : "•".repeat(32)}
                        </code>
                        <button
                            onClick={() => setShowSecret((s) => !s)}
                            className="shrink-0"
                            style={{ color: "var(--text-tertiary)" }}
                        >
                            {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        <button
                            onClick={() => copy(newSecret, "secret")}
                            className="shrink-0"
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

                {appEditing ? (
                <>
                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        Name
                        </label>
                        <input
                        type="text"
                        className="input-base"
                        value={appForm.name}
                        onChange={e => setAppForm(p => ({ ...p, name: e.target.value }))}
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        Description
                        </label>
                        <input
                        type="text"
                        className="input-base"
                        value={appForm.description}
                        onChange={e => setAppForm(p => ({ ...p, description: e.target.value }))}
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
                        value={appForm.websiteUri}
                        onChange={e => setAppForm(p => ({ ...p, websiteUri: e.target.value }))}
                        placeholder="https://yourapp.com"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
                        App logo
                        </label>
                        <div className="flex items-center gap-3">
                            <div
                                className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}
                            >
                                {appForm.logoUri.trim() ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={appForm.logoUri.trim()} alt="" className="w-full h-full object-cover" />
                                ) : (
                                    <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>—</span>
                                )}
                            </div>
                            <input
                            type="url"
                            className="input-base flex-1"
                            value={appForm.logoUri}
                            onChange={e => setAppForm(p => ({ ...p, logoUri: e.target.value }))}
                            placeholder="https://yourapp.com/logo.png"
                            />
                        </div>
                    </div>
                </>
                ) : (
                <>
                    <div className="flex items-center justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Name</span>
                        <span className="text-xs" style={{ color: "var(--text-primary)" }}>{client.name}</span>
                    </div>
                    <div className="flex items-start justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Description</span>
                        <span className="text-xs text-right max-w-xs" style={{ color: "var(--text-primary)" }}>
                            {client.description ?? "—"}
                        </span>
                    </div>
                    <div className="flex items-start justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Website URL</span>
                        <span className="text-xs text-right max-w-xs truncate" style={{ color: "var(--text-primary)" }}>
                            {client.websiteUri ?? "—"}
                        </span>
                    </div>
                    <div className="flex items-start justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>App logo</span>
                        {client.logoUri ? (
                            <div
                                className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={client.logoUri} alt="" className="w-full h-full object-cover" />
                            </div>
                        ) : (
                            <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>—</span>
                        )}
                    </div>
                </>
                )}
            </div>
            </div>

            {/* Configuration */}
            <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Configuration
                </h2>
                {!configEditing ? (
                <button
                    onClick={openConfigEdit}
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
                    onClick={() => setConfigEditing(false)}
                    className="text-xs px-3 py-1.5 rounded-lg"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Cancel
                    </button>
                    <button
                    onClick={saveConfigEdit}
                    disabled={configSaving}
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                    {configSaving && <Loader2 size={11} className="animate-spin" />}
                    Save
                    </button>
                </div>
                )}
            </div>

            <div className="space-y-3">

                {/* Client type — fixed at creation, never editable */}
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

                {configEditing ? (
                <>
                    {/* Scopes */}
                    <div>
                        <label className="block text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                        Allowed scopes
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                        {["openid","profile","email","offline_access","read","write"].map(scope => {
                            const selected = configForm.allowedScopes.includes(scope);
                            return (
                            <button
                                key={scope}
                                type="button"
                                onClick={() => setConfigForm(p => ({
                                ...p,
                                allowedScopes: selected
                                    ? p.allowedScopes.filter(s => s !== scope)
                                    : [...p.allowedScopes, scope],
                                }))}
                                className="flex items-center gap-2 p-2 rounded-lg text-left transition-all"
                                style={{
                                background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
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
                            onClick={() => setConfigForm(p => ({ ...p, redirectUris: [...p.redirectUris, ""] }))}
                            className="text-xs flex items-center gap-1"
                            style={{ color: "var(--accent)" }}
                        >
                            <Plus size={11} /> Add
                        </button>
                        </div>
                        <div className="space-y-2">
                        {configForm.redirectUris.map((uri, i) => (
                            <div key={i} className="flex gap-2">
                            <input
                                type="text"
                                className="input-base"
                                value={uri}
                                onChange={e => setConfigForm(p => ({
                                ...p,
                                redirectUris: p.redirectUris.map((u, idx) => idx === i ? e.target.value : u),
                                }))}
                                placeholder="https://yourapp.com/callback"
                            />
                            {configForm.redirectUris.length > 1 && (
                                <button
                                type="button"
                                onClick={() => setConfigForm(p => ({
                                    ...p,
                                    redirectUris: p.redirectUris.filter((_, idx) => idx !== i),
                                }))}
                                className="shrink-0 p-2 rounded-lg transition-colors"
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
                </>
                ) : (
                <>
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
                            style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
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
                </>
                )}
            </div>
            </div>

            </div>

            <div className="lg:col-span-2">

            {/* Sign-in methods */}
            <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Sign-in methods
                </h2>
                {!signInEditing ? (
                <button
                    onClick={openSignInEdit}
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
                    onClick={() => setSignInEditing(false)}
                    className="text-xs px-3 py-1.5 rounded-lg"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Cancel
                    </button>
                    <button
                    onClick={saveSignInEdit}
                    disabled={signInSaving}
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                    {signInSaving && <Loader2 size={11} className="animate-spin" />}
                    Save
                    </button>
                </div>
                )}
            </div>

            {signInEditing ? (
                <>
                <div className="grid grid-cols-2 gap-1.5">
                {SIGNIN_OPTIONS.filter(o => BASIC_METHOD_KEYS.includes(o.key)).map(({ key, label, desc, icon }) => {
                    const selected = signInForm.has(key);
                    return (
                    <button
                        key={key}
                        type="button"
                        onClick={() => setSignInForm(p => toggleSignInOption(p, key))}
                        className="flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all"
                        style={{
                        background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                        border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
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
                        <div style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>
                            <p className="text-xs font-medium flex items-center gap-1.5">{icon} {label}</p>
                            <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: "10px" }}>{desc}</p>
                        </div>
                    </button>
                    );
                })}
                </div>
                <p className="text-xs mt-2" style={{ color: "var(--text-tertiary)" }}>
                    Choose only one. OAuth Providers are enabled automatically below.
                </p>
                </>
            ) : (
                <div className="flex flex-wrap gap-1">
                {client.signInMethods.split(" ").map(m => {
                    const meta = SIGNIN_OPTIONS.find(o => o.key === m);
                    return <span key={m} className="badge badge-gray">{meta?.label ?? m}</span>;
                })}
                </div>
            )}
            </div>

            {/* Security */}
            <div className="card p-5 mb-4">
                <div className="flex items-center justify-between">
                    <div>
                        <h2 className="text-xs font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            Multi-factor authentication
                        </h2>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            Shows MFA status for this application&apos;s users on the Users page.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={toggleMfaEnabled}
                        disabled={mfaSaving}
                        role="switch"
                        aria-checked={client.mfaEnabled}
                        className="shrink-0 relative rounded-full transition-colors"
                        style={{
                            width: 36, height: 20,
                            background: client.mfaEnabled ? "var(--accent)" : "var(--border-strong)",
                            opacity: mfaSaving ? 0.6 : 1,
                        }}
                    >
                        <span
                            className="absolute rounded-full transition-transform"
                            style={{
                                width: 16, height: 16, top: 2, left: 2,
                                background: "white",
                                transform: client.mfaEnabled ? "translateX(16px)" : "translateX(0)",
                            }}
                        />
                    </button>
                </div>
            </div>

            {/* OAuth provider credentials */}
            <div className="card p-5 mb-4">
                <h2 className="text-xs font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                    OAuth provider credentials
                </h2>
                <p className="text-xs mb-4" style={{ color: "var(--text-tertiary)" }}>
                    Bring your own Google/GitHub app so your users sign in through it.
                    Adding credentials here creates a sign-in method automatically.
                </p>

                {(() => {
                    const configuredKeys = oauthProviders.map(p => p.provider);
                    const visibleProviders = IMPLEMENTED_OAUTH_PROVIDERS.filter(p => configuredKeys.includes(p) || providerEditing === p);
                    const remainingProviders = IMPLEMENTED_OAUTH_PROVIDERS.filter(p => !configuredKeys.includes(p) && providerEditing !== p);

                    return (
                <>
                {visibleProviders.length === 0 && (
                    <p className="text-xs mb-3" style={{ color: "var(--text-tertiary)" }}>
                        No OAuth providers configured yet.
                    </p>
                )}

                <div className="space-y-4">
                    {visibleProviders.map((provider, i, arr) => {

                        const meta = OAUTH_PROVIDER_META[provider];
                        const configured = oauthProviders.find(p => p.provider === provider);
                        const isEditing = providerEditing === provider;
                        const isLast = i === arr.length - 1;

                        return (
                            <div key={provider} style={isLast ? undefined : { borderBottom: "1px solid var(--border)", paddingBottom: 16 }}>
                                <div className="flex items-center justify-between mb-2">
                                    <p className="text-xs font-medium flex items-center gap-1.5" style={{ color: "var(--text-primary)" }}>
                                        {meta?.icon} {meta?.label ?? provider}
                                    </p>
                                    {!configured && !isEditing && (
                                        <span className="badge badge-amber">Not configured</span>
                                    )}
                                </div>

                                {isEditing ? (
                                    <div className="space-y-2">
                                        {providerError && <div className="error-msg mb-1">{providerError}</div>}
                                        <div>
                                            <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-secondary)" }}>Client ID</label>
                                            <input
                                                type="text"
                                                className="input-base"
                                                value={providerForm.clientId}
                                                onChange={e => setProviderForm(p => ({ ...p, clientId: e.target.value }))}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-medium mb-1" style={{ color: "var(--text-secondary)" }}>Client Secret</label>
                                            <div className="relative">
                                                <input
                                                    type={providerShowSecret ? "text" : "password"}
                                                    className="input-base pr-9"
                                                    placeholder={configured ? "Enter a new secret to replace the stored one" : ""}
                                                    value={providerForm.clientSecret}
                                                    onChange={e => setProviderForm(p => ({ ...p, clientSecret: e.target.value }))}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setProviderShowSecret(s => !s)}
                                                    className="absolute right-3 top-1/2 -translate-y-1/2"
                                                    style={{ color: "var(--text-tertiary)" }}
                                                >
                                                    {providerShowSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                                                </button>
                                            </div>
                                        </div>
                                        <div className="flex gap-2 pt-1">
                                            <button
                                                onClick={() => saveProviderCred(provider)}
                                                disabled={providerSaving}
                                                className="btn-primary"
                                                style={{ padding: "6px 14px", fontSize: "12px" }}
                                            >
                                                {providerSaving && <Loader2 size={12} className="animate-spin" />}
                                                Save
                                            </button>
                                            <button onClick={() => setProviderEditing(null)} className="btn-secondary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                                                Cancel
                                            </button>
                                        </div>
                                    </div>
                                ) : configured ? (
                                    <div>
                                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>Client ID</p>
                                        <div
                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                            style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                                        >
                                            <code className="mono text-xs flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                                                {configured.providerClientId}
                                            </code>
                                        </div>

                                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                                            This is your Redirect URI. Paste this into {meta?.consoleName ?? "the provider's console"}
                                        </p>
                                        <div
                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                            style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                                        >
                                            <code className="mono text-xs flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                                                {configured.callbackUrl}
                                            </code>
                                            <button onClick={() => copy(configured.callbackUrl, `cb-${provider}`)} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                                {copied === `cb-${provider}` ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                            </button>
                                        </div>

                                        <div className="flex gap-2">
                                            <button onClick={() => openProviderEdit(provider)} className="btn-secondary" style={{ padding: "5px 10px", fontSize: "11px" }}>
                                                Update
                                            </button>
                                            <button
                                                onClick={() => removeProviderCred(provider)}
                                                disabled={providerSaving}
                                                className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg"
                                                style={{ color: "var(--danger)" }}
                                            >
                                                <X size={11} /> Remove
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div>
                                        <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
                                            This is your Redirect URI. Paste this into {meta?.consoleName ?? "the provider's console"} when you set up the app
                                        </p>
                                        <div
                                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                            style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                                        >
                                            <code className="mono text-xs flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>
                                                {`${process.env.NEXT_PUBLIC_API_URL}/oauth/providers/${provider}/callback`}
                                            </code>
                                            <button
                                                onClick={() => copy(`${process.env.NEXT_PUBLIC_API_URL}/oauth/providers/${provider}/callback`, `cb-${provider}`)}
                                                className="shrink-0"
                                                style={{ color: "var(--text-tertiary)" }}
                                            >
                                                {copied === `cb-${provider}` ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                            </button>
                                        </div>
                                        <button onClick={() => openProviderEdit(provider)} className="btn-secondary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                                            Add credentials
                                        </button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>

                {remainingProviders.length > 0 && (
                    <div className="mt-4 pt-4" style={{ borderTop: visibleProviders.length > 0 ? "1px solid var(--border)" : undefined }}>
                        {showAddProviderMenu ? (
                            <div className="flex flex-wrap gap-2">
                                {remainingProviders.map((provider) => {
                                    const meta = OAUTH_PROVIDER_META[provider];
                                    return (
                                        <button
                                            key={provider}
                                            onClick={() => { openProviderEdit(provider); setShowAddProviderMenu(false); }}
                                            className="btn-secondary flex items-center gap-1.5"
                                            style={{ padding: "6px 12px", fontSize: "12px" }}
                                        >
                                            {meta?.icon} {meta?.label ?? provider}
                                        </button>
                                    );
                                })}
                                <button
                                    onClick={() => setShowAddProviderMenu(false)}
                                    className="text-xs px-2"
                                    style={{ color: "var(--text-tertiary)" }}
                                >
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={() => setShowAddProviderMenu(true)}
                                className="btn-secondary flex items-center gap-1.5"
                                style={{ padding: "6px 14px", fontSize: "12px" }}
                            >
                                <Plus size={12} /> Add OAuth Provider
                            </button>
                        )}
                    </div>
                )}
                </>
                    );
                })()}
            </div>

            {/* Appearance */}
            <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Appearance
                </h2>
                {!appearanceEditing ? (
                <button
                    onClick={openAppearanceEdit}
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
                    onClick={() => setAppearanceEditing(false)}
                    className="text-xs px-3 py-1.5 rounded-lg"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Cancel
                    </button>
                    <button
                    onClick={saveAppearanceEdit}
                    disabled={appearanceSaving}
                    className="btn-primary"
                    style={{ padding: "6px 14px", fontSize: "12px" }}
                    >
                    {appearanceSaving && <Loader2 size={11} className="animate-spin" />}
                    Save
                    </button>
                </div>
                )}
            </div>

            {appearanceEditing ? (
                <>
                <div className="grid grid-cols-5 gap-1.5">
                {APPEARANCE_OPTIONS.map(({ value, label, swatch, textSwatch }) => {
                    const selected = appearanceForm === value;
                    return (
                    <button
                        key={value}
                        type="button"
                        onClick={() => setAppearanceForm(value)}
                        className="flex flex-col items-center gap-1.5 p-2 rounded-lg transition-all"
                        style={{
                        background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                        border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                        }}
                    >
                        <div
                            className="w-6 h-6 rounded-full flex items-center justify-center"
                            style={{ background: swatch, border: "1px solid var(--border)" }}
                        >
                            {selected && <Check size={11} color={textSwatch} strokeWidth={3} />}
                        </div>
                        <span className="text-xs" style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}>{label}</span>
                    </button>
                    );
                })}
                </div>
                <p className="text-xs mt-2" style={{ color: "var(--text-tertiary)" }}>
                    Theme for the hosted sign-in, consent, and account-picker pages.
                </p>
                </>
            ) : (
                <span className="flex items-center gap-1.5">
                    <span
                        className="w-3.5 h-3.5 rounded-full"
                        style={{
                            background: APPEARANCE_OPTIONS.find(o => o.value === client.appearance)?.swatch ?? "#ffffff",
                            border: "1px solid var(--border)",
                        }}
                    />
                    <span className="text-xs" style={{ color: "var(--text-primary)" }}>
                        {APPEARANCE_OPTIONS.find(o => o.value === client.appearance)?.label ?? client.appearance}
                    </span>
                </span>
            )}
            </div>

            </div>
            </div>

            {/* Danger zone — full-width, bottom of page */}
            {client.isActive && (
            <div
                className="card p-5 mt-5"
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

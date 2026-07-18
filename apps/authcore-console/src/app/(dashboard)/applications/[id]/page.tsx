"use client"

import { useState, useEffect } from "react"
import { useParams, useRouter } from "next/navigation"
import { Trash2, Loader2, ExternalLink, RotateCcw, Eye, EyeOff, X, Plus, AlertTriangle } from "lucide-react"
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
import { API_BASE_URL } from "@/lib/api-url";
import axios from "axios"

interface Application {
    id: string;
    name: string;
    description: string | null;
    signInMethods: string;
    appearance: string;
    mfaEnabled: boolean;
    passkeysEnabled: boolean;
    isActive: boolean;
    deactivatedAt: string | null;
    websiteUri: string | null;
    logoUri: string | null;
    createdAt: string;
    updatedAt: string;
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

export default function ApplicationDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string

    const [application, setApplication] = useState<Application | null>(null);
    const [loading, setloading] = useState(true);
    const [error, setError] = useState("");

    // Deactivate / reactivate / permanently delete
    const [deactivating, setDeactivating] = useState(false);
    const [confirmDeactivate, setConfirmDeactivate] = useState(false);
    const [activating, setActivating] = useState(false);
    const [purging, setPurging] = useState(false);
    const [confirmPurge, setConfirmPurge] = useState(false);

    // General: name / description / website / logo
    const [appEditing, setAppEditing] = useState(false);
    const [appForm, setAppForm] = useState({ name: "", description: "", websiteUri: "", logoUri: "" });
    const [appSaving, setAppSaving] = useState(false);

    // Sign-in methods: email/phone/username only — Google/GitHub are enabled by configuring
    // their credentials below, not toggled here.
    const [signInEditing, setSignInEditing] = useState(false);
    const [signInForm, setSignInForm] = useState<Set<SignInOptionKey>>(new Set());
    const [signInSaving, setSignInSaving] = useState(false);
    const [disablingProvider, setDisablingProvider] = useState<string | null>(null);

    // Appearance
    const [appearanceEditing, setAppearanceEditing] = useState(false);
    const [appearanceForm, setAppearanceForm] = useState<AppearanceKey>("light");
    const [appearanceSaving, setAppearanceSaving] = useState(false);

    // OAuth provider (bring-your-own Google/GitHub app) credentials
    const [oauthProviders, setOauthProviders] = useState<OAuthProviderInfo[]>([]);
    const [providerEditing, setProviderEditing] = useState<string | null>(null);
    const [providerForm, setProviderForm] = useState({ clientId: "", clientSecret: "" });
    const [providerShowSecret, setProviderShowSecret] = useState(false);
    const [providerSaving, setProviderSaving] = useState(false);
    const [providerError, setProviderError] = useState("");

    useEffect(() => {

        if (!user) return;

        api.get<Application>(`/applications/${applicationId}`)
            .then((res) => setApplication(res.data))
            .catch(() => setError("Application not found"))
            .finally(() => setloading(false));

        api.get<OAuthProviderInfo[]>(`/applications/${applicationId}/oauth-providers`)
            .then((res) => setOauthProviders(res.data))
            .catch(() => {});
    }, [applicationId, user]);

    const deactivate = async () => {

        setDeactivating(true);

        try {

            await api.delete(`/applications/${applicationId}`);
            router.push("/applications");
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

            await api.post(`/applications/${applicationId}/activate`);
            const res = await api.get<Application>(`/applications/${applicationId}`);
            setApplication(res.data);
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

            await api.delete(`/applications/${applicationId}/purge`);
            router.push("/applications");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to delete application.");
            }
        } finally {
            setPurging(false);
            setConfirmPurge(false);
        }
    };

    // ── General edit (name / description / website / logo) ──
    const openAppEdit = () => {
        setAppForm({
            name: application?.name ?? "",
            description: application?.description ?? "",
            websiteUri: application?.websiteUri ?? "",
            logoUri: application?.logoUri ?? "",
        });
        setAppEditing(true);
    };

    const saveAppEdit = async () => {
        setAppSaving(true);
        setError("");

        try {
            const res = await api.put<Application>(`/applications/${applicationId}`, {
                name: appForm.name,
                description: appForm.description || undefined,
                websiteUri: appForm.websiteUri || undefined,
                logoUri: appForm.logoUri.trim() || undefined,
            });

            setApplication(res.data);
            setAppEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setAppSaving(false);
        }
    };

    // ── Sign-in methods edit (email / phone / username only) ──
    const openSignInEdit = () => {
        const basics = (application?.signInMethods.split(" ") ?? [])
            .filter((m): m is SignInOptionKey => BASIC_METHOD_KEYS.includes(m as SignInOptionKey));
        setSignInForm(new Set(basics));
        setSignInEditing(true);
    };

    const saveSignInEdit = async () => {
        setSignInSaving(true);
        setError("");

        try {
            const oauthMethods = (application?.signInMethods.split(" ") ?? [])
                .filter(m => IMPLEMENTED_OAUTH_PROVIDERS.includes(m as SignInOptionKey));
            const combined = [...Array.from(signInForm), ...oauthMethods].join(" ");

            const res = await api.put<Application>(`/applications/${applicationId}`, { signInMethods: combined });

            setApplication(res.data);
            setSignInEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to save changes.");
            }
        } finally {
            setSignInSaving(false);
        }
    };

    // Quick fix from the "incomplete" warning banner — turns off a social sign-in method that
    // has no provider credentials yet, instead of making the dev go set credentials up.
    const disableSignInMethod = async (provider: string) => {
        setDisablingProvider(provider);
        setError("");

        try {
            const remaining = (application?.signInMethods.split(" ") ?? []).filter((m) => m !== provider);
            const res = await api.put<Application>(`/applications/${applicationId}`, { signInMethods: remaining.join(" ") });
            setApplication(res.data);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to update sign-in methods.");
            }
        } finally {
            setDisablingProvider(null);
        }
    };

    // ── Appearance edit ──
    const openAppearanceEdit = () => {
        setAppearanceForm((application?.appearance ?? "light") as AppearanceKey);
        setAppearanceEditing(true);
    };

    const saveAppearanceEdit = async () => {
        setAppearanceSaving(true);
        setError("");

        try {
            const res = await api.put<Application>(`/applications/${applicationId}`, { appearance: appearanceForm });

            setApplication(res.data);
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

            const res = await api.put<OAuthProviderInfo[]>(`/applications/${applicationId}/oauth-providers/${provider}`, {
                providerClientId: providerForm.clientId,
                providerClientSecret: providerForm.clientSecret,
            });

            setOauthProviders(res.data);
            setProviderEditing(null);

            // Saving credentials auto-enables the provider as a sign-in method server-side —
            // refetch so the sign-in methods card reflects it.
            const refreshed = await api.get<Application>(`/applications/${applicationId}`);
            setApplication(refreshed.data);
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

            await api.delete(`/applications/${applicationId}/oauth-providers/${provider}`);
            setOauthProviders((prev) => prev.filter((p) => p.provider !== provider));

            // Removing credentials auto-disables the provider as a sign-in method server-side.
            const refreshed = await api.get<Application>(`/applications/${applicationId}`);
            setApplication(refreshed.data);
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
                <div className="flex-1 p-4 md:p-7 fade-up">
                    {/* Header */}
                    <div className="flex items-center gap-3 mb-7">
                        <Skeleton className="h-8 w-8 rounded-lg" />
                        <Skeleton className="w-10 h-10 rounded-xl" />
                        <div>
                            <Skeleton className="h-4 w-32 mb-2" />
                            <Skeleton className="h-3 w-44" />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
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

    if (error || !application) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7">
                <div className="error-msg">{error || "Application not found."}</div>
                </div>
            </AuthGuard>
        );
    }

    // Enabled as a sign-in method but no provider credentials configured yet — end users would
    // see e.g. "Continue with Google" but it wouldn't actually work.
    const configuredProviderKeys = oauthProviders.map((p) => p.provider);
    const missingOAuthProviders = application.signInMethods
        .split(" ")
        .filter((m): m is SignInOptionKey => IMPLEMENTED_OAUTH_PROVIDERS.includes(m as SignInOptionKey))
        .filter((m) => !configuredProviderKeys.includes(m));

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="flex items-start justify-between mb-7">
            <div className="flex items-center gap-3">
                <div className="flex items-center gap-3">
                <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-base font-semibold overflow-hidden shrink-0"
                    style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                >
                    {application.logoUri ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={application.logoUri} alt="" className="w-full h-full object-cover" />
                    ) : (
                        application.name[0]?.toUpperCase()
                    )}
                </div>
                <div>
                    <h1
                        className="text-base font-semibold"
                        style={{ color: "var(--text-primary)" }}
                    >
                        {application.name}
                    </h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    {application.description ?? "No description"}
                    </p>
                </div>
                </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
            <span className={`badge ${application.isActive ? "badge-green" : "badge-amber"}`}>
                {application.isActive ? "Active" : "Deactivated"}
            </span>
            {application.websiteUri && (
                <a
                href={application.websiteUri}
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

            {application.isActive && missingOAuthProviders.length > 0 && (
            <div
                className="card p-4 mb-4 flex items-center justify-between gap-3"
                style={{ background: "var(--warning-bg)", borderColor: "var(--warning)" }}
            >
                <div className="flex items-start gap-2.5">
                    <AlertTriangle size={15} style={{ color: "var(--warning)" }} className="shrink-0 mt-0.5" />
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        <strong style={{ color: "var(--text-primary)" }}>Incomplete: </strong>
                        {missingOAuthProviders.map((p) => OAUTH_PROVIDER_META[p]?.label ?? p).join(" and ")}{" "}
                        {missingOAuthProviders.length > 1 ? "are" : "is"} enabled as a sign-in method, but{" "}
                        {missingOAuthProviders.length > 1 ? "have" : "has"} no provider credentials configured yet —
                        the button stays hidden from end users until you add them.
                    </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    {missingOAuthProviders.map((provider) => (
                        <button
                            key={provider}
                            type="button"
                            onClick={() => disableSignInMethod(provider)}
                            disabled={disablingProvider === provider}
                            className="btn-secondary flex items-center gap-1.5"
                            style={{ padding: "6px 14px", fontSize: "12px" }}
                        >
                            {disablingProvider === provider && <Loader2 size={11} className="animate-spin" />}
                            Disable {OAUTH_PROVIDER_META[provider]?.label ?? provider}
                        </button>
                    ))}
                    <a href="#oauth-provider-credentials" className="btn-primary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                        Add credentials
                    </a>
                </div>
            </div>
            )}

            {!application.isActive && application.deactivatedAt && (
            <div
                className="card p-4 mb-4"
                style={{ background: "var(--warning-bg)", borderColor: "var(--warning)" }}
            >
                <div className="flex items-center justify-between gap-3">
                <div>
                <p className="text-xs font-medium mb-0.5" style={{ color: "var(--warning)" }}>
                    Deactivated — {daysLeft(application.deactivatedAt)} day{daysLeft(application.deactivatedAt) !== 1 ? "s" : ""} left to reactivate
                </p>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    After that, this application, its OAuth clients, and their credentials are permanently deleted.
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
                            This permanently deletes the application, every OAuth client under it, and all their
                            credentials right now, skipping the rest of the countdown above. This can&apos;t be undone.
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

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3">

            {/* General */}
            <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                General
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
                    <div className="flex items-center justify-between py-2">
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Name</span>
                        <span className="text-xs" style={{ color: "var(--text-primary)" }}>{application.name}</span>
                    </div>
                    <div className="flex items-start justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Description</span>
                        <span className="text-xs text-right max-w-xs" style={{ color: "var(--text-primary)" }}>
                            {application.description ?? "—"}
                        </span>
                    </div>
                    <div className="flex items-start justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Website URL</span>
                        <span className="text-xs text-right max-w-xs truncate" style={{ color: "var(--text-primary)" }}>
                            {application.websiteUri ?? "—"}
                        </span>
                    </div>
                    <div className="flex items-start justify-between py-2" style={{ borderTop: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>App logo</span>
                        {application.logoUri ? (
                            <div
                                className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)" }}
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={application.logoUri} alt="" className="w-full h-full object-cover" />
                            </div>
                        ) : (
                            <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>—</span>
                        )}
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
                {application.signInMethods.split(" ").map(m => {
                    const meta = SIGNIN_OPTIONS.find(o => o.key === m);
                    return <span key={m} className="badge badge-gray">{meta?.label ?? m}</span>;
                })}
                </div>
            )}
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
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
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
                            background: APPEARANCE_OPTIONS.find(o => o.value === application.appearance)?.swatch ?? "#ffffff",
                            border: "1px solid var(--border)",
                        }}
                    />
                    <span className="text-xs" style={{ color: "var(--text-primary)" }}>
                        {APPEARANCE_OPTIONS.find(o => o.value === application.appearance)?.label ?? application.appearance}
                    </span>
                </span>
            )}
            </div>

            </div>
            </div>

            {/* OAuth provider credentials — one box per implemented provider, side by side. An
                unconfigured provider's box collapses into a "+ Add OAuth Provider" tile instead
                of taking up a full-width row, so a single configured provider doesn't stretch
                into an awkward wide rectangle. */}
            <div className="mb-4 mt-5" id="oauth-provider-credentials">
                <h2 className="text-xs font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                    OAuth provider credentials
                </h2>
                <p className="text-xs mb-2" style={{ color: "var(--text-tertiary)" }}>
                    Bring your own Google/GitHub app so your users sign in through it.
                    Adding credentials here creates a sign-in method automatically.
                </p>
                <div className="flex items-center gap-3 mb-4">
                    <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>Supported providers:</span>
                    {IMPLEMENTED_OAUTH_PROVIDERS.map((provider) => (
                        <span key={provider} className="flex items-center gap-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                            {OAUTH_PROVIDER_META[provider]?.icon} {OAUTH_PROVIDER_META[provider]?.label ?? provider}
                        </span>
                    ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {IMPLEMENTED_OAUTH_PROVIDERS.map((provider) => {

                        const meta = OAUTH_PROVIDER_META[provider];
                        const configured = oauthProviders.find(p => p.provider === provider);
                        const isEditing = providerEditing === provider;

                        if (!configured && !isEditing) {
                            return (
                                <button
                                    key={provider}
                                    onClick={() => openProviderEdit(provider)}
                                    className="card flex flex-col items-center justify-center gap-2 p-5 transition-colors"
                                    style={{ minHeight: 168, borderStyle: "dashed", color: "var(--text-tertiary)" }}
                                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--text-tertiary)"; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = ""; }}
                                >
                                    <Plus size={22} />
                                    <span className="text-xs font-medium">Add OAuth Provider</span>
                                </button>
                            );
                        }

                        return (
                            <div key={provider} className="card p-5">
                                <div className="flex items-center justify-between mb-3">
                                    <p className="text-xs font-medium flex items-center gap-1.5" style={{ color: "var(--text-primary)" }}>
                                        {meta?.icon} {meta?.label ?? provider}
                                    </p>
                                    {!configured && (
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
                                                {`${API_BASE_URL}/oauth/providers/${provider}/callback`}
                                            </code>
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
            </div>

            {/* Danger zone — full-width, bottom of page */}
            {application.isActive && (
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
                    This will deactivate the application, block every one of its OAuth clients, and revoke all
                    issued tokens. Are you sure?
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
                        Deactivate application
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Blocks every OAuth client under this application and revokes all tokens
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

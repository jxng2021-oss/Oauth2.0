"use client";

import { useState, useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { Trash2, Loader2, ExternalLink, RotateCcw, Eye, EyeOff, X, Plus, AlertTriangle } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, SkeletonList, Status } from "@/components/ui/page";
import { AppIcon } from "@/components/ui/app-icon";
import { DangerRow } from "@/components/ui/picker";
import { invalidateAppSummary } from "@/lib/app-summary";
import Link from "next/link";
import {
    type SignInOptionKey,
    type AppearanceKey,
    BASIC_METHOD_KEYS,
    IMPLEMENTED_OAUTH_PROVIDERS,
    OAUTH_PROVIDER_META,
    SIGNIN_OPTIONS,
    APPEARANCE_OPTIONS,
    toggleSignInOption,
} from "@/lib/signin-options";
import { API_BASE_URL } from "@/lib/api-url";
import axios from "axios";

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

    const applicationId = params.id as string;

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
            invalidateAppSummary(applicationId);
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
            invalidateAppSummary(applicationId);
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
            invalidateAppSummary(applicationId);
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
            invalidateAppSummary(applicationId);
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
        const basics = (application?.signInMethods.split(" ") ?? []).filter((m): m is SignInOptionKey =>
            BASIC_METHOD_KEYS.includes(m as SignInOptionKey)
        );
        setSignInForm(new Set(basics));
        setSignInEditing(true);
    };

    const saveSignInEdit = async () => {
        setSignInSaving(true);
        setError("");

        try {
            const oauthMethods = (application?.signInMethods.split(" ") ?? []).filter((m) =>
                IMPLEMENTED_OAUTH_PROVIDERS.includes(m as SignInOptionKey)
            );
            const combined = [...Array.from(signInForm), ...oauthMethods].join(" ");

            const res = await api.put<Application>(`/applications/${applicationId}`, { signInMethods: combined });

            setApplication(res.data);
            invalidateAppSummary(applicationId);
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
            const res = await api.put<Application>(`/applications/${applicationId}`, {
                signInMethods: remaining.join(" "),
            });
            setApplication(res.data);
            invalidateAppSummary(applicationId);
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
            invalidateAppSummary(applicationId);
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
            const res = await api.put<OAuthProviderInfo[]>(
                `/applications/${applicationId}/oauth-providers/${provider}`,
                {
                    providerClientId: providerForm.clientId,
                    providerClientSecret: providerForm.clientSecret,
                }
            );

            setOauthProviders(res.data);
            setProviderEditing(null);

            // Saving credentials auto-enables the provider as a sign-in method server-side —
            // refetch so the sign-in methods card reflects it.
            const refreshed = await api.get<Application>(`/applications/${applicationId}`);
            setApplication(refreshed.data);
            invalidateAppSummary(applicationId);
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
            invalidateAppSummary(applicationId);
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
                <Page>
                    <SkeletonList rows={4} height={110} />
                </Page>
            </AuthGuard>
        );
    }

    if (error || !application) {
        return (
            <AuthGuard>
                <Page>
                    <PageHeader back={{ href: "/applications", label: "Applications" }} title="Application not found" />
                    <div className="error-msg">{error || "Application not found."}</div>
                </Page>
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

    const base = `/applications/${applicationId}`;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title={
                        <span className="flex items-center gap-3.5 min-w-0">
                            <AppIcon name={application.name} logoUri={application.logoUri} size={44} />
                            <span className="min-w-0 truncate">{application.name}</span>
                        </span>
                    }
                    description={application.description ?? "No description"}
                    actions={
                        <>
                            <Status tone={application.isActive ? "lime" : "amber"}>
                                {application.isActive ? "Active" : "Deactivated"}
                            </Status>
                            {application.websiteUri && (
                                <a
                                    href={application.websiteUri}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-ghost btn-sm"
                                >
                                    <ExternalLink size={13} /> Website
                                </a>
                            )}
                            <Link href={`${base}/oauth-clients`} className="btn-secondary btn-sm">
                                OAuth clients
                            </Link>
                        </>
                    }
                />

                {application.isActive && missingOAuthProviders.length > 0 && (
                    <div
                        className="card p-4 mb-4 flex items-center justify-between gap-3"
                        style={{ background: "var(--color-warning-bg)", borderColor: "var(--color-warning-border)" }}
                    >
                        <div className="flex items-start gap-2.5">
                            <AlertTriangle
                                size={15}
                                style={{ color: "var(--color-warning-text)" }}
                                className="shrink-0 mt-0.5"
                            />
                            <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                <strong style={{ color: "var(--color-ink)" }}>Incomplete: </strong>
                                {missingOAuthProviders
                                    .map((p) => OAUTH_PROVIDER_META[p]?.label ?? p)
                                    .join(" and ")}{" "}
                                {missingOAuthProviders.length > 1 ? "are" : "is"} enabled as a sign-in method, but{" "}
                                {missingOAuthProviders.length > 1 ? "have" : "has"} no provider credentials configured
                                yet — the button stays hidden from end users until you add them.
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {missingOAuthProviders.map((provider) => (
                                <button
                                    key={provider}
                                    type="button"
                                    onClick={() => disableSignInMethod(provider)}
                                    disabled={disablingProvider === provider}
                                    className="btn-secondary btn-sm"
                                >
                                    {disablingProvider === provider && <Loader2 size={11} className="animate-spin" />}
                                    Disable {OAUTH_PROVIDER_META[provider]?.label ?? provider}
                                </button>
                            ))}
                            <a href="#oauth-provider-credentials" className="btn-primary btn-sm">
                                Add credentials
                            </a>
                        </div>
                    </div>
                )}

                {!application.isActive && application.deactivatedAt && (
                    <div
                        className="card p-4 mb-4"
                        style={{ background: "var(--color-warning-bg)", borderColor: "var(--color-warning-border)" }}
                    >
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <p
                                    className="text-[13px] mb-0.5"
                                    style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                >
                                    Deactivated — {daysLeft(application.deactivatedAt)} day
                                    {daysLeft(application.deactivatedAt) !== 1 ? "s" : ""} left to reactivate
                                </p>
                                <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                    After that, this application, its OAuth clients, and their credentials are
                                    permanently deleted.
                                </p>
                            </div>
                            <div className="flex gap-2 shrink-0">
                                <button onClick={activate} disabled={activating} className="btn-primary btn-sm">
                                    {activating ? (
                                        <Loader2 size={12} className="animate-spin" />
                                    ) : (
                                        <RotateCcw size={12} />
                                    )}
                                    Reactivate
                                </button>
                                {!confirmPurge && (
                                    <button onClick={() => setConfirmPurge(true)} className="btn-danger btn-sm">
                                        <Trash2 size={12} />
                                        Delete now
                                    </button>
                                )}
                            </div>
                        </div>

                        {confirmPurge && (
                            <div className="mt-3 pt-3" style={{ borderTop: "1px solid var(--color-warning-border)" }}>
                                <p className="text-xs mb-2" style={{ color: "var(--color-body)" }}>
                                    This permanently deletes the application, every OAuth client under it, and all their
                                    credentials right now, skipping the rest of the countdown above. This can&apos;t be
                                    undone.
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
                                <h2 className="text-sm" style={{ fontWeight: 500, color: "var(--color-ink)" }}>
                                    General
                                </h2>
                                {!appEditing ? (
                                    <button onClick={openAppEdit} type="button" className="btn-secondary btn-sm">
                                        Edit
                                    </button>
                                ) : (
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => setAppEditing(false)}
                                            type="button"
                                            className="btn-ghost btn-sm"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            onClick={saveAppEdit}
                                            disabled={appSaving}
                                            className="btn-primary btn-sm"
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
                                            <label
                                                className="block text-xs font-medium mb-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                Name
                                            </label>
                                            <input
                                                type="text"
                                                className="input-base"
                                                value={appForm.name}
                                                onChange={(e) => setAppForm((p) => ({ ...p, name: e.target.value }))}
                                            />
                                        </div>

                                        <div>
                                            <label
                                                className="block text-xs font-medium mb-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                Description
                                            </label>
                                            <input
                                                type="text"
                                                className="input-base"
                                                value={appForm.description}
                                                onChange={(e) =>
                                                    setAppForm((p) => ({ ...p, description: e.target.value }))
                                                }
                                                placeholder="What does your app do?"
                                            />
                                        </div>

                                        <div>
                                            <label
                                                className="block text-xs font-medium mb-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                Website URL
                                            </label>
                                            <input
                                                type="text"
                                                className="input-base"
                                                value={appForm.websiteUri}
                                                onChange={(e) =>
                                                    setAppForm((p) => ({ ...p, websiteUri: e.target.value }))
                                                }
                                                placeholder="https://yourapp.com"
                                            />
                                        </div>

                                        <div>
                                            <label
                                                className="block text-xs font-medium mb-1.5"
                                                style={{ color: "var(--color-body)" }}
                                            >
                                                App logo
                                            </label>
                                            <div className="flex items-center gap-3">
                                                <div
                                                    className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                                    style={{
                                                        background: "var(--color-surface-card)",
                                                        border: "1px solid var(--color-hairline)",
                                                    }}
                                                >
                                                    {appForm.logoUri.trim() ? (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img
                                                            src={appForm.logoUri.trim()}
                                                            alt=""
                                                            className="w-full h-full object-cover"
                                                        />
                                                    ) : (
                                                        <span
                                                            className="text-xs"
                                                            style={{ color: "var(--color-muted)" }}
                                                        >
                                                            —
                                                        </span>
                                                    )}
                                                </div>
                                                <input
                                                    type="url"
                                                    className="input-base flex-1"
                                                    value={appForm.logoUri}
                                                    onChange={(e) =>
                                                        setAppForm((p) => ({ ...p, logoUri: e.target.value }))
                                                    }
                                                    placeholder="https://yourapp.com/logo.png"
                                                />
                                            </div>
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="flex items-center justify-between py-2">
                                            <span className="text-xs" style={{ color: "var(--color-body)" }}>
                                                Name
                                            </span>
                                            <span className="text-xs" style={{ color: "var(--color-ink)" }}>
                                                {application.name}
                                            </span>
                                        </div>
                                        <div
                                            className="flex items-start justify-between py-2"
                                            style={{ borderTop: "1px solid var(--color-hairline)" }}
                                        >
                                            <span className="text-xs" style={{ color: "var(--color-body)" }}>
                                                Description
                                            </span>
                                            <span
                                                className="text-xs text-right max-w-xs"
                                                style={{ color: "var(--color-ink)" }}
                                            >
                                                {application.description ?? "—"}
                                            </span>
                                        </div>
                                        <div
                                            className="flex items-start justify-between py-2"
                                            style={{ borderTop: "1px solid var(--color-hairline)" }}
                                        >
                                            <span className="text-xs" style={{ color: "var(--color-body)" }}>
                                                Website URL
                                            </span>
                                            <span
                                                className="text-xs text-right max-w-xs truncate"
                                                style={{ color: "var(--color-ink)" }}
                                            >
                                                {application.websiteUri ?? "—"}
                                            </span>
                                        </div>
                                        <div
                                            className="flex items-start justify-between py-2"
                                            style={{ borderTop: "1px solid var(--color-hairline)" }}
                                        >
                                            <span className="text-xs" style={{ color: "var(--color-body)" }}>
                                                App logo
                                            </span>
                                            {application.logoUri ? (
                                                <div
                                                    className="w-8 h-8 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                                    style={{
                                                        background: "var(--color-surface-card)",
                                                        border: "1px solid var(--color-hairline)",
                                                    }}
                                                >
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={application.logoUri}
                                                        alt=""
                                                        className="w-full h-full object-cover"
                                                    />
                                                </div>
                                            ) : (
                                                <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                                                    —
                                                </span>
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
                                <h2 className="text-sm" style={{ fontWeight: 500, color: "var(--color-ink)" }}>
                                    Sign-in methods
                                </h2>
                                {!signInEditing ? (
                                    <button onClick={openSignInEdit} type="button" className="btn-secondary btn-sm">
                                        Edit
                                    </button>
                                ) : (
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => setSignInEditing(false)}
                                            type="button"
                                            className="btn-ghost btn-sm"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            onClick={saveSignInEdit}
                                            disabled={signInSaving}
                                            className="btn-primary btn-sm"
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
                                        {SIGNIN_OPTIONS.filter((o) => BASIC_METHOD_KEYS.includes(o.key)).map(
                                            ({ key, label, desc, icon }) => {
                                                const selected = signInForm.has(key);
                                                return (
                                                    <button
                                                        key={key}
                                                        type="button"
                                                        onClick={() => setSignInForm((p) => toggleSignInOption(p, key))}
                                                        className="flex items-center gap-2.5 p-2.5 rounded-lg text-left transition-all"
                                                        style={{
                                                            background: selected
                                                                ? "var(--brand-soft)"
                                                                : "var(--color-panel)",
                                                            border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                                        }}
                                                    >
                                                        <div
                                                            style={{
                                                                width: 13,
                                                                height: 13,
                                                                borderRadius: 3,
                                                                flexShrink: 0,
                                                                display: "flex",
                                                                alignItems: "center",
                                                                justifyContent: "center",
                                                                background: selected ? "var(--accent)" : "transparent",
                                                                border: `1.5px solid ${selected ? "var(--accent)" : "var(--color-surface-strong)"}`,
                                                            }}
                                                        ></div>
                                                        <div
                                                            style={{
                                                                color: selected
                                                                    ? "var(--color-ink)"
                                                                    : "var(--color-body)",
                                                            }}
                                                        >
                                                            <p className="text-xs font-medium flex items-center gap-1.5">
                                                                {icon} {label}
                                                            </p>
                                                            <p
                                                                className="text-xs"
                                                                style={{
                                                                    color: "var(--color-muted)",
                                                                    fontSize: "10px",
                                                                }}
                                                            >
                                                                {desc}
                                                            </p>
                                                        </div>
                                                    </button>
                                                );
                                            }
                                        )}
                                    </div>
                                    <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
                                        Choose only one. OAuth Providers are enabled automatically below.
                                    </p>
                                </>
                            ) : (
                                <div className="flex flex-wrap gap-1">
                                    {application.signInMethods.split(" ").map((m) => {
                                        const meta = SIGNIN_OPTIONS.find((o) => o.key === m);
                                        return (
                                            <span key={m} className="badge badge-gray">
                                                {meta?.label ?? m}
                                            </span>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Appearance */}
                        <div className="card p-5 mb-4">
                            <div className="flex items-center justify-between mb-3">
                                <h2 className="text-sm" style={{ fontWeight: 500, color: "var(--color-ink)" }}>
                                    Appearance
                                </h2>
                                {!appearanceEditing ? (
                                    <button onClick={openAppearanceEdit} type="button" className="btn-secondary btn-sm">
                                        Edit
                                    </button>
                                ) : (
                                    <div className="flex gap-2">
                                        <button
                                            onClick={() => setAppearanceEditing(false)}
                                            type="button"
                                            className="btn-ghost btn-sm"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            onClick={saveAppearanceEdit}
                                            disabled={appearanceSaving}
                                            className="btn-primary btn-sm"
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
                                                        background: selected
                                                            ? "var(--brand-soft)"
                                                            : "var(--color-panel)",
                                                        border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
                                                    }}
                                                >
                                                    <div
                                                        className="w-6 h-6 rounded-full flex items-center justify-center"
                                                        style={{
                                                            background: swatch,
                                                            border: "1px solid var(--color-hairline)",
                                                        }}
                                                    ></div>
                                                    <span
                                                        className="text-xs"
                                                        style={{
                                                            color: selected ? "var(--color-ink)" : "var(--color-body)",
                                                        }}
                                                    >
                                                        {label}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <p className="text-xs mt-2" style={{ color: "var(--color-muted)" }}>
                                        Theme for the hosted sign-in, consent, and account-picker pages.
                                    </p>
                                </>
                            ) : (
                                <span className="flex items-center gap-1.5">
                                    <span
                                        className="w-3.5 h-3.5 rounded-full"
                                        style={{
                                            background:
                                                APPEARANCE_OPTIONS.find((o) => o.value === application.appearance)
                                                    ?.swatch ?? "#ffffff",
                                            border: "1px solid var(--color-hairline)",
                                        }}
                                    />
                                    <span className="text-xs" style={{ color: "var(--color-ink)" }}>
                                        {APPEARANCE_OPTIONS.find((o) => o.value === application.appearance)?.label ??
                                            application.appearance}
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
                    <h2 className="text-sm mb-1" style={{ fontWeight: 500, color: "var(--color-ink)" }}>
                        OAuth provider credentials
                    </h2>
                    <p className="text-xs mb-2" style={{ color: "var(--color-muted)" }}>
                        Bring your own Google/GitHub app so your users sign in through it. Adding credentials here
                        creates a sign-in method automatically.
                    </p>
                    <div className="flex items-center gap-3 mb-4">
                        <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                            Supported providers:
                        </span>
                        {IMPLEMENTED_OAUTH_PROVIDERS.map((provider) => (
                            <span
                                key={provider}
                                className="flex items-center gap-1.5 text-xs"
                                style={{ color: "var(--color-body)" }}
                            >
                                {OAUTH_PROVIDER_META[provider]?.icon} {OAUTH_PROVIDER_META[provider]?.label ?? provider}
                            </span>
                        ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {IMPLEMENTED_OAUTH_PROVIDERS.map((provider) => {
                            const meta = OAUTH_PROVIDER_META[provider];
                            const configured = oauthProviders.find((p) => p.provider === provider);
                            const isEditing = providerEditing === provider;

                            if (!configured && !isEditing) {
                                return (
                                    <button
                                        key={provider}
                                        onClick={() => openProviderEdit(provider)}
                                        className="card flex flex-col items-center justify-center gap-2 p-5 transition-colors"
                                        style={{ minHeight: 168, borderStyle: "dashed", color: "var(--color-muted)" }}
                                        onMouseEnter={(e) => {
                                            e.currentTarget.style.borderColor = "var(--color-muted)";
                                        }}
                                        onMouseLeave={(e) => {
                                            e.currentTarget.style.borderColor = "";
                                        }}
                                    >
                                        <Plus size={22} />
                                        <span className="text-xs font-medium">Add OAuth Provider</span>
                                    </button>
                                );
                            }

                            return (
                                <div key={provider} className="card p-5">
                                    <div className="flex items-center justify-between mb-3">
                                        <p
                                            className="text-xs font-medium flex items-center gap-1.5"
                                            style={{ color: "var(--color-ink)" }}
                                        >
                                            {meta?.icon} {meta?.label ?? provider}
                                        </p>
                                        {!configured && <span className="badge badge-amber">Not configured</span>}
                                    </div>

                                    {isEditing ? (
                                        <div className="space-y-2">
                                            {providerError && <div className="error-msg mb-1">{providerError}</div>}
                                            <div>
                                                <label
                                                    className="block text-xs font-medium mb-1"
                                                    style={{ color: "var(--color-body)" }}
                                                >
                                                    Client ID
                                                </label>
                                                <input
                                                    type="text"
                                                    className="input-base"
                                                    value={providerForm.clientId}
                                                    onChange={(e) =>
                                                        setProviderForm((p) => ({ ...p, clientId: e.target.value }))
                                                    }
                                                />
                                            </div>
                                            <div>
                                                <label
                                                    className="block text-xs font-medium mb-1"
                                                    style={{ color: "var(--color-body)" }}
                                                >
                                                    Client Secret
                                                </label>
                                                <div className="relative">
                                                    <input
                                                        type={providerShowSecret ? "text" : "password"}
                                                        className="input-base pr-9"
                                                        placeholder={
                                                            configured
                                                                ? "Enter a new secret to replace the stored one"
                                                                : ""
                                                        }
                                                        value={providerForm.clientSecret}
                                                        onChange={(e) =>
                                                            setProviderForm((p) => ({
                                                                ...p,
                                                                clientSecret: e.target.value,
                                                            }))
                                                        }
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => setProviderShowSecret((s) => !s)}
                                                        className="absolute right-3 top-1/2 -translate-y-1/2"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        {providerShowSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="flex gap-2 pt-1">
                                                <button
                                                    onClick={() => saveProviderCred(provider)}
                                                    disabled={providerSaving}
                                                    className="btn-primary btn-sm"
                                                >
                                                    {providerSaving && <Loader2 size={12} className="animate-spin" />}
                                                    Save
                                                </button>
                                                <button
                                                    onClick={() => setProviderEditing(null)}
                                                    className="btn-secondary btn-sm"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        </div>
                                    ) : configured ? (
                                        <div>
                                            <p className="text-xs mb-1" style={{ color: "var(--color-muted)" }}>
                                                Client ID
                                            </p>
                                            <div
                                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                                style={{
                                                    background: "var(--color-surface-soft)",
                                                    border: "1px solid var(--color-hairline)",
                                                }}
                                            >
                                                <code
                                                    className="mono text-xs flex-1 min-w-0 truncate"
                                                    style={{ color: "var(--color-ink)" }}
                                                >
                                                    {configured.providerClientId}
                                                </code>
                                            </div>

                                            <p className="text-xs mb-1" style={{ color: "var(--color-muted)" }}>
                                                This is your Redirect URI. Paste this into{" "}
                                                {meta?.consoleName ?? "the provider's console"}
                                            </p>
                                            <div
                                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                                style={{
                                                    background: "var(--color-surface-soft)",
                                                    border: "1px solid var(--color-hairline)",
                                                }}
                                            >
                                                <code
                                                    className="mono text-xs flex-1 min-w-0 truncate"
                                                    style={{ color: "var(--color-ink)" }}
                                                >
                                                    {configured.callbackUrl}
                                                </code>
                                            </div>

                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => openProviderEdit(provider)}
                                                    className="btn-secondary btn-sm"
                                                >
                                                    Update
                                                </button>
                                                <button
                                                    onClick={() => removeProviderCred(provider)}
                                                    disabled={providerSaving}
                                                    className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg"
                                                    style={{ color: "var(--color-error-text)" }}
                                                >
                                                    <X size={11} /> Remove
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div>
                                            <p className="text-xs mb-1" style={{ color: "var(--color-muted)" }}>
                                                This is your Redirect URI. Paste this into{" "}
                                                {meta?.consoleName ?? "the provider's console"} when you set up the app
                                            </p>
                                            <div
                                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                                style={{
                                                    background: "var(--color-surface-soft)",
                                                    border: "1px solid var(--color-hairline)",
                                                }}
                                            >
                                                <code
                                                    className="mono text-xs flex-1 min-w-0 truncate"
                                                    style={{ color: "var(--color-ink)" }}
                                                >
                                                    {`${API_BASE_URL}/oauth/providers/${provider}/callback`}
                                                </code>
                                            </div>
                                            <button
                                                onClick={() => openProviderEdit(provider)}
                                                className="btn-secondary btn-sm"
                                            >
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
                    <section className="card overflow-hidden mt-6" style={{ borderColor: "var(--color-error-border)" }}>
                        <div className="px-5 py-4" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <h2 className="text-sm" style={{ fontWeight: 500, color: "var(--color-error-text)" }}>
                                Danger zone
                            </h2>
                        </div>
                        <div className="px-5 py-1">
                            <DangerRow
                                last
                                title="Deactivate application"
                                description={
                                    confirmDeactivate
                                        ? `This blocks every OAuth client under this application and revokes all issued tokens. You'll have ${RETENTION_DAYS} days to reactivate it. Are you sure?`
                                        : "Blocks every OAuth client under this application and revokes all tokens."
                                }
                                action={
                                    confirmDeactivate ? (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => setConfirmDeactivate(false)}
                                                className="btn-ghost btn-sm"
                                            >
                                                Cancel
                                            </button>
                                            <button
                                                type="button"
                                                onClick={deactivate}
                                                disabled={deactivating}
                                                className="btn-danger btn-sm"
                                            >
                                                {deactivating && <Loader2 size={13} className="animate-spin" />} Yes,
                                                deactivate
                                            </button>
                                        </>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => setConfirmDeactivate(true)}
                                            className="btn-danger btn-sm"
                                        >
                                            <Trash2 size={13} /> Deactivate
                                        </button>
                                    )
                                }
                            />
                        </div>
                    </section>
                )}
            </Page>
        </AuthGuard>
    );
}

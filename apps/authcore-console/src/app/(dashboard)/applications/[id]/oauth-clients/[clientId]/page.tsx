"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
    Copy,
    Check,
    RefreshCw,
    Trash2,
    Loader2,
    Eye,
    EyeOff,
    Plus,
    Globe,
    ArrowLeft,
    Pencil,
    MoreHorizontal,
    Power,
    Ban,
    ChevronDown,
    ShieldAlert,
} from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, SkeletonList, Switch, Status } from "@/components/ui/page";
import { DangerRow } from "@/components/ui/picker";
import { CopyField } from "@/components/ui/secret";
import { Modal } from "@/components/ui/modal";
import {
    SCOPES,
    PLATFORM_ICONS,
    platformLabel,
    formatDate,
    formatDuration,
    GRANT_TYPE_LABELS,
    RESPONSE_TYPE_LABELS,
    TOKEN_ENDPOINT_AUTH_METHOD_LABELS,
} from "@/lib/oauth-client-options";
import axios from "axios";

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
    updatedAt: string;
    redirectUris: { id: string; redirectUri: string }[];
}

// ── Shared row/section primitives ───────────────────────────────────────────
// Every configuration section on this page is built from these two: a titled container with
// at most one edit action, and a label/value row inside it. Extracted here instead of repeating
// the same flex/border markup ~20 times across the page.

function Section({
    title,
    description,
    action,
    tone,
    children,
}: {
    title: string;
    description?: string;
    action?: React.ReactNode;
    tone?: "danger";
    children: React.ReactNode;
}) {
    return (
        <section
            className="card overflow-hidden"
            style={tone === "danger" ? { borderColor: "var(--color-error-border)" } : undefined}
        >
            <div
                className="flex items-start justify-between gap-3 px-5 py-4"
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
            >
                <div className="min-w-0">
                    <h2
                        className="text-sm"
                        style={{
                            fontWeight: 500,
                            color: tone === "danger" ? "var(--color-error-text)" : "var(--color-ink)",
                        }}
                    >
                        {title}
                    </h2>
                    {description && (
                        <p className="text-xs mt-1" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                            {description}
                        </p>
                    )}
                </div>
                {action}
            </div>
            <div className="px-5 py-4">{children}</div>
        </section>
    );
}

function Row({
    label,
    value,
    action,
    mono,
}: {
    label: React.ReactNode;
    value: React.ReactNode;
    action?: React.ReactNode;
    mono?: boolean;
}) {
    return (
        <div
            className="flex items-center justify-between gap-3 py-2.5"
            style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
        >
            <span className="text-xs shrink-0" style={{ color: "var(--color-muted)" }}>
                {label}
            </span>
            <div className="flex items-center gap-2 min-w-0">
                <span
                    className={`text-[13px] text-right truncate ${mono ? "mono" : ""}`}
                    style={{ color: "var(--color-ink)" }}
                >
                    {value}
                </span>
                {action}
            </div>
        </div>
    );
}

function EditLink({
    editing,
    onEdit,
    onCancel,
    onSave,
    saving,
}: {
    editing: boolean;
    onEdit: () => void;
    onCancel: () => void;
    onSave: () => void;
    saving: boolean;
}) {
    if (!editing) {
        return (
            <button type="button" onClick={onEdit} className="btn-secondary btn-sm shrink-0">
                Edit
            </button>
        );
    }
    return (
        <div className="flex gap-1.5 shrink-0">
            <button type="button" onClick={onCancel} className="btn-ghost btn-sm">
                Cancel
            </button>
            <button type="button" onClick={onSave} disabled={saving} className="btn-primary btn-sm">
                {saving && <Loader2 size={12} className="animate-spin" />}
                Save
            </button>
        </div>
    );
}

// Portal-based overflow menu, modeled on ConsoleUserMenu's positioning/click-outside pattern —
// kept local to this page rather than promoted to a shared component since nothing else in the
// app needs a generic dropdown yet (avoids speculative abstraction).
function OverflowMenu({
    enabled,
    onRotate,
    onToggleEnabled,
    onDelete,
}: {
    enabled: boolean;
    onRotate: () => void;
    onToggleEnabled: () => void;
    onDelete: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState({ top: 0, right: 0 });
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const handleClick = (e: MouseEvent) => {
            const target = e.target as Node;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, [open]);

    const toggle = () => {
        if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            setPosition({ top: rect.bottom + 6, right: window.innerWidth - rect.right });
        }
        setOpen((o) => !o);
    };

    const item = (icon: React.ReactNode, label: string, onClick: () => void, danger?: boolean) => (
        <button
            onClick={() => {
                setOpen(false);
                onClick();
            }}
            type="button"
            role="menuitem"
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-left transition-colors ${danger ? "hover:bg-[var(--color-error-bg)]" : "hover:bg-[var(--color-surface-soft)]"}`}
            style={{ color: danger ? "var(--color-error-text)" : "var(--color-body)" }}
        >
            {icon}
            {label}
        </button>
    );

    return (
        <>
            <button
                ref={triggerRef}
                onClick={toggle}
                aria-label="More client actions"
                aria-haspopup="menu"
                aria-expanded={open}
                type="button"
                className="btn-secondary"
                style={{ width: 36, padding: 0 }}
            >
                <MoreHorizontal size={16} />
            </button>
            {open &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={menuRef}
                        role="menu"
                        className="glass-card animate-fade-up"
                        style={{
                            position: "fixed",
                            top: position.top,
                            right: position.right,
                            width: 210,
                            padding: 6,
                            borderRadius: 12,
                            zIndex: 100,
                        }}
                    >
                        {item(<RefreshCw size={13} />, "Rotate secret", onRotate)}
                        {item(
                            enabled ? <Ban size={13} /> : <Power size={13} />,
                            enabled ? "Disable client" : "Enable client",
                            onToggleEnabled
                        )}
                        <div style={{ height: 1, background: "var(--color-hairline-soft)", margin: "4px 0" }} />
                        {item(<Trash2 size={13} />, "Delete client", onDelete, true)}
                    </div>,
                    document.body
                )}
        </>
    );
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
    const [copied, setCopied] = useState<string | null>(null);

    // Header — rename (the only editable piece of client identity)
    const [nameEditing, setNameEditing] = useState(false);
    const [nameForm, setNameForm] = useState("");
    const [nameSaving, setNameSaving] = useState(false);

    // Credentials — secret is never shown unless it was JUST rotated in this session
    const [rotateConfirmOpen, setRotateConfirmOpen] = useState(false);
    const [rotating, setRotating] = useState(false);
    const [newSecret, setNewSecret] = useState<string | null>(null);
    const [showSecret, setShowSecret] = useState(false);

    // OAuth configuration — one edit toggle covers scopes + redirect URIs together
    const [oauthEditing, setOauthEditing] = useState(false);
    const [oauthForm, setOauthForm] = useState({ allowedScopes: [] as string[], redirectUris: [] as string[] });
    const [oauthSaving, setOauthSaving] = useState(false);

    // Token & security
    const [securityEditing, setSecurityEditing] = useState(false);
    const [securityForm, setSecurityForm] = useState({
        accessTokenLifetimeSeconds: "",
        refreshTokenLifetimeSeconds: "",
        refreshRotationEnabled: true,
    });
    const [securitySaving, setSecuritySaving] = useState(false);

    // Advanced security — collapsed by default, it's all "coming soon" placeholders
    const [advancedOpen, setAdvancedOpen] = useState(false);

    // Danger zone
    const [togglingEnabled, setTogglingEnabled] = useState(false);
    const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
    const [deleteConfirmName, setDeleteConfirmName] = useState("");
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
            setRotateConfirmOpen(false);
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
                accessTokenLifetimeSeconds: securityForm.accessTokenLifetimeSeconds.trim()
                    ? Number(securityForm.accessTokenLifetimeSeconds)
                    : null,
                refreshTokenLifetimeSeconds: securityForm.refreshTokenLifetimeSeconds.trim()
                    ? Number(securityForm.refreshTokenLifetimeSeconds)
                    : null,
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
            }
        }
    };

    const back = `/applications/${applicationId}/oauth-clients`;

    if (loading) {
        return (
            <AuthGuard>
                <Page>
                    <SkeletonList rows={4} height={96} />
                </Page>
            </AuthGuard>
        );
    }

    if (error && !client) {
        return (
            <AuthGuard>
                <Page>
                    <div className="error-msg">{error}</div>
                </Page>
            </AuthGuard>
        );
    }

    if (!client) return null;

    const PlatformIcon = PLATFORM_ICONS[client.platform] ?? Globe;

    return (
        <AuthGuard>
            <Page>
                <Link
                    href={back}
                    className="inline-flex items-center gap-1.5 text-xs mb-4 transition-colors hover:text-[var(--color-ink)]"
                    style={{ color: "var(--color-muted)" }}
                >
                    <ArrowLeft size={13} /> OAuth clients
                </Link>

                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 mb-6">
                    <div className="flex items-center gap-3.5 min-w-0">
                        <div
                            className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
                            style={{
                                background: "var(--brand-soft)",
                                border: "1px solid var(--brand-border)",
                                color: "var(--accent)",
                            }}
                        >
                            <PlatformIcon size={20} />
                        </div>
                        <div className="min-w-0">
                            {nameEditing ? (
                                <div className="flex items-center gap-2">
                                    <input
                                        type="text"
                                        className="input-base"
                                        style={{ fontSize: 16, fontWeight: 500, padding: "4px 10px", width: 240 }}
                                        value={nameForm}
                                        onChange={(e) => setNameForm(e.target.value)}
                                        autoFocus
                                        aria-label="Client name"
                                    />
                                    <EditLink
                                        editing
                                        saving={nameSaving}
                                        onEdit={openNameEdit}
                                        onCancel={() => setNameEditing(false)}
                                        onSave={saveName}
                                    />
                                </div>
                            ) : (
                                <div className="flex items-center gap-2">
                                    <h1
                                        className="truncate"
                                        style={{
                                            fontSize: 24,
                                            fontWeight: 500,
                                            letterSpacing: "-0.03em",
                                            color: "var(--color-ink)",
                                        }}
                                    >
                                        {client.name}
                                    </h1>
                                    <button
                                        type="button"
                                        onClick={openNameEdit}
                                        aria-label="Rename client"
                                        className="btn-ghost shrink-0"
                                        style={{ width: 28, minHeight: 28, padding: 0 }}
                                    >
                                        <Pencil size={13} />
                                    </button>
                                </div>
                            )}
                            <div
                                className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs"
                                style={{ color: "var(--color-muted)" }}
                            >
                                <Status tone={client.enabled ? "lime" : "amber"}>
                                    {client.enabled ? "Enabled" : "Disabled"}
                                </Status>
                                <span>{platformLabel(client.platform)}</span>
                                <span>{client.clientType === "CONFIDENTIAL" ? "Confidential" : "Public"} client</span>
                                <span>Created {formatDate(client.createdAt)}</span>
                                <span className="hidden sm:inline">Updated {formatDate(client.updatedAt)}</span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        <OverflowMenu
                            enabled={client.enabled}
                            onRotate={() => setRotateConfirmOpen(true)}
                            onToggleEnabled={toggleEnabled}
                            onDelete={() => setDeleteConfirmOpen(true)}
                        />
                    </div>
                </div>

                {error && <div className="error-msg mb-4">{error}</div>}

                <div className="space-y-4">
                    {/* Credentials — the secret is never rendered from page data, only from a
                    just-completed rotation response, and only after an explicit confirm. */}
                    <Section title="Credentials">
                        <div className="space-y-3">
                            <CopyField label="Client ID" value={client.clientId} />

                            {client.clientType === "CONFIDENTIAL" && (
                                <div>
                                    <p className="text-xs mb-1.5" style={{ color: "var(--color-muted)" }}>
                                        Client Secret
                                    </p>
                                    {newSecret ? (
                                        <div>
                                            <div
                                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg mb-2"
                                                style={{
                                                    background: "var(--color-success-bg)",
                                                    border: "1px solid var(--color-success)",
                                                }}
                                            >
                                                <code
                                                    className="mono flex-1 min-w-0 truncate"
                                                    style={{ color: "var(--color-ink)" }}
                                                >
                                                    {showSecret ? newSecret : "•".repeat(32)}
                                                </code>
                                                <button
                                                    onClick={() => setShowSecret((s) => !s)}
                                                    aria-label={showSecret ? "Hide secret" : "Reveal secret"}
                                                    title={showSecret ? "Hide secret" : "Reveal secret"}
                                                    className="shrink-0"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                                                </button>
                                                <button
                                                    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- copies the newly issued secret to the clipboard, nothing hardcoded
                                                    onClick={() => copy(newSecret, "secret")}
                                                    aria-label="Copy client secret"
                                                    title="Copy client secret"
                                                    className="shrink-0"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {copied === "secret" ? (
                                                        <Check size={13} style={{ color: "var(--color-success)" }} />
                                                    ) : (
                                                        <Copy size={13} />
                                                    )}
                                                </button>
                                            </div>
                                            <p className="text-xs" style={{ color: "var(--color-muted)" }}>
                                                Copy this now — it won&apos;t be shown again.
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="flex items-center justify-between">
                                            <p className="text-xs mono" style={{ color: "var(--color-muted)" }}>
                                                ••••••••••••••••••••••••••••••••
                                            </p>
                                            <button
                                                type="button"
                                                onClick={() => setRotateConfirmOpen(true)}
                                                className="btn-secondary btn-sm"
                                            >
                                                <RefreshCw size={13} />
                                                Rotate secret
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </Section>

                    {/* OAuth configuration — redirect URIs get real per-row actions rather than a
                    single oversized disabled textarea; scopes stay as compact tags (an
                    explicit exception to "avoid pills" — a scope list is inherently a set of
                    discrete tokens). Grant/response types are immutable, backend-fixed at
                    creation, so they're plain text, not editable, not pills. */}
                    <Section
                        title="OAuth configuration"
                        description="Redirect URIs and scopes control where users land after sign-in and what they can access."
                        action={
                            <EditLink
                                editing={oauthEditing}
                                saving={oauthSaving}
                                onEdit={openOauthEdit}
                                onCancel={() => setOauthEditing(false)}
                                onSave={saveOauthEdit}
                            />
                        }
                    >
                        <div className="space-y-4">
                            <div>
                                <p className="text-xs font-medium mb-2" style={{ color: "var(--color-body)" }}>
                                    Redirect URIs
                                </p>
                                <div className="space-y-1.5">
                                    {(oauthEditing
                                        ? oauthForm.redirectUris
                                        : client.redirectUris.map((r) => r.redirectUri)
                                    ).map((uri, i) => (
                                        <div
                                            key={i}
                                            className="flex items-center gap-2 px-3 py-2 rounded-lg"
                                            style={{
                                                background: "var(--color-surface-soft)",
                                                border: "1px solid var(--color-hairline)",
                                            }}
                                        >
                                            <Globe
                                                size={12}
                                                style={{ color: "var(--color-muted)" }}
                                                className="shrink-0"
                                            />
                                            {oauthEditing ? (
                                                <input
                                                    type="text"
                                                    className="mono flex-1 min-w-0"
                                                    style={{
                                                        background: "transparent",
                                                        border: "none",
                                                        outline: "none",
                                                        color: "var(--color-ink)",
                                                        fontSize: 12,
                                                    }}
                                                    value={uri}
                                                    placeholder="https://yourapp.com/callback"
                                                    onChange={(e) =>
                                                        setOauthForm((p) => ({
                                                            ...p,
                                                            redirectUris: p.redirectUris.map((u, idx) =>
                                                                idx === i ? e.target.value : u
                                                            ),
                                                        }))
                                                    }
                                                    aria-label={`Redirect URI ${i + 1}`}
                                                />
                                            ) : (
                                                <code
                                                    className="mono flex-1 min-w-0 truncate"
                                                    style={{ color: "var(--color-body)" }}
                                                >
                                                    {uri}
                                                </code>
                                            )}
                                            {oauthEditing ? (
                                                oauthForm.redirectUris.length > 1 && (
                                                    <button
                                                        onClick={() =>
                                                            setOauthForm((p) => ({
                                                                ...p,
                                                                redirectUris: p.redirectUris.filter(
                                                                    (_, idx) => idx !== i
                                                                ),
                                                            }))
                                                        }
                                                        aria-label={`Remove redirect URI ${i + 1}`}
                                                        className="shrink-0"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        <Trash2 size={12} />
                                                    </button>
                                                )
                                            ) : (
                                                <button
                                                    onClick={() => copy(uri, `uri-${i}`)}
                                                    aria-label="Copy redirect URI"
                                                    title="Copy redirect URI"
                                                    className="shrink-0"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {copied === `uri-${i}` ? (
                                                        <Check size={12} style={{ color: "var(--color-success)" }} />
                                                    ) : (
                                                        <Copy size={12} />
                                                    )}
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                    {oauthEditing && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setOauthForm((p) => ({ ...p, redirectUris: [...p.redirectUris, ""] }))
                                            }
                                            className="flex items-center gap-1.5 text-xs font-medium"
                                            style={{ color: "var(--accent)" }}
                                        >
                                            <Plus size={12} /> Add redirect URI
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div>
                                <p className="text-xs font-medium mb-2" style={{ color: "var(--color-body)" }}>
                                    Allowed scopes
                                </p>
                                {oauthEditing ? (
                                    <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5">
                                        {SCOPES.map(({ value }) => {
                                            const selected = oauthForm.allowedScopes.includes(value);
                                            return (
                                                <button
                                                    key={value}
                                                    type="button"
                                                    onClick={() =>
                                                        setOauthForm((p) => ({
                                                            ...p,
                                                            allowedScopes: selected
                                                                ? p.allowedScopes.filter((s) => s !== value)
                                                                : [...p.allowedScopes, value],
                                                        }))
                                                    }
                                                    className="flex items-center gap-2 p-2 rounded-lg text-left transition-all"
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
                                                    >
                                                        {selected && (
                                                            <Check size={9} color="var(--brand-ink)" strokeWidth={3} />
                                                        )}
                                                    </div>
                                                    <code
                                                        className="mono"
                                                        style={{
                                                            color: selected ? "var(--color-ink)" : "var(--color-body)",
                                                        }}
                                                    >
                                                        {value}
                                                    </code>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                        {client.allowedScopes.split(" ").map((s) => (
                                            <span key={s} className="badge badge-gray mono">
                                                {s}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {!oauthEditing && (
                                <div className="grid grid-cols-2 gap-x-6">
                                    <Row
                                        label="Grant types"
                                        value={client.grantTypes.map((g) => GRANT_TYPE_LABELS[g] ?? g).join(", ")}
                                    />
                                    <Row
                                        label="Response types"
                                        value={client.responseTypes.map((r) => RESPONSE_TYPE_LABELS[r] ?? r).join(", ")}
                                    />
                                </div>
                            )}
                        </div>
                    </Section>

                    {/* Token & security — access/refresh lifetime and rotation are editable; PKCE
                    and the token endpoint auth method are fixed at creation (backend doesn't
                    accept updates to either), so they're shown read-only with no edit affordance
                    implying otherwise. */}
                    <Section
                        title="Token & security"
                        action={
                            <EditLink
                                editing={securityEditing}
                                saving={securitySaving}
                                onEdit={openSecurityEdit}
                                onCancel={() => setSecurityEditing(false)}
                                onSave={saveSecurityEdit}
                            />
                        }
                    >
                        {securityEditing ? (
                            <div className="space-y-3">
                                <div>
                                    <label
                                        className="block text-xs font-medium mb-1.5"
                                        style={{ color: "var(--color-body)" }}
                                    >
                                        Access token lifetime (seconds)
                                    </label>
                                    <input
                                        type="number"
                                        className="input-base"
                                        placeholder="Platform default"
                                        value={securityForm.accessTokenLifetimeSeconds}
                                        onChange={(e) =>
                                            setSecurityForm((p) => ({
                                                ...p,
                                                accessTokenLifetimeSeconds: e.target.value,
                                            }))
                                        }
                                    />
                                </div>
                                <div>
                                    <label
                                        className="block text-xs font-medium mb-1.5"
                                        style={{ color: "var(--color-body)" }}
                                    >
                                        Refresh token lifetime (seconds)
                                    </label>
                                    <input
                                        type="number"
                                        className="input-base"
                                        placeholder="Platform default"
                                        value={securityForm.refreshTokenLifetimeSeconds}
                                        onChange={(e) =>
                                            setSecurityForm((p) => ({
                                                ...p,
                                                refreshTokenLifetimeSeconds: e.target.value,
                                            }))
                                        }
                                    />
                                </div>
                                <div
                                    className="flex items-center justify-between py-2"
                                    style={{ borderTop: "1px solid var(--color-hairline)" }}
                                >
                                    <div>
                                        <p className="text-xs font-medium" style={{ color: "var(--color-body)" }}>
                                            Refresh token rotation
                                        </p>
                                        <p className="text-xs mt-0.5 max-w-sm" style={{ color: "var(--color-muted)" }}>
                                            Disabling this removes reuse-detection for this client&apos;s refresh
                                            tokens.
                                        </p>
                                    </div>
                                    <Switch
                                        checked={securityForm.refreshRotationEnabled}
                                        onChange={() =>
                                            setSecurityForm((p) => ({
                                                ...p,
                                                refreshRotationEnabled: !p.refreshRotationEnabled,
                                            }))
                                        }
                                        label="Refresh token rotation"
                                    />
                                </div>
                            </div>
                        ) : (
                            <div>
                                <Row
                                    label="Access token lifetime"
                                    value={
                                        client.accessTokenLifetimeSeconds
                                            ? formatDuration(client.accessTokenLifetimeSeconds)
                                            : "Platform default"
                                    }
                                />
                                <Row
                                    label="Refresh token lifetime"
                                    value={
                                        client.refreshTokenLifetimeSeconds
                                            ? formatDuration(client.refreshTokenLifetimeSeconds)
                                            : "Platform default"
                                    }
                                />
                                <Row
                                    label="Refresh token rotation"
                                    value={
                                        <span
                                            className={`badge ${client.refreshRotationEnabled ? "badge-green" : "badge-amber"}`}
                                        >
                                            {client.refreshRotationEnabled ? "Enabled" : "Disabled"}
                                        </span>
                                    }
                                />
                                <Row
                                    label="PKCE"
                                    value={
                                        <span className={`badge ${client.pkceRequired ? "badge-green" : "badge-gray"}`}>
                                            {client.pkceRequired ? "Required" : "Not required"}
                                        </span>
                                    }
                                />
                                <div className="flex items-center justify-between gap-3 py-2.5">
                                    <span className="text-xs shrink-0" style={{ color: "var(--color-body)" }}>
                                        Token endpoint auth method
                                    </span>
                                    <code
                                        className="mono text-xs text-right truncate"
                                        style={{ color: "var(--color-ink)" }}
                                    >
                                        {TOKEN_ENDPOINT_AUTH_METHOD_LABELS[client.tokenEndpointAuthMethod] ??
                                            client.tokenEndpointAuthMethod}
                                    </code>
                                </div>
                            </div>
                        )}
                    </Section>

                    {/* Advanced security — collapsed by default; both rows are placeholders for
                    capabilities that don't exist yet, so they shouldn't compete for attention
                    with real, actionable configuration above. */}
                    <div className="card px-5 py-4">
                        <button
                            type="button"
                            onClick={() => setAdvancedOpen((o) => !o)}
                            className="w-full flex items-center justify-between"
                            aria-expanded={advancedOpen}
                        >
                            <h2 className="text-sm" style={{ fontWeight: 500, color: "var(--color-ink)" }}>
                                Advanced security
                            </h2>
                            <ChevronDown
                                size={14}
                                style={{
                                    color: "var(--color-muted)",
                                    transform: advancedOpen ? "rotate(180deg)" : undefined,
                                    transition: "transform 0.15s ease",
                                }}
                            />
                        </button>
                        {advancedOpen && (
                            <div className="mt-3">
                                <Row
                                    label={<span style={{ color: "var(--color-muted)" }}>DPoP</span>}
                                    value={<span className="badge badge-gray">Coming soon</span>}
                                />
                                <Row
                                    label={<span style={{ color: "var(--color-muted)" }}>mTLS</span>}
                                    value={<span className="badge badge-gray">Coming soon</span>}
                                />
                            </div>
                        )}
                    </div>

                    {/* Danger zone — same two actions as the overflow menu, but with the
                    consequences spelled out; contained in its own red-tinted card rather than
                    dominating the page. */}
                    <Section title="Danger zone" tone="danger">
                        <DangerRow
                            title={client.enabled ? "Disable OAuth client" : "Enable OAuth client"}
                            description={
                                client.enabled
                                    ? "Temporarily stops new authorization and token requests. You can turn it back on."
                                    : "Re-enables this client for new authorization and token requests."
                            }
                            action={
                                <button
                                    type="button"
                                    onClick={toggleEnabled}
                                    disabled={togglingEnabled}
                                    className={client.enabled ? "btn-danger btn-sm" : "btn-primary btn-sm"}
                                >
                                    {togglingEnabled && <Loader2 size={13} className="animate-spin" />}
                                    {client.enabled ? "Disable client" : "Enable client"}
                                </button>
                            }
                        />
                        <DangerRow
                            last
                            title="Delete OAuth client"
                            description="Permanently deletes this client and its configuration. This can't be undone."
                            action={
                                <button
                                    type="button"
                                    onClick={() => setDeleteConfirmOpen(true)}
                                    className="btn-danger btn-sm"
                                >
                                    <Trash2 size={13} /> Delete client
                                </button>
                            }
                        />
                    </Section>
                </div>
            </Page>

            {/* Rotate secret confirmation */}
            {rotateConfirmOpen && (
                <Modal onClose={() => setRotateConfirmOpen(false)} maxWidth={420}>
                    <div className="flex items-start gap-3 mb-4">
                        <div
                            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                            style={{ background: "var(--color-warning-bg)" }}
                        >
                            <ShieldAlert size={16} style={{ color: "var(--color-warning-text)" }} />
                        </div>
                        <div>
                            <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>
                                Rotate client secret?
                            </h2>
                            <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                The current secret stops working immediately once you rotate — any server using it will
                                fail to authenticate until it&apos;s updated with the new one. This can&apos;t be
                                undone.
                            </p>
                        </div>
                    </div>
                    <div className="flex justify-end gap-2">
                        <button onClick={() => setRotateConfirmOpen(false)} className="btn-secondary">
                            Cancel
                        </button>
                        <button onClick={rotateSecret} disabled={rotating} className="btn-danger">
                            {rotating && <Loader2 size={12} className="animate-spin" />}
                            Rotate secret
                        </button>
                    </div>
                </Modal>
            )}

            {/* Delete confirmation — requires typing the client name, since this is irreversible */}
            {deleteConfirmOpen && (
                <Modal
                    onClose={() => {
                        setDeleteConfirmOpen(false);
                        setDeleteConfirmName("");
                    }}
                    maxWidth={440}
                >
                    <div className="flex items-start gap-3 mb-4">
                        <div
                            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                            style={{ background: "var(--color-error-bg)" }}
                        >
                            <Trash2 size={16} style={{ color: "var(--color-error-text)" }} />
                        </div>
                        <div>
                            <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>
                                Delete this OAuth client?
                            </h2>
                            <p className="text-xs" style={{ color: "var(--color-body)" }}>
                                This permanently deletes <strong>{client.name}</strong> and its configuration. There is
                                no retention window — this can&apos;t be undone.
                            </p>
                        </div>
                    </div>
                    <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                        Type <span className="mono">{client.name}</span> to confirm
                    </label>
                    <input
                        type="text"
                        className="input-base mb-4"
                        value={deleteConfirmName}
                        onChange={(e) => setDeleteConfirmName(e.target.value)}
                        autoFocus
                    />
                    <div className="flex justify-end gap-2">
                        <button
                            onClick={() => {
                                setDeleteConfirmOpen(false);
                                setDeleteConfirmName("");
                            }}
                            className="btn-secondary"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={deleteClient}
                            disabled={deleting || deleteConfirmName !== client.name}
                            className="btn-danger"
                        >
                            {deleting && <Loader2 size={12} className="animate-spin" />}
                            Delete permanently
                        </button>
                    </div>
                </Modal>
            )}
        </AuthGuard>
    );
}

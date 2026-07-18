"use client"

import { useEffect, useRef, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import { createPortal } from "react-dom"
import Link from "next/link"
import {
    Copy, Check, RefreshCw, Trash2, Loader2, Eye, EyeOff, Plus, Globe, ArrowLeft,
    Pencil, MoreHorizontal, Power, Ban, ChevronDown, ShieldAlert,
} from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { Skeleton } from "@/components/ui/skeleton"
import { Modal } from "@/components/ui/modal"
import {
    SCOPES,
    PLATFORM_ICONS,
    platformLabel,
    formatDate,
    formatDuration,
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
    updatedAt: string;
    redirectUris: { id: string; redirectUri: string }[];
}

// ── Shared row/section primitives ───────────────────────────────────────────
// Every configuration section on this page is built from these two: a titled container with
// at most one edit action, and a label/value row inside it. Extracted here instead of repeating
// the same flex/border markup ~20 times across the page.

function Section({
    title, description, action, tone, children,
}: {
    title: string; description?: string; action?: React.ReactNode; tone?: "danger"; children: React.ReactNode;
}) {
    return (
        <section
            className="card p-5"
            style={tone === "danger" ? { borderColor: "var(--danger-border)" } : undefined}
        >
            <div className="flex items-start justify-between gap-3 mb-1">
                <h2 className="text-sm font-semibold" style={{ color: tone === "danger" ? "var(--danger)" : "var(--text-primary)" }}>
                    {title}
                </h2>
                {action}
            </div>
            {description && (
                <p className="text-xs mb-3" style={{ color: "var(--text-tertiary)" }}>{description}</p>
            )}
            <div className={description ? "" : "mt-3"}>{children}</div>
        </section>
    );
}

function Row({
    label, value, action, mono,
}: {
    label: React.ReactNode; value: React.ReactNode; action?: React.ReactNode; mono?: boolean;
}) {
    return (
        <div className="flex items-center justify-between gap-3 py-2.5" style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
            <span className="text-xs shrink-0" style={{ color: "var(--text-secondary)" }}>{label}</span>
            <div className="flex items-center gap-2 min-w-0">
                <span className={`text-xs text-right truncate ${mono ? "mono" : ""}`} style={{ color: "var(--text-primary)" }}>
                    {value}
                </span>
                {action}
            </div>
        </div>
    );
}

function EditLink({ editing, onEdit, onCancel, onSave, saving }: { editing: boolean; onEdit: () => void; onCancel: () => void; onSave: () => void; saving: boolean }) {
    if (!editing) {
        return (
            <button onClick={onEdit} className="text-xs font-medium shrink-0" style={{ color: "var(--accent)" }}>
                Edit
            </button>
        );
    }
    return (
        <div className="flex gap-2 shrink-0">
            <button onClick={onCancel} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--text-secondary)" }}>Cancel</button>
            <button onClick={onSave} disabled={saving} className="btn-primary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                {saving && <Loader2 size={11} className="animate-spin" />}
                Save
            </button>
        </div>
    );
}

// Portal-based overflow menu, modeled on ConsoleUserMenu's positioning/click-outside pattern —
// kept local to this page rather than promoted to a shared component since nothing else in the
// app needs a generic dropdown yet (avoids speculative abstraction).
function OverflowMenu({ enabled, onRotate, onToggleEnabled, onDelete }: {
    enabled: boolean; onRotate: () => void; onToggleEnabled: () => void; onDelete: () => void;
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
            onClick={() => { setOpen(false); onClick(); }}
            className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs text-left transition-colors"
            style={{ color: danger ? "var(--danger)" : "var(--text-primary)" }}
            onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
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
                className="btn-icon-circular"
                style={{ width: 34, height: 34 }}
            >
                <MoreHorizontal size={16} />
            </button>
            {open && typeof document !== "undefined" && createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    className="card"
                    style={{ position: "fixed", top: position.top, right: position.right, width: 200, padding: 6, zIndex: 100 }}
                >
                    {item(<RefreshCw size={13} />, "Rotate secret", onRotate)}
                    {item(enabled ? <Ban size={13} /> : <Power size={13} />, enabled ? "Disable client" : "Enable client", onToggleEnabled)}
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
    const [securityForm, setSecurityForm] = useState({ accessTokenLifetimeSeconds: "", refreshTokenLifetimeSeconds: "", refreshRotationEnabled: true });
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
            }
        }
    };

    if (loading) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7 fade-up">
                    <div className="max-w-6xl mx-auto">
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
                </div>
            </AuthGuard>
        );
    }

    if (error && !client) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7">
                    <div className="max-w-6xl mx-auto error-msg">{error}</div>
                </div>
            </AuthGuard>
        );
    }

    if (!client) return null;

    const PlatformIcon = PLATFORM_ICONS[client.platform] ?? Globe;

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
        {/* Constrained width — this page was previously stretching to the full sidebar-content
            area, which read as empty rather than dense on wide screens. */}
        <div className="max-w-6xl mx-auto">

            <Link
                href={`/applications/${applicationId}/oauth-clients`}
                className="inline-flex items-center gap-1.5 text-xs font-medium mb-4"
                style={{ color: "var(--text-secondary)" }}
            >
                <ArrowLeft size={13} />
                OAuth Clients
            </Link>

            {/* Header — identity, status, and primary/secondary actions all in one place,
                instead of a lone badge floating in a corner. */}
            <div className="flex items-start justify-between gap-4 mb-6">
                <div className="flex items-center gap-3 min-w-0">
                    <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                    >
                        <PlatformIcon size={19} />
                    </div>
                    <div className="min-w-0">
                        {nameEditing ? (
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    className="input-base"
                                    style={{ fontSize: 15, fontWeight: 600, padding: "4px 8px", width: 220 }}
                                    value={nameForm}
                                    onChange={(e) => setNameForm(e.target.value)}
                                    autoFocus
                                    aria-label="Client name"
                                />
                                <EditLink editing saving={nameSaving} onEdit={openNameEdit} onCancel={() => setNameEditing(false)} onSave={saveName} />
                            </div>
                        ) : (
                            <div className="flex items-center gap-2">
                                <h1 className="text-base font-semibold truncate" style={{ color: "var(--text-primary)" }}>
                                    {client.name}
                                </h1>
                                <button onClick={openNameEdit} aria-label="Rename client" className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                    <Pencil size={13} />
                                </button>
                            </div>
                        )}
                        <p className="text-xs truncate" style={{ color: "var(--text-secondary)" }}>
                            {platformLabel(client.platform)} application · {client.clientType === "CONFIDENTIAL" ? "Confidential" : "Public"} client
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <span className={`badge ${client.enabled ? "badge-green" : "badge-amber"}`}>
                        {client.enabled ? "Enabled" : "Disabled"}
                    </span>
                    <button onClick={openNameEdit} className="btn-secondary" style={{ padding: "7px 14px", fontSize: "12px" }}>
                        Edit client
                    </button>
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

                {/* Overview — a compact metadata strip, not a card full of the same rows every
                    other section uses. Read-only; renaming lives in the header. */}
                <div className="flex flex-wrap gap-x-6 gap-y-2 px-1">
                    {[
                        ["Client type", client.clientType === "CONFIDENTIAL" ? "Confidential" : "Public"],
                        ["Status", client.enabled ? "Enabled" : "Disabled"],
                        ["Created", formatDate(client.createdAt)],
                        ["Last updated", formatDate(client.updatedAt)],
                    ].map(([label, value]) => (
                        <div key={label} className="flex items-baseline gap-1.5">
                            <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>{label}</span>
                            <span className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>{value}</span>
                        </div>
                    ))}
                </div>

                {/* Credentials — the secret is never rendered from page data, only from a
                    just-completed rotation response, and only after an explicit confirm. */}
                <Section title="Credentials">
                    <div className="space-y-3">
                        <div>
                            <p className="text-xs mb-1.5" style={{ color: "var(--text-tertiary)" }}>Client ID</p>
                            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                <code className="mono flex-1 min-w-0 truncate" style={{ color: "var(--text-primary)" }}>{client.clientId}</code>
                                <button onClick={() => copy(client.clientId, "id")} aria-label="Copy client ID" title="Copy client ID" className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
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
                                            <button onClick={() => setShowSecret((s) => !s)} aria-label={showSecret ? "Hide secret" : "Reveal secret"} title={showSecret ? "Hide secret" : "Reveal secret"} className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                                {showSecret ? <EyeOff size={13} /> : <Eye size={13} />}
                                            </button>
                                            <button onClick={() => copy(newSecret, "secret")} aria-label="Copy client secret" title="Copy client secret" className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                                {copied === "secret" ? <Check size={13} style={{ color: "var(--success)" }} /> : <Copy size={13} />}
                                            </button>
                                        </div>
                                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Copy this now — it won&apos;t be shown again.</p>
                                    </div>
                                ) : (
                                    <div className="flex items-center justify-between">
                                        <p className="text-xs mono" style={{ color: "var(--text-tertiary)" }}>••••••••••••••••••••••••••••••••</p>
                                        <button
                                            onClick={() => setRotateConfirmOpen(true)}
                                            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors"
                                            style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                        >
                                            <RefreshCw size={11} />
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
                        <EditLink editing={oauthEditing} saving={oauthSaving} onEdit={openOauthEdit} onCancel={() => setOauthEditing(false)} onSave={saveOauthEdit} />
                    }
                >
                    <div className="space-y-4">
                        <div>
                            <p className="text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>Redirect URIs</p>
                            <div className="space-y-1.5">
                                {(oauthEditing ? oauthForm.redirectUris : client.redirectUris.map((r) => r.redirectUri)).map((uri, i) => (
                                    <div key={i} className="flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                        <Globe size={12} style={{ color: "var(--text-tertiary)" }} className="shrink-0" />
                                        {oauthEditing ? (
                                            <input
                                                type="text"
                                                className="mono flex-1 min-w-0"
                                                style={{ background: "transparent", border: "none", outline: "none", color: "var(--text-primary)", fontSize: 12 }}
                                                value={uri}
                                                placeholder="https://yourapp.com/callback"
                                                onChange={(e) => setOauthForm((p) => ({ ...p, redirectUris: p.redirectUris.map((u, idx) => (idx === i ? e.target.value : u)) }))}
                                                aria-label={`Redirect URI ${i + 1}`}
                                            />
                                        ) : (
                                            <code className="mono flex-1 min-w-0 truncate" style={{ color: "var(--text-secondary)" }}>{uri}</code>
                                        )}
                                        {oauthEditing ? (
                                            oauthForm.redirectUris.length > 1 && (
                                                <button
                                                    onClick={() => setOauthForm((p) => ({ ...p, redirectUris: p.redirectUris.filter((_, idx) => idx !== i) }))}
                                                    aria-label={`Remove redirect URI ${i + 1}`}
                                                    className="shrink-0"
                                                    style={{ color: "var(--text-tertiary)" }}
                                                >
                                                    <Trash2 size={12} />
                                                </button>
                                            )
                                        ) : (
                                            <button onClick={() => copy(uri, `uri-${i}`)} aria-label="Copy redirect URI" title="Copy redirect URI" className="shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                                {copied === `uri-${i}` ? <Check size={12} style={{ color: "var(--success)" }} /> : <Copy size={12} />}
                                            </button>
                                        )}
                                    </div>
                                ))}
                                {oauthEditing && (
                                    <button
                                        type="button"
                                        onClick={() => setOauthForm((p) => ({ ...p, redirectUris: [...p.redirectUris, ""] }))}
                                        className="flex items-center gap-1.5 text-xs font-medium"
                                        style={{ color: "var(--accent)" }}
                                    >
                                        <Plus size={12} /> Add redirect URI
                                    </button>
                                )}
                            </div>
                        </div>

                        <div>
                            <p className="text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>Allowed scopes</p>
                            {oauthEditing ? (
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5">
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
                            ) : (
                                <div className="flex flex-wrap gap-1.5">
                                    {client.allowedScopes.split(" ").map((s) => (
                                        <span key={s} className="badge badge-gray mono">{s}</span>
                                    ))}
                                </div>
                            )}
                        </div>

                        {!oauthEditing && (
                            <div className="grid grid-cols-2 gap-x-6">
                                <Row label="Grant types" value={client.grantTypes.map((g) => GRANT_TYPE_LABELS[g] ?? g).join(", ")} />
                                <Row label="Response types" value={client.responseTypes.map((r) => RESPONSE_TYPE_LABELS[r] ?? r).join(", ")} />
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
                        <EditLink editing={securityEditing} saving={securitySaving} onEdit={openSecurityEdit} onCancel={() => setSecurityEditing(false)} onSave={saveSecurityEdit} />
                    }
                >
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
                                    aria-label="Refresh token rotation"
                                    className="shrink-0 relative rounded-full transition-colors"
                                    style={{ width: 36, height: 20, background: securityForm.refreshRotationEnabled ? "var(--accent)" : "var(--border-strong)" }}
                                >
                                    <span className="absolute rounded-full transition-transform" style={{ width: 16, height: 16, top: 2, left: 2, background: "white", transform: securityForm.refreshRotationEnabled ? "translateX(16px)" : "translateX(0)" }} />
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div>
                            <Row
                                label="Access token lifetime"
                                value={client.accessTokenLifetimeSeconds ? formatDuration(client.accessTokenLifetimeSeconds) : "Platform default"}
                            />
                            <Row
                                label="Refresh token lifetime"
                                value={client.refreshTokenLifetimeSeconds ? formatDuration(client.refreshTokenLifetimeSeconds) : "Platform default"}
                            />
                            <Row
                                label="Refresh token rotation"
                                value={
                                    <span className={`badge ${client.refreshRotationEnabled ? "badge-green" : "badge-amber"}`}>
                                        {client.refreshRotationEnabled ? "Enabled" : "Disabled"}
                                    </span>
                                }
                            />
                            <Row label="PKCE" value={<span className={`badge ${client.pkceRequired ? "badge-green" : "badge-gray"}`}>{client.pkceRequired ? "Required" : "Not required"}</span>} />
                            <div className="flex items-center justify-between gap-3 py-2.5">
                                <span className="text-xs shrink-0" style={{ color: "var(--text-secondary)" }}>Token endpoint auth method</span>
                                <code className="mono text-xs text-right truncate" style={{ color: "var(--text-primary)" }}>
                                    {TOKEN_ENDPOINT_AUTH_METHOD_LABELS[client.tokenEndpointAuthMethod] ?? client.tokenEndpointAuthMethod}
                                </code>
                            </div>
                        </div>
                    )}
                </Section>

                {/* Advanced security — collapsed by default; both rows are placeholders for
                    capabilities that don't exist yet, so they shouldn't compete for attention
                    with real, actionable configuration above. */}
                <div className="card p-5">
                    <button
                        onClick={() => setAdvancedOpen((o) => !o)}
                        className="w-full flex items-center justify-between"
                        aria-expanded={advancedOpen}
                    >
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Advanced security</h2>
                        <ChevronDown size={14} style={{ color: "var(--text-tertiary)", transform: advancedOpen ? "rotate(180deg)" : undefined, transition: "transform 0.15s ease" }} />
                    </button>
                    {advancedOpen && (
                        <div className="mt-3">
                            <Row label={<span style={{ color: "var(--text-tertiary)" }}>DPoP</span>} value={<span className="badge badge-gray">Coming soon</span>} />
                            <Row label={<span style={{ color: "var(--text-tertiary)" }}>mTLS</span>} value={<span className="badge badge-gray">Coming soon</span>} />
                        </div>
                    )}
                </div>

                {/* Danger zone — same two actions as the overflow menu, but with the
                    consequences spelled out; contained in its own red-tinted card rather than
                    dominating the page. */}
                <Section title="Danger zone" tone="danger">
                    <div className="flex items-center justify-between gap-3 py-2.5" style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                        <div>
                            <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                                {client.enabled ? "Disable OAuth client" : "Enable OAuth client"}
                            </p>
                            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                {client.enabled
                                    ? "Temporarily prevents new authorization and token requests. This action can be reversed."
                                    : "Re-enables this client for new authorization and token requests."}
                            </p>
                        </div>
                        <button onClick={toggleEnabled} disabled={togglingEnabled} className={client.enabled ? "btn-danger" : "btn-primary"} style={{ flexShrink: 0 }}>
                            {togglingEnabled && <Loader2 size={12} className="animate-spin" />}
                            {client.enabled ? "Disable client" : "Enable client"}
                        </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-2.5">
                        <div>
                            <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete OAuth client</p>
                            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                Permanently deletes this OAuth client and its configuration. This action cannot be undone.
                            </p>
                        </div>
                        <button onClick={() => setDeleteConfirmOpen(true)} className="btn-danger" style={{ flexShrink: 0 }}>
                            <Trash2 size={13} />
                            Delete client
                        </button>
                    </div>
                </Section>
            </div>
        </div>
        </div>

        {/* Rotate secret confirmation */}
        {rotateConfirmOpen && (
            <Modal onClose={() => setRotateConfirmOpen(false)} maxWidth={420}>
                <div className="flex items-start gap-3 mb-4">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--warning-bg)" }}>
                        <ShieldAlert size={16} style={{ color: "var(--warning)" }} />
                    </div>
                    <div>
                        <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Rotate client secret?</h2>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            The current secret stops working immediately once you rotate — any server using it will
                            fail to authenticate until it&apos;s updated with the new one. This can&apos;t be undone.
                        </p>
                    </div>
                </div>
                <div className="flex justify-end gap-2">
                    <button onClick={() => setRotateConfirmOpen(false)} className="btn-secondary">Cancel</button>
                    <button onClick={rotateSecret} disabled={rotating} className="btn-danger">
                        {rotating && <Loader2 size={12} className="animate-spin" />}
                        Rotate secret
                    </button>
                </div>
            </Modal>
        )}

        {/* Delete confirmation — requires typing the client name, since this is irreversible */}
        {deleteConfirmOpen && (
            <Modal onClose={() => { setDeleteConfirmOpen(false); setDeleteConfirmName(""); }} maxWidth={440}>
                <div className="flex items-start gap-3 mb-4">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--danger-bg)" }}>
                        <Trash2 size={16} style={{ color: "var(--danger)" }} />
                    </div>
                    <div>
                        <h2 className="text-sm font-semibold mb-1" style={{ color: "var(--text-primary)" }}>Delete this OAuth client?</h2>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            This permanently deletes <strong>{client.name}</strong> and its configuration. There is no
                            retention window — this can&apos;t be undone.
                        </p>
                    </div>
                </div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>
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
                    <button onClick={() => { setDeleteConfirmOpen(false); setDeleteConfirmName(""); }} className="btn-secondary">Cancel</button>
                    <button onClick={deleteClient} disabled={deleting || deleteConfirmName !== client.name} className="btn-danger">
                        {deleting && <Loader2 size={12} className="animate-spin" />}
                        Delete permanently
                    </button>
                </div>
            </Modal>
        )}
        </AuthGuard>
    );
}

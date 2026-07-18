"use client"

import { useState, useEffect, useCallback } from "react"
import { useParams, useRouter } from "next/navigation"
import { Loader2, Trash2 } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { Skeleton } from "@/components/ui/skeleton"
import axios from "axios"

interface PermissionRole {
    id: string;
    name: string;
    isArchived: boolean;
}

interface PermissionDetail {
    id: string;
    key: string;
    resource: string;
    action: string;
    description: string | null;
    roles: PermissionRole[];
}

export default function PermissionDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string;
    const permissionId = params.permissionId as string;

    const [permission, setPermission] = useState<PermissionDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [editing, setEditing] = useState(false);
    const [descForm, setDescForm] = useState("");
    const [saving, setSaving] = useState(false);

    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const fetchPermission = useCallback(() => {
        return api.get<{ permission: PermissionDetail }>(`/applications/${applicationId}/permissions/${permissionId}`)
            .then((res) => setPermission(res.data.permission))
            .catch(() => setError("Permission not found"));
    }, [api, applicationId, permissionId]);

    useEffect(() => {
        if (!user) return;
        fetchPermission().finally(() => setLoading(false));
    }, [user, fetchPermission]);

    const openEdit = () => {
        setDescForm(permission?.description ?? "");
        setEditing(true);
    };

    const saveEdit = async () => {
        setSaving(true);
        setError("");
        try {
            await api.put(`/applications/${applicationId}/permissions/${permissionId}`, { description: descForm || undefined });
            await fetchPermission();
            setEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setSaving(false);
        }
    };

    const deletePermission = async () => {
        setDeleting(true);
        try {
            await api.delete(`/applications/${applicationId}/permissions/${permissionId}`);
            router.push(`/applications/${applicationId}/roles-permissions`);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to delete permission.");
                setDeleting(false);
                setConfirmDelete(false);
            }
        }
    };

    const inUse = (permission?.roles.length ?? 0) > 0;

    if (loading) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7 fade-up">
                    <Skeleton className="h-4 w-32 mb-2" />
                    <Skeleton className="h-3 w-44 mb-6" />
                    <div className="card p-5"><Skeleton className="h-9 w-full rounded-lg" /></div>
                </div>
            </AuthGuard>
        );
    }

    if (error && !permission) {
        return <AuthGuard><div className="flex-1 p-4 md:p-7"><div className="error-msg">{error}</div></div></AuthGuard>;
    }

    if (!permission) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="mb-7">
                <h1 className="text-base font-semibold mono" style={{ color: "var(--text-primary)" }}>{permission.key}</h1>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Permission</p>
            </div>

            {error && <div className="error-msg mb-4">{error}</div>}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3 space-y-4">

                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>General</h2>
                        {!editing ? (
                            <button onClick={openEdit} className="text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>Edit</button>
                        ) : (
                            <div className="flex gap-2">
                                <button onClick={() => setEditing(false)} className="text-xs px-3 py-1.5 rounded-lg" style={{ color: "var(--text-secondary)" }}>Cancel</button>
                                <button onClick={saveEdit} disabled={saving} className="btn-primary" style={{ padding: "6px 14px", fontSize: "12px" }}>
                                    {saving && <Loader2 size={11} className="animate-spin" />}
                                    Save
                                </button>
                            </div>
                        )}
                    </div>

                    <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Key</span>
                        <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>{permission.key}</code>
                    </div>
                    <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Resource</span>
                        <span className="badge badge-gray">{permission.resource}</span>
                    </div>
                    {editing ? (
                        <div className="py-2">
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Description</label>
                            <input type="text" className="input-base" value={descForm} onChange={(e) => setDescForm(e.target.value)} />
                        </div>
                    ) : (
                        <div className="flex items-center justify-between py-2">
                            <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Description</span>
                            <span className="text-xs" style={{ color: "var(--text-primary)" }}>{permission.description ?? "—"}</span>
                        </div>
                    )}
                </div>

                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>Roles using this permission</h2>
                    {permission.roles.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>Not attached to any role yet.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {permission.roles.map((r) => (
                                <button
                                    key={r.id}
                                    onClick={() => router.push(`/applications/${applicationId}/roles-permissions/roles/${r.id}`)}
                                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-left transition-colors"
                                    style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                                >
                                    <span className="text-xs" style={{ color: "var(--text-primary)" }}>{r.name}</span>
                                    {r.isArchived && <span className="badge badge-gray">Archived</span>}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
            </div>

            {/* Danger zone */}
            <div className="card p-5 mt-5" style={{ borderColor: "var(--danger-border)" }}>
                <h2 className="text-xs font-medium mb-3" style={{ color: "var(--danger)" }}>Danger zone</h2>
                <div className="pt-1">
                    {inUse ? (
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete Permission</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Still attached to {permission.roles.length} role(s) — remove it from those roles first.
                                </p>
                            </div>
                            <button disabled className="btn-danger" style={{ opacity: 0.5, cursor: "not-allowed" }}>
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                    ) : confirmDelete ? (
                        <div>
                            <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>This permanently deletes this permission. This can&apos;t be undone.</p>
                            <div className="flex gap-2">
                                <button onClick={deletePermission} disabled={deleting} className="btn-danger">
                                    {deleting && <Loader2 size={12} className="animate-spin" />}
                                    Yes, delete permanently
                                </button>
                                <button onClick={() => setConfirmDelete(false)} className="btn-secondary">Cancel</button>
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete Permission</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Permanently deletes this permission</p>
                            </div>
                            <button onClick={() => setConfirmDelete(true)} className="btn-danger">
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
        </AuthGuard>
    );
}

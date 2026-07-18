"use client"

import { useState, useEffect, useCallback } from "react"
import { useParams, useRouter } from "next/navigation"
import { Loader2, Trash2, X, Plus, ArchiveRestore, Archive } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { Modal } from "@/components/ui/modal"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { Skeleton } from "@/components/ui/skeleton"
import axios from "axios"

interface RolePermission {
    id: string;
    key: string;
    resource: string;
}

interface RoleDetail {
    id: string;
    name: string;
    description: string | null;
    isArchived: boolean;
    permissions: RolePermission[];
    directUserCount: number;
    groupCount: number;
}

interface PermissionOption {
    id: string;
    key: string;
}

export default function RoleDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string;
    const roleId = params.roleId as string;

    const [role, setRole] = useState<RoleDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [editing, setEditing] = useState(false);
    const [editForm, setEditForm] = useState({ name: "", description: "" });
    const [saving, setSaving] = useState(false);

    const [archiving, setArchiving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const [pickerOpen, setPickerOpen] = useState(false);
    const [availablePermissions, setAvailablePermissions] = useState<PermissionOption[]>([]);
    const [attaching, setAttaching] = useState<string | null>(null);
    const [detaching, setDetaching] = useState<string | null>(null);

    const fetchRole = useCallback(() => {
        return api.get<{ role: RoleDetail }>(`/applications/${applicationId}/roles/${roleId}`)
            .then((res) => setRole(res.data.role))
            .catch(() => setError("Role not found"));
    }, [api, applicationId, roleId]);

    useEffect(() => {
        if (!user) return;
        fetchRole().finally(() => setLoading(false));
    }, [user, fetchRole]);

    const openEdit = () => {
        setEditForm({ name: role?.name ?? "", description: role?.description ?? "" });
        setEditing(true);
    };

    const saveEdit = async () => {
        setSaving(true);
        setError("");
        try {
            await api.put(`/applications/${applicationId}/roles/${roleId}`, { name: editForm.name, description: editForm.description || null });
            await fetchRole();
            setEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setSaving(false);
        }
    };

    const toggleArchive = async () => {
        if (!role) return;
        setArchiving(true);
        try {
            await api.post(`/applications/${applicationId}/roles/${roleId}/${role.isArchived ? "unarchive" : "archive"}`);
            await fetchRole();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to update.");
        } finally {
            setArchiving(false);
        }
    };

    const deleteRole = async () => {
        setDeleting(true);
        try {
            await api.delete(`/applications/${applicationId}/roles/${roleId}`);
            router.push(`/applications/${applicationId}/roles-permissions`);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to delete role.");
                setDeleting(false);
                setConfirmDelete(false);
            }
        }
    };

    const openPicker = async () => {
        setPickerOpen(true);
        const res = await api.get<{ permissions: PermissionOption[] }>(`/applications/${applicationId}/permissions`, { params: { limit: 200 } });
        setAvailablePermissions(res.data.permissions);
    };

    const attachPermission = async (permissionId: string) => {
        setAttaching(permissionId);
        try {
            await api.post(`/applications/${applicationId}/roles/${roleId}/permissions/${permissionId}`);
            await fetchRole();
        } finally {
            setAttaching(null);
        }
    };

    const detachPermission = async (permissionId: string) => {
        setDetaching(permissionId);
        try {
            await api.delete(`/applications/${applicationId}/roles/${roleId}/permissions/${permissionId}`);
            await fetchRole();
        } finally {
            setDetaching(null);
        }
    };

    const inUse = (role?.directUserCount ?? 0) > 0 || (role?.groupCount ?? 0) > 0;
    const attachedIds = new Set((role?.permissions ?? []).map((p) => p.id));

    if (loading) {
        return (
            <AuthGuard>
                <div className="flex-1 p-4 md:p-7 fade-up">
                    <Skeleton className="h-4 w-32 mb-2" />
                    <Skeleton className="h-3 w-44 mb-6" />
                    <div className="space-y-4">
                        {[1, 2].map((i) => <div key={i} className="card p-5"><Skeleton className="h-9 w-full rounded-lg" /></div>)}
                    </div>
                </div>
            </AuthGuard>
        );
    }

    if (error && !role) {
        return <AuthGuard><div className="flex-1 p-4 md:p-7"><div className="error-msg">{error}</div></div></AuthGuard>;
    }

    if (!role) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="flex items-center justify-between mb-7">
                <div>
                    <h1 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>{role.name}</h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Role</p>
                </div>
                <span className={`badge ${role.isArchived ? "badge-gray" : "badge-green"}`}>{role.isArchived ? "Archived" : "Active"}</span>
            </div>

            {error && <div className="error-msg mb-4">{error}</div>}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3 space-y-4">

                {/* General */}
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
                    {editing ? (
                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Name</label>
                                <input type="text" className="input-base" value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} />
                            </div>
                            <div>
                                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Description</label>
                                <input type="text" className="input-base" value={editForm.description} onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))} />
                            </div>
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Name</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{role.name}</span>
                            </div>
                            <div className="flex items-center justify-between py-2">
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Description</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{role.description ?? "—"}</span>
                            </div>
                        </>
                    )}
                </div>

                {/* Permissions */}
                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Permissions</h2>
                        <button onClick={openPicker} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                            <Plus size={12} /> Attach
                        </button>
                    </div>

                    {role.permissions.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>No permissions attached yet.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {role.permissions.map((p) => (
                                <div key={p.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                    <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>{p.key}</code>
                                    <button onClick={() => detachPermission(p.id)} disabled={detaching === p.id} style={{ color: "var(--text-tertiary)" }}>
                                        {detaching === p.id ? <Loader2 size={12} className="animate-spin" /> : <X size={13} />}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <div className="lg:col-span-2 space-y-4">
                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>Assignments</h2>
                    <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Directly assigned users</span>
                        <span className="text-xs" style={{ color: "var(--text-primary)" }}>{role.directUserCount}</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Groups with this role</span>
                        <span className="text-xs" style={{ color: "var(--text-primary)" }}>{role.groupCount}</span>
                    </div>
                </div>
            </div>
            </div>

            {/* Danger zone */}
            <div className="card p-5 mt-5" style={{ borderColor: "var(--danger-border)" }}>
                <h2 className="text-xs font-medium mb-3" style={{ color: "var(--danger)" }}>Danger zone</h2>

                <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                    <div>
                        <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                            {role.isArchived ? "Unarchive role" : "Archive role"}
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            {role.isArchived
                                ? "Makes this role assignable again."
                                : "Hides this role from pickers — anyone who already has it keeps it."}
                        </p>
                    </div>
                    <button onClick={toggleArchive} disabled={archiving} className="btn-secondary">
                        {archiving ? <Loader2 size={12} className="animate-spin" /> : role.isArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                        {role.isArchived ? "Unarchive" : "Archive"}
                    </button>
                </div>

                <div className="pt-3">
                    {inUse ? (
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete Role</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Still assigned to {role.directUserCount > 0 ? `${role.directUserCount} user(s)` : ""}
                                    {role.directUserCount > 0 && role.groupCount > 0 ? " and " : ""}
                                    {role.groupCount > 0 ? `${role.groupCount} group(s)` : ""} — remove those assignments first.
                                </p>
                            </div>
                            <button disabled className="btn-danger" style={{ opacity: 0.5, cursor: "not-allowed" }}>
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                    ) : confirmDelete ? (
                        <div>
                            <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>This permanently deletes this role. This can&apos;t be undone.</p>
                            <div className="flex gap-2">
                                <button onClick={deleteRole} disabled={deleting} className="btn-danger">
                                    {deleting && <Loader2 size={12} className="animate-spin" />}
                                    Yes, delete permanently
                                </button>
                                <button onClick={() => setConfirmDelete(false)} className="btn-secondary">Cancel</button>
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete Role</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Permanently deletes this role</p>
                            </div>
                            <button onClick={() => setConfirmDelete(true)} className="btn-danger">
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Attach-permission picker */}
            {pickerOpen && (
                <Modal onClose={() => setPickerOpen(false)}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Attach permission</h2>
                        <button onClick={() => setPickerOpen(false)} style={{ color: "var(--text-tertiary)" }}><X size={16} /></button>
                    </div>
                    <div className="space-y-1.5 overflow-y-auto">
                        {availablePermissions.filter((p) => !attachedIds.has(p.id)).length === 0 ? (
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No more permissions to attach.</p>
                        ) : availablePermissions.filter((p) => !attachedIds.has(p.id)).map((p) => (
                            <button
                                key={p.id}
                                onClick={() => attachPermission(p.id)}
                                disabled={attaching === p.id}
                                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors"
                                style={{ border: "1px solid var(--border)" }}
                            >
                                <code className="mono text-xs" style={{ color: "var(--text-primary)" }}>{p.key}</code>
                                {attaching === p.id ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} style={{ color: "var(--text-tertiary)" }} />}
                            </button>
                        ))}
                    </div>
                </Modal>
            )}
        </div>
        </AuthGuard>
    );
}

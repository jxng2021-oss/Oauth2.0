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

interface GroupMember {
    id: string;
    email: string;
    username: string | null;
    givenName: string | null;
    familyName: string | null;
}

interface GroupRole {
    id: string;
    name: string;
    isArchived: boolean;
}

interface GroupDetail {
    id: string;
    name: string;
    description: string | null;
    isArchived: boolean;
    members: GroupMember[];
    roles: GroupRole[];
}

interface ConsentedUserOption {
    userId: string;
    name: string;
    email: string;
}

interface RoleOption {
    id: string;
    name: string;
}

function displayName(m: GroupMember): string {
    return [m.givenName, m.familyName].filter(Boolean).join(" ") || m.username || m.email;
}

export default function GroupDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string;
    const groupId = params.groupId as string;

    const [group, setGroup] = useState<GroupDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [editing, setEditing] = useState(false);
    const [editForm, setEditForm] = useState({ name: "", description: "" });
    const [saving, setSaving] = useState(false);

    const [archiving, setArchiving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const [memberPickerOpen, setMemberPickerOpen] = useState(false);
    const [availableUsers, setAvailableUsers] = useState<ConsentedUserOption[]>([]);
    const [addingMember, setAddingMember] = useState<string | null>(null);
    const [removingMember, setRemovingMember] = useState<string | null>(null);

    const [rolePickerOpen, setRolePickerOpen] = useState(false);
    const [availableRoles, setAvailableRoles] = useState<RoleOption[]>([]);
    const [attachingRole, setAttachingRole] = useState<string | null>(null);
    const [detachingRole, setDetachingRole] = useState<string | null>(null);

    const fetchGroup = useCallback(() => {
        return api.get<{ group: GroupDetail }>(`/applications/${applicationId}/groups/${groupId}`)
            .then((res) => setGroup(res.data.group))
            .catch(() => setError("Group not found"));
    }, [api, applicationId, groupId]);

    useEffect(() => {
        if (!user) return;
        fetchGroup().finally(() => setLoading(false));
    }, [user, fetchGroup]);

    const openEdit = () => {
        setEditForm({ name: group?.name ?? "", description: group?.description ?? "" });
        setEditing(true);
    };

    const saveEdit = async () => {
        setSaving(true);
        setError("");
        try {
            await api.put(`/applications/${applicationId}/groups/${groupId}`, { name: editForm.name, description: editForm.description || null });
            await fetchGroup();
            setEditing(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to save changes.");
        } finally {
            setSaving(false);
        }
    };

    const toggleArchive = async () => {
        if (!group) return;
        setArchiving(true);
        try {
            await api.post(`/applications/${applicationId}/groups/${groupId}/${group.isArchived ? "unarchive" : "archive"}`);
            await fetchGroup();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setError(err.response?.data?.message ?? "Failed to update.");
        } finally {
            setArchiving(false);
        }
    };

    const deleteGroup = async () => {
        setDeleting(true);
        try {
            await api.delete(`/applications/${applicationId}/groups/${groupId}`);
            router.push(`/applications/${applicationId}/groups`);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to delete group.");
                setDeleting(false);
                setConfirmDelete(false);
            }
        }
    };

    const openMemberPicker = async () => {
        setMemberPickerOpen(true);
        const res = await api.get<{ users: ConsentedUserOption[] }>(`/applications/${applicationId}/users`, { params: { limit: 200 } });
        setAvailableUsers(res.data.users);
    };

    const addMember = async (userId: string) => {
        setAddingMember(userId);
        try {
            await api.post(`/applications/${applicationId}/groups/${groupId}/members/${userId}`);
            await fetchGroup();
        } finally {
            setAddingMember(null);
        }
    };

    const removeMember = async (userId: string) => {
        setRemovingMember(userId);
        try {
            await api.delete(`/applications/${applicationId}/groups/${groupId}/members/${userId}`);
            await fetchGroup();
        } finally {
            setRemovingMember(null);
        }
    };

    const openRolePicker = async () => {
        setRolePickerOpen(true);
        const res = await api.get<{ roles: RoleOption[] }>(`/applications/${applicationId}/roles`, { params: { limit: 200 } });
        setAvailableRoles(res.data.roles);
    };

    const attachRole = async (roleId: string) => {
        setAttachingRole(roleId);
        try {
            await api.post(`/applications/${applicationId}/groups/${groupId}/roles/${roleId}`);
            await fetchGroup();
        } finally {
            setAttachingRole(null);
        }
    };

    const detachRole = async (roleId: string) => {
        setDetachingRole(roleId);
        try {
            await api.delete(`/applications/${applicationId}/groups/${groupId}/roles/${roleId}`);
            await fetchGroup();
        } finally {
            setDetachingRole(null);
        }
    };

    const inUse = (group?.members.length ?? 0) > 0 || (group?.roles.length ?? 0) > 0;
    const memberIds = new Set((group?.members ?? []).map((m) => m.id));
    const roleIds = new Set((group?.roles ?? []).map((r) => r.id));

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

    if (error && !group) {
        return <AuthGuard><div className="flex-1 p-4 md:p-7"><div className="error-msg">{error}</div></div></AuthGuard>;
    }

    if (!group) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="flex items-center justify-between mb-7">
                <div>
                    <h1 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>{group.name}</h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Group</p>
                </div>
                <span className={`badge ${group.isArchived ? "badge-gray" : "badge-green"}`}>{group.isArchived ? "Archived" : "Active"}</span>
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
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{group.name}</span>
                            </div>
                            <div className="flex items-center justify-between py-2">
                                <span className="text-xs" style={{ color: "var(--text-secondary)" }}>Description</span>
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{group.description ?? "—"}</span>
                            </div>
                        </>
                    )}
                </div>

                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Members</h2>
                        <button onClick={openMemberPicker} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                            <Plus size={12} /> Add
                        </button>
                    </div>
                    {group.members.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>No members yet.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {group.members.map((m) => (
                                <div key={m.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                    <button onClick={() => router.push(`/applications/${applicationId}/users/${m.id}`)} className="text-xs text-left" style={{ color: "var(--text-primary)" }}>
                                        {displayName(m)}
                                    </button>
                                    <button onClick={() => removeMember(m.id)} disabled={removingMember === m.id} style={{ color: "var(--text-tertiary)" }}>
                                        {removingMember === m.id ? <Loader2 size={12} className="animate-spin" /> : <X size={13} />}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <div className="lg:col-span-2 space-y-4">
                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Roles</h2>
                        <button onClick={openRolePicker} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                            <Plus size={12} /> Assign
                        </button>
                    </div>
                    {group.roles.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>No roles assigned yet.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {group.roles.map((r) => (
                                <div key={r.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                    <button onClick={() => router.push(`/applications/${applicationId}/roles-permissions/roles/${r.id}`)} className="text-xs text-left" style={{ color: "var(--text-primary)" }}>
                                        {r.name}
                                    </button>
                                    <button onClick={() => detachRole(r.id)} disabled={detachingRole === r.id} style={{ color: "var(--text-tertiary)" }}>
                                        {detachingRole === r.id ? <Loader2 size={12} className="animate-spin" /> : <X size={13} />}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
            </div>

            {/* Danger zone */}
            <div className="card p-5 mt-5" style={{ borderColor: "var(--danger-border)" }}>
                <h2 className="text-xs font-medium mb-3" style={{ color: "var(--danger)" }}>Danger zone</h2>

                <div className="flex items-center justify-between py-2" style={{ borderBottom: "1px solid var(--border)" }}>
                    <div>
                        <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                            {group.isArchived ? "Unarchive group" : "Archive group"}
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            {group.isArchived
                                ? "Makes this group assignable again."
                                : "Hides this group from pickers — members keep their inherited roles."}
                        </p>
                    </div>
                    <button onClick={toggleArchive} disabled={archiving} className="btn-secondary">
                        {archiving ? <Loader2 size={12} className="animate-spin" /> : group.isArchived ? <ArchiveRestore size={13} /> : <Archive size={13} />}
                        {group.isArchived ? "Unarchive" : "Archive"}
                    </button>
                </div>

                <div className="pt-3">
                    {inUse ? (
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete Group</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                                    Still has {group.members.length > 0 ? `${group.members.length} member(s)` : ""}
                                    {group.members.length > 0 && group.roles.length > 0 ? " and " : ""}
                                    {group.roles.length > 0 ? `${group.roles.length} role(s)` : ""} — remove them first.
                                </p>
                            </div>
                            <button disabled className="btn-danger" style={{ opacity: 0.5, cursor: "not-allowed" }}>
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                    ) : confirmDelete ? (
                        <div>
                            <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>This permanently deletes this group. This can&apos;t be undone.</p>
                            <div className="flex gap-2">
                                <button onClick={deleteGroup} disabled={deleting} className="btn-danger">
                                    {deleting && <Loader2 size={12} className="animate-spin" />}
                                    Yes, delete permanently
                                </button>
                                <button onClick={() => setConfirmDelete(false)} className="btn-secondary">Cancel</button>
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Delete Group</p>
                                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>Permanently deletes this group</p>
                            </div>
                            <button onClick={() => setConfirmDelete(true)} className="btn-danger">
                                <Trash2 size={13} /> Delete
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Member picker */}
            {memberPickerOpen && (
                <Modal onClose={() => setMemberPickerOpen(false)}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Add member</h2>
                        <button onClick={() => setMemberPickerOpen(false)} style={{ color: "var(--text-tertiary)" }}><X size={16} /></button>
                    </div>
                    <div className="space-y-1.5 overflow-y-auto">
                        {availableUsers.filter((u) => !memberIds.has(u.userId)).length === 0 ? (
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No more users to add.</p>
                        ) : availableUsers.filter((u) => !memberIds.has(u.userId)).map((u) => (
                            <button
                                key={u.userId}
                                onClick={() => addMember(u.userId)}
                                disabled={addingMember === u.userId}
                                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors"
                                style={{ border: "1px solid var(--border)" }}
                            >
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{u.name}</span>
                                {addingMember === u.userId ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} style={{ color: "var(--text-tertiary)" }} />}
                            </button>
                        ))}
                    </div>
                </Modal>
            )}

            {/* Role picker */}
            {rolePickerOpen && (
                <Modal onClose={() => setRolePickerOpen(false)}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Assign role</h2>
                        <button onClick={() => setRolePickerOpen(false)} style={{ color: "var(--text-tertiary)" }}><X size={16} /></button>
                    </div>
                    <div className="space-y-1.5 overflow-y-auto">
                        {availableRoles.filter((r) => !roleIds.has(r.id)).length === 0 ? (
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No more roles to assign.</p>
                        ) : availableRoles.filter((r) => !roleIds.has(r.id)).map((r) => (
                            <button
                                key={r.id}
                                onClick={() => attachRole(r.id)}
                                disabled={attachingRole === r.id}
                                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors"
                                style={{ border: "1px solid var(--border)" }}
                            >
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{r.name}</span>
                                {attachingRole === r.id ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} style={{ color: "var(--text-tertiary)" }} />}
                            </button>
                        ))}
                    </div>
                </Modal>
            )}
        </div>
        </AuthGuard>
    );
}

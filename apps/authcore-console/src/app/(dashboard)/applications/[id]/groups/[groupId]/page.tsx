"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2, Trash2, X, Plus, ArchiveRestore, Archive } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Section, Status, Field, ListRow, Hint, SkeletonList, FormField } from "@/components/ui/page";
import { PickerModal, DangerRow } from "@/components/ui/picker";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import axios from "axios";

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
        return api
            .get<{ group: GroupDetail }>(`/applications/${applicationId}/groups/${groupId}`)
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
            await api.put(`/applications/${applicationId}/groups/${groupId}`, {
                name: editForm.name,
                description: editForm.description || null,
            });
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
            await api.post(
                `/applications/${applicationId}/groups/${groupId}/${group.isArchived ? "unarchive" : "archive"}`
            );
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
        const res = await api.get<{ users: ConsentedUserOption[] }>(`/applications/${applicationId}/users`, {
            params: { limit: 200 },
        });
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
        const res = await api.get<{ roles: RoleOption[] }>(`/applications/${applicationId}/roles`, {
            params: { limit: 200 },
        });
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

    const base = `/applications/${applicationId}`;
    const back = { href: `${base}/groups`, label: "Groups" };

    if (loading) {
        return (
            <AuthGuard>
                <Page>
                    <SkeletonList rows={4} height={72} />
                </Page>
            </AuthGuard>
        );
    }

    if (error && !group) {
        return (
            <AuthGuard>
                <Page>
                    <PageHeader back={back} title="Group not found" />
                    <div className="error-msg">{error}</div>
                </Page>
            </AuthGuard>
        );
    }

    if (!group) return null;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    back={back}
                    eyebrow="Group"
                    title={group.name}
                    description={group.description ?? undefined}
                    actions={
                        <Status tone={group.isArchived ? "gray" : "lime"}>
                            {group.isArchived ? "Archived" : "Active"}
                        </Status>
                    }
                />

                {error && <div className="error-msg mb-4">{error}</div>}

                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 items-start">
                    <div className="space-y-4">
                        <Section
                            title="General"
                            actions={
                                !editing ? (
                                    <button type="button" onClick={openEdit} className="btn-secondary btn-sm">
                                        Edit
                                    </button>
                                ) : (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setEditing(false)}
                                            className="btn-ghost btn-sm"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            onClick={saveEdit}
                                            disabled={saving}
                                            className="btn-primary btn-sm"
                                        >
                                            {saving && <Loader2 size={12} className="animate-spin" />} Save
                                        </button>
                                    </>
                                )
                            }
                            bodyClassName={editing ? "p-5" : "px-5 py-1"}
                        >
                            {editing ? (
                                <div className="space-y-4">
                                    <FormField label="Name">
                                        <input
                                            type="text"
                                            className="input-base"
                                            value={editForm.name}
                                            onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                                        />
                                    </FormField>
                                    <FormField label="Description">
                                        <input
                                            type="text"
                                            className="input-base"
                                            value={editForm.description}
                                            onChange={(e) =>
                                                setEditForm((p) => ({ ...p, description: e.target.value }))
                                            }
                                        />
                                    </FormField>
                                </div>
                            ) : (
                                <>
                                    <Field label="Name">{group.name}</Field>
                                    <Field label="Description">
                                        {group.description ?? <span style={{ color: "var(--color-muted)" }}>—</span>}
                                    </Field>
                                    <Field label="Group ID">
                                        <code className="mono text-xs">{group.id}</code>
                                    </Field>
                                </>
                            )}
                        </Section>

                        <Section
                            title={
                                <>
                                    Members{" "}
                                    <span
                                        className="mono ml-1"
                                        style={{ color: "var(--color-muted-soft)", fontSize: 11 }}
                                    >
                                        {group.members.length}
                                    </span>
                                </>
                            }
                            actions={
                                <button type="button" onClick={openMemberPicker} className="btn-secondary btn-sm">
                                    <Plus size={13} /> Add
                                </button>
                            }
                        >
                            {group.members.length === 0 ? (
                                <Hint>No members yet.</Hint>
                            ) : (
                                <div className="space-y-1.5">
                                    {group.members.map((m) => (
                                        <ListRow
                                            key={m.id}
                                            onClick={() => router.push(`${base}/users/${m.id}`)}
                                            trailing={
                                                <button
                                                    type="button"
                                                    onClick={() => removeMember(m.id)}
                                                    disabled={removingMember === m.id}
                                                    className="btn-ghost btn-sm"
                                                    aria-label={`Remove ${displayName(m)}`}
                                                >
                                                    {removingMember === m.id ? (
                                                        <Loader2 size={13} className="animate-spin" />
                                                    ) : (
                                                        <X size={13} />
                                                    )}
                                                </button>
                                            }
                                        >
                                            <span className="flex items-center gap-2.5 min-w-0">
                                                <Avatar
                                                    initials={displayName(m)[0]?.toUpperCase() ?? "?"}
                                                    seed={m.id}
                                                    size={24}
                                                />
                                                <span className="truncate">{displayName(m)}</span>
                                                <span
                                                    className="text-xs truncate hidden sm:inline"
                                                    style={{ color: "var(--color-muted)" }}
                                                >
                                                    {m.email}
                                                </span>
                                            </span>
                                        </ListRow>
                                    ))}
                                </div>
                            )}
                        </Section>
                    </div>

                    <Section
                        title="Roles"
                        description="Every member inherits these."
                        actions={
                            <button type="button" onClick={openRolePicker} className="btn-secondary btn-sm">
                                <Plus size={13} /> Assign
                            </button>
                        }
                    >
                        {group.roles.length === 0 ? (
                            <Hint>No roles assigned yet.</Hint>
                        ) : (
                            <div className="space-y-1.5">
                                {group.roles.map((r) => (
                                    <ListRow
                                        key={r.id}
                                        onClick={() => router.push(`${base}/roles-permissions/roles/${r.id}`)}
                                        trailing={
                                            <>
                                                {r.isArchived && <Badge>Archived</Badge>}
                                                <button
                                                    type="button"
                                                    onClick={() => detachRole(r.id)}
                                                    disabled={detachingRole === r.id}
                                                    className="btn-ghost btn-sm"
                                                    aria-label={`Remove ${r.name}`}
                                                >
                                                    {detachingRole === r.id ? (
                                                        <Loader2 size={13} className="animate-spin" />
                                                    ) : (
                                                        <X size={13} />
                                                    )}
                                                </button>
                                            </>
                                        }
                                    >
                                        {r.name}
                                    </ListRow>
                                ))}
                            </div>
                        )}
                    </Section>
                </div>

                <Section danger title="Danger zone" className="mt-6" bodyClassName="px-5 py-1">
                    <DangerRow
                        title={group.isArchived ? "Unarchive group" : "Archive group"}
                        description={
                            group.isArchived
                                ? "Makes this group assignable again."
                                : "Hides this group from pickers. Members keep their inherited roles."
                        }
                        action={
                            <button
                                type="button"
                                onClick={toggleArchive}
                                disabled={archiving}
                                className="btn-secondary btn-sm"
                            >
                                {archiving ? (
                                    <Loader2 size={13} className="animate-spin" />
                                ) : group.isArchived ? (
                                    <ArchiveRestore size={13} />
                                ) : (
                                    <Archive size={13} />
                                )}
                                {group.isArchived ? "Unarchive" : "Archive"}
                            </button>
                        }
                    />
                    <DangerRow
                        last
                        title="Delete group"
                        description={
                            inUse
                                ? `Still has ${[group.members.length > 0 ? `${group.members.length} member(s)` : "", group.roles.length > 0 ? `${group.roles.length} role(s)` : ""].filter(Boolean).join(" and ")}. Remove them first.`
                                : confirmDelete
                                  ? "This permanently deletes the group and can't be undone."
                                  : "Permanently deletes this group."
                        }
                        action={
                            inUse ? (
                                <button type="button" disabled className="btn-danger btn-sm">
                                    <Trash2 size={13} /> Delete
                                </button>
                            ) : confirmDelete ? (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmDelete(false)}
                                        className="btn-ghost btn-sm"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        onClick={deleteGroup}
                                        disabled={deleting}
                                        className="btn-danger btn-sm"
                                    >
                                        {deleting && <Loader2 size={13} className="animate-spin" />} Delete permanently
                                    </button>
                                </>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => setConfirmDelete(true)}
                                    className="btn-danger btn-sm"
                                >
                                    <Trash2 size={13} /> Delete
                                </button>
                            )
                        }
                    />
                </Section>

                {memberPickerOpen && (
                    <PickerModal
                        title="Add member"
                        description="Only users who have authorised this application can be added."
                        items={availableUsers.filter((u) => !memberIds.has(u.userId))}
                        getKey={(u) => u.userId}
                        getLabel={(u) => u.name}
                        getSub={(u) => u.email}
                        busyKey={addingMember}
                        onPick={addMember}
                        onClose={() => setMemberPickerOpen(false)}
                        emptyText="No more users to add."
                    />
                )}

                {rolePickerOpen && (
                    <PickerModal
                        title="Assign role"
                        items={availableRoles.filter((r) => !roleIds.has(r.id))}
                        getKey={(r) => r.id}
                        getLabel={(r) => r.name}
                        busyKey={attachingRole}
                        onPick={attachRole}
                        onClose={() => setRolePickerOpen(false)}
                        emptyText="No more roles to assign."
                    />
                )}
            </Page>
        </AuthGuard>
    );
}

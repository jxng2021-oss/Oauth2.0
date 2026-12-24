"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2, Trash2, X, Plus, ArchiveRestore, Archive } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import {
    Page,
    PageHeader,
    Section,
    Status,
    Field,
    ListRow,
    Hint,
    SkeletonList,
    FormField,
    StatCard,
} from "@/components/ui/page";
import { PickerModal, DangerRow } from "@/components/ui/picker";
import axios from "axios";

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
        return api
            .get<{ role: RoleDetail }>(`/applications/${applicationId}/roles/${roleId}`)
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
            await api.put(`/applications/${applicationId}/roles/${roleId}`, {
                name: editForm.name,
                description: editForm.description || null,
            });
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
            await api.post(
                `/applications/${applicationId}/roles/${roleId}/${role.isArchived ? "unarchive" : "archive"}`
            );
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
        const res = await api.get<{ permissions: PermissionOption[] }>(`/applications/${applicationId}/permissions`, {
            params: { limit: 200 },
        });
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

    const base = `/applications/${applicationId}`;
    const back = { href: `${base}/roles-permissions`, label: "Roles & permissions" };

    if (loading) {
        return (
            <AuthGuard>
                <Page>
                    <SkeletonList rows={4} height={72} />
                </Page>
            </AuthGuard>
        );
    }

    if (error && !role) {
        return (
            <AuthGuard>
                <Page>
                    <PageHeader back={back} title="Role not found" />
                    <div className="error-msg">{error}</div>
                </Page>
            </AuthGuard>
        );
    }

    if (!role) return null;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    back={back}
                    eyebrow="Role"
                    title={role.name}
                    description={role.description ?? undefined}
                    actions={
                        <Status tone={role.isArchived ? "gray" : "lime"}>
                            {role.isArchived ? "Archived" : "Active"}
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
                                    <Field label="Name">{role.name}</Field>
                                    <Field label="Description">
                                        {role.description ?? <span style={{ color: "var(--color-muted)" }}>—</span>}
                                    </Field>
                                    <Field label="Role ID">
                                        <code className="mono text-xs">{role.id}</code>
                                    </Field>
                                </>
                            )}
                        </Section>

                        <Section
                            title={
                                <>
                                    Permissions{" "}
                                    <span
                                        className="mono ml-1"
                                        style={{ color: "var(--color-muted-soft)", fontSize: 11 }}
                                    >
                                        {role.permissions.length}
                                    </span>
                                </>
                            }
                            description="Anyone with this role gets all of these."
                            actions={
                                <button type="button" onClick={openPicker} className="btn-secondary btn-sm">
                                    <Plus size={13} /> Attach
                                </button>
                            }
                        >
                            {role.permissions.length === 0 ? (
                                <Hint>No permissions attached yet.</Hint>
                            ) : (
                                <div className="space-y-1.5">
                                    {role.permissions.map((p) => (
                                        <ListRow
                                            key={p.id}
                                            onClick={() => router.push(`${base}/roles-permissions/permissions/${p.id}`)}
                                            trailing={
                                                <button
                                                    type="button"
                                                    onClick={() => detachPermission(p.id)}
                                                    disabled={detaching === p.id}
                                                    className="btn-ghost btn-sm"
                                                    aria-label={`Detach ${p.key}`}
                                                >
                                                    {detaching === p.id ? (
                                                        <Loader2 size={13} className="animate-spin" />
                                                    ) : (
                                                        <X size={13} />
                                                    )}
                                                </button>
                                            }
                                        >
                                            <code className="mono text-[12.5px]">{p.key}</code>
                                        </ListRow>
                                    ))}
                                </div>
                            )}
                        </Section>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
                        <StatCard label="Direct users" value={role.directUserCount} hint="Assigned on the user" />
                        <StatCard label="Groups" value={role.groupCount} hint="Members inherit it" />
                    </div>
                </div>

                <Section danger title="Danger zone" className="mt-6" bodyClassName="px-5 py-1">
                    <DangerRow
                        title={role.isArchived ? "Unarchive role" : "Archive role"}
                        description={
                            role.isArchived
                                ? "Makes this role assignable again."
                                : "Hides this role from pickers. Anyone who already has it keeps it."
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
                                ) : role.isArchived ? (
                                    <ArchiveRestore size={13} />
                                ) : (
                                    <Archive size={13} />
                                )}
                                {role.isArchived ? "Unarchive" : "Archive"}
                            </button>
                        }
                    />
                    <DangerRow
                        last
                        title="Delete role"
                        description={
                            inUse
                                ? `Still assigned to ${[role.directUserCount > 0 ? `${role.directUserCount} user(s)` : "", role.groupCount > 0 ? `${role.groupCount} group(s)` : ""].filter(Boolean).join(" and ")}. Remove those assignments first.`
                                : confirmDelete
                                  ? "This permanently deletes the role and can't be undone."
                                  : "Permanently deletes this role."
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
                                        onClick={deleteRole}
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

                {pickerOpen && (
                    <PickerModal
                        title="Attach permission"
                        items={availablePermissions.filter((p) => !attachedIds.has(p.id))}
                        getKey={(p) => p.id}
                        getLabel={(p) => p.key}
                        busyKey={attaching}
                        onPick={attachPermission}
                        onClose={() => setPickerOpen(false)}
                        emptyText="No more permissions to attach."
                    />
                )}
            </Page>
        </AuthGuard>
    );
}

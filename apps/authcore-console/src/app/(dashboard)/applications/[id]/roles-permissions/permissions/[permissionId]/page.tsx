"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Section, Field, ListRow, Hint, SkeletonList, FormField } from "@/components/ui/page";
import { DangerRow } from "@/components/ui/picker";
import { Badge } from "@/components/ui/badge";
import axios from "axios";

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
        return api
            .get<{ permission: PermissionDetail }>(`/applications/${applicationId}/permissions/${permissionId}`)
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
            await api.put(`/applications/${applicationId}/permissions/${permissionId}`, {
                description: descForm || undefined,
            });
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

    const base = `/applications/${applicationId}`;
    const back = { href: `${base}/roles-permissions`, label: "Roles & permissions" };

    if (loading) {
        return (
            <AuthGuard>
                <Page>
                    <SkeletonList rows={3} height={72} />
                </Page>
            </AuthGuard>
        );
    }

    if (error && !permission) {
        return (
            <AuthGuard>
                <Page>
                    <PageHeader back={back} title="Permission not found" />
                    <div className="error-msg">{error}</div>
                </Page>
            </AuthGuard>
        );
    }

    if (!permission) return null;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    back={back}
                    eyebrow="Permission"
                    title={
                        <span className="mono" style={{ letterSpacing: "-0.01em" }}>
                            {permission.key}
                        </span>
                    }
                    description={permission.description ?? undefined}
                />

                {error && <div className="error-msg mb-4">{error}</div>}

                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 items-start">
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
                        bodyClassName="px-5 py-1"
                    >
                        <Field label="Key" hint="Permanent">
                            <code className="mono text-xs">{permission.key}</code>
                        </Field>
                        <Field label="Resource">
                            <Badge>{permission.resource}</Badge>
                        </Field>
                        <Field label="Action">
                            <Badge>{permission.action}</Badge>
                        </Field>
                        {editing ? (
                            <div className="py-3">
                                <FormField label="Description">
                                    <input
                                        type="text"
                                        autoFocus
                                        className="input-base"
                                        value={descForm}
                                        onChange={(e) => setDescForm(e.target.value)}
                                    />
                                </FormField>
                            </div>
                        ) : (
                            <Field label="Description">
                                {permission.description ?? <span style={{ color: "var(--color-muted)" }}>—</span>}
                            </Field>
                        )}
                    </Section>

                    <Section title="Used by roles">
                        {permission.roles.length === 0 ? (
                            <Hint>Not attached to any role yet.</Hint>
                        ) : (
                            <div className="space-y-1.5">
                                {permission.roles.map((r) => (
                                    <ListRow
                                        key={r.id}
                                        onClick={() => router.push(`${base}/roles-permissions/roles/${r.id}`)}
                                        trailing={r.isArchived ? <Badge>Archived</Badge> : undefined}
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
                        last
                        title="Delete permission"
                        description={
                            inUse
                                ? `Still attached to ${permission.roles.length} role(s). Remove it from those roles first.`
                                : confirmDelete
                                  ? "This permanently deletes the permission and can't be undone."
                                  : "Permanently deletes this permission."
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
                                        onClick={deletePermission}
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
            </Page>
        </AuthGuard>
    );
}

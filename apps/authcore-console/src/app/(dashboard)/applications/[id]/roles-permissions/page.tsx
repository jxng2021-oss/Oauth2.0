"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Plus, Search, ShieldCheck, KeyRound, Loader2 } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { Modal, ModalHeader, ModalActions } from "@/components/ui/modal";
import {
    Page,
    PageHeader,
    Section,
    EmptyState,
    TableCard,
    Status,
    SkeletonList,
    SearchInput,
    FormField,
    Tabs,
} from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { docs } from "@/lib/links";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";

interface RoleSummary {
    id: string;
    name: string;
    description: string | null;
    isArchived: boolean;
    permissionCount: number;
    directUserCount: number;
    groupCount: number;
}

interface PermissionSummary {
    id: string;
    key: string;
    resource: string;
    action: string;
    description: string | null;
    roleCount: number;
}

type Tab = "roles" | "permissions";

export default function RolesPermissionsPage() {
    const params = useParams();
    const router = useRouter();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [tab, setTab] = useState<Tab>("roles");

    const [roles, setRoles] = useState<RoleSummary[]>([]);
    const [permissions, setPermissions] = useState<PermissionSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");

    const [createOpen, setCreateOpen] = useState(false);
    const [createForm, setCreateForm] = useState({ name: "", key: "", description: "" });
    const [createSaving, setCreateSaving] = useState(false);
    const [createError, setCreateError] = useState("");

    const fetchRoles = useCallback(() => {
        return api
            .get<{ roles: RoleSummary[] }>(`/applications/${applicationId}/roles`, { params: { limit: 100 } })
            .then((res) => setRoles(res.data.roles));
    }, [api, applicationId]);

    const fetchPermissions = useCallback(() => {
        return api
            .get<{ permissions: PermissionSummary[] }>(`/applications/${applicationId}/permissions`, {
                params: { limit: 100 },
            })
            .then((res) => setPermissions(res.data.permissions));
    }, [api, applicationId]);

    useEffect(() => {
        if (!user) return;

        Promise.all([fetchRoles(), fetchPermissions()]).finally(() => setLoading(false));
    }, [user, fetchRoles, fetchPermissions]);

    const openCreate = () => {
        setCreateForm({ name: "", key: "", description: "" });
        setCreateError("");
        setCreateOpen(true);
    };

    const submitCreate = async () => {
        setCreateSaving(true);
        setCreateError("");
        try {
            if (tab === "roles") {
                await api.post(`/applications/${applicationId}/roles`, {
                    name: createForm.name,
                    description: createForm.description || undefined,
                });
                await fetchRoles();
            } else {
                await api.post(`/applications/${applicationId}/permissions`, {
                    key: createForm.key,
                    description: createForm.description || undefined,
                });
                await fetchPermissions();
            }
            setCreateOpen(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setCreateError(err.response?.data?.message ?? "Failed to create");
        } finally {
            setCreateSaving(false);
        }
    };

    const q = search.trim().toLowerCase();
    const filteredRoles = roles.filter((r) => !q || r.name.toLowerCase().includes(q));
    const filteredPermissions = permissions.filter((p) => !q || p.key.toLowerCase().includes(q));

    const isRoles = tab === "roles";
    const total = isRoles ? roles.length : permissions.length;
    const shown = isRoles ? filteredRoles.length : filteredPermissions.length;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="Roles & permissions"
                    description="Permissions name what can be done (users.read). Roles bundle permissions and are given to users directly or through groups, then show up in their access token."
                    actions={
                        <>
                            <a
                                href={docs("/guides/roles-permissions")}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-ghost"
                            >
                                Guide ↗
                            </a>
                            <button type="button" onClick={openCreate} className="btn-primary">
                                <Plus size={15} /> {isRoles ? "New role" : "New permission"}
                            </button>
                        </>
                    }
                />

                <Tabs
                    value={tab}
                    onChange={(v) => {
                        setTab(v);
                        setSearch("");
                    }}
                    tabs={[
                        {
                            id: "roles",
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <ShieldCheck size={13} /> Roles
                                </span>
                            ),
                            count: loading ? undefined : roles.length,
                        },
                        {
                            id: "permissions",
                            label: (
                                <span className="inline-flex items-center gap-1.5">
                                    <KeyRound size={13} /> Permissions
                                </span>
                            ),
                            count: loading ? undefined : permissions.length,
                        },
                    ]}
                />

                {loading ? (
                    <SkeletonList rows={3} height={52} />
                ) : total === 0 ? (
                    <Section>
                        {isRoles ? (
                            <EmptyState
                                icon={ShieldCheck}
                                title="No roles yet"
                                description="Create a role, attach permissions, then assign it to users or groups."
                                action={
                                    <button type="button" onClick={openCreate} className="btn-primary">
                                        <Plus size={15} /> New role
                                    </button>
                                }
                            />
                        ) : (
                            <EmptyState
                                icon={KeyRound}
                                title="No permissions yet"
                                description='Permissions look like "resource.action" (for example users.read) and get attached to roles.'
                                action={
                                    <button type="button" onClick={openCreate} className="btn-primary">
                                        <Plus size={15} /> New permission
                                    </button>
                                }
                            />
                        )}
                    </Section>
                ) : (
                    <TableCard
                        toolbar={
                            <SearchInput
                                value={search}
                                onChange={setSearch}
                                placeholder={isRoles ? "Search roles" : "Search permissions"}
                                className="w-full max-w-sm"
                            />
                        }
                        footer={`${shown} of ${total}`}
                    >
                        {shown === 0 ? (
                            <EmptyState compact icon={Search} title="Nothing matches that search" />
                        ) : isRoles ? (
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Role</th>
                                        <th>Permissions</th>
                                        <th>Users</th>
                                        <th>Groups</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredRoles.map((role) => (
                                        <tr
                                            key={role.id}
                                            onClick={() =>
                                                router.push(
                                                    `/applications/${applicationId}/roles-permissions/roles/${role.id}`
                                                )
                                            }
                                            className="cursor-pointer"
                                        >
                                            <td>
                                                <div style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                                                    {role.name}
                                                </div>
                                                {role.description && (
                                                    <div
                                                        className="text-xs mt-0.5 truncate max-w-md"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        {role.description}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="mono">{role.permissionCount}</td>
                                            <td className="mono">{role.directUserCount}</td>
                                            <td className="mono">{role.groupCount}</td>
                                            <td>
                                                <Status tone={role.isArchived ? "gray" : "lime"}>
                                                    {role.isArchived ? "Archived" : "Active"}
                                                </Status>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : (
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Key</th>
                                        <th>Resource</th>
                                        <th className="hidden md:table-cell">Description</th>
                                        <th>Used by</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredPermissions.map((p) => (
                                        <tr
                                            key={p.id}
                                            onClick={() =>
                                                router.push(
                                                    `/applications/${applicationId}/roles-permissions/permissions/${p.id}`
                                                )
                                            }
                                            className="cursor-pointer"
                                        >
                                            <td>
                                                <code
                                                    className="mono text-[12.5px]"
                                                    style={{ color: "var(--color-ink)" }}
                                                >
                                                    {p.key}
                                                </code>
                                            </td>
                                            <td>
                                                <Badge>{p.resource}</Badge>
                                            </td>
                                            <td
                                                className="hidden md:table-cell text-xs"
                                                style={{ color: "var(--color-muted)" }}
                                            >
                                                {p.description ?? "—"}
                                            </td>
                                            <td className="text-xs">
                                                {p.roleCount} role{p.roleCount === 1 ? "" : "s"}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </TableCard>
                )}

                {createOpen && (
                    <Modal onClose={() => setCreateOpen(false)}>
                        <ModalHeader
                            title={isRoles ? "New role" : "New permission"}
                            description={
                                isRoles
                                    ? "You can attach permissions after creating it."
                                    : "Attach it to roles once it exists."
                            }
                            onClose={() => setCreateOpen(false)}
                        />
                        {createError && <div className="error-msg mb-3">{createError}</div>}
                        <div className="space-y-4">
                            {isRoles ? (
                                <FormField label="Name">
                                    <input
                                        type="text"
                                        autoFocus
                                        className="input-base"
                                        placeholder="e.g. Editor"
                                        value={createForm.name}
                                        onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                                    />
                                </FormField>
                            ) : (
                                <FormField label="Key" hint='Lowercase "resource.action". It cannot be changed later.'>
                                    <input
                                        type="text"
                                        autoFocus
                                        className="input-base mono"
                                        placeholder="e.g. users.read"
                                        value={createForm.key}
                                        onChange={(e) => setCreateForm((p) => ({ ...p, key: e.target.value }))}
                                    />
                                </FormField>
                            )}
                            <FormField label="Description" hint="Optional">
                                <input
                                    type="text"
                                    className="input-base"
                                    value={createForm.description}
                                    onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))}
                                />
                            </FormField>
                        </div>
                        <ModalActions>
                            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={submitCreate}
                                disabled={createSaving || (isRoles ? !createForm.name.trim() : !createForm.key.trim())}
                                className="btn-primary"
                            >
                                {createSaving && <Loader2 size={13} className="animate-spin" />}
                                {isRoles ? "Create role" : "Create permission"}
                            </button>
                        </ModalActions>
                    </Modal>
                )}
            </Page>
        </AuthGuard>
    );
}

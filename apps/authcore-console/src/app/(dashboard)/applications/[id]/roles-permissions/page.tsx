"use client"

import { useState, useEffect, useCallback } from "react"
import { useParams, useRouter } from "next/navigation"
import { Plus, Search, ShieldCheck, KeyRound, X, Loader2 } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { Modal } from "@/components/ui/modal"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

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
        return api.get<{ roles: RoleSummary[] }>(`/applications/${applicationId}/roles`, { params: { limit: 100 } })
            .then((res) => setRoles(res.data.roles));
    }, [api, applicationId]);

    const fetchPermissions = useCallback(() => {
        return api.get<{ permissions: PermissionSummary[] }>(`/applications/${applicationId}/permissions`, { params: { limit: 100 } })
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
                await api.post(`/applications/${applicationId}/roles`, { name: createForm.name, description: createForm.description || undefined });
                await fetchRoles();
            } else {
                await api.post(`/applications/${applicationId}/permissions`, { key: createForm.key, description: createForm.description || undefined });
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

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                        Roles & Permissions
                    </h1>
                    <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                        Define roles and control what your application&apos;s users can access.
                    </p>
                </div>
                <button onClick={openCreate} className="btn-primary">
                    <Plus size={14} />
                    {tab === "roles" ? "Create Role" : "Create Permission"}
                </button>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-1 mb-4" style={{ borderBottom: "1px solid var(--border)" }}>
                {([
                    { key: "roles" as const, label: "Roles", icon: ShieldCheck },
                    { key: "permissions" as const, label: "Permissions", icon: KeyRound },
                ]).map(({ key, label, icon: Icon }) => (
                    <button
                        key={key}
                        onClick={() => setTab(key)}
                        className="flex items-center gap-1.5 text-xs font-medium px-3 py-2.5 transition-colors"
                        style={{
                            color: tab === key ? "var(--text-primary)" : "var(--text-tertiary)",
                            borderBottom: `2px solid ${tab === key ? "var(--accent)" : "transparent"}`,
                            marginBottom: -1,
                        }}
                    >
                        <Icon size={13} />
                        {label}
                    </button>
                ))}
            </div>

            {/* Search */}
            <div className="relative max-w-sm mb-4">
                <Search size={13} className="absolute top-1/2 -translate-y-1/2 left-2.5" style={{ color: "var(--text-tertiary)" }} />
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={tab === "roles" ? "Search roles" : "Search permissions"}
                    className="w-full text-xs pl-7 pr-3 py-2 rounded-lg outline-none"
                    style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
                />
            </div>

            {loading ? (
                <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-14 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                    ))}
                </div>
            ) : tab === "roles" ? (
                filteredRoles.length === 0 ? (
                    <div className="card p-14 text-center">
                        <ShieldCheck size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>No roles yet</p>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Create a role, attach permissions, then assign it to users or groups.</p>
                    </div>
                ) : (
                    <div className="card overflow-hidden">
                        <table className="w-full text-xs">
                            <thead>
                                <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Name</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Permissions</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Assigned users</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Groups</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredRoles.map((role) => (
                                    <tr
                                        key={role.id}
                                        onClick={() => router.push(`/applications/${applicationId}/roles-permissions/roles/${role.id}`)}
                                        className="cursor-pointer transition-colors"
                                        style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                        onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                                    >
                                        <td className="p-3 font-medium" style={{ color: "var(--text-primary)" }}>{role.name}</td>
                                        <td className="p-3" style={{ color: "var(--text-secondary)" }}>{role.permissionCount}</td>
                                        <td className="p-3" style={{ color: "var(--text-secondary)" }}>{role.directUserCount}</td>
                                        <td className="p-3" style={{ color: "var(--text-secondary)" }}>{role.groupCount}</td>
                                        <td className="p-3">
                                            <span className={`badge ${role.isArchived ? "badge-gray" : "badge-green"}`}>
                                                {role.isArchived ? "Archived" : "Active"}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            ) : (
                filteredPermissions.length === 0 ? (
                    <div className="card p-14 text-center">
                        <KeyRound size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>No permissions yet</p>
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Permissions look like &quot;resource.action&quot; (e.g. users.read) and get attached to roles.</p>
                    </div>
                ) : (
                    <div className="card overflow-hidden">
                        <table className="w-full text-xs">
                            <thead>
                                <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Key</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Resource</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Description</th>
                                    <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Used by</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredPermissions.map((p) => (
                                    <tr
                                        key={p.id}
                                        onClick={() => router.push(`/applications/${applicationId}/roles-permissions/permissions/${p.id}`)}
                                        className="cursor-pointer transition-colors"
                                        style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                        onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                                    >
                                        <td className="p-3 font-medium mono" style={{ color: "var(--text-primary)" }}>{p.key}</td>
                                        <td className="p-3"><span className="badge badge-gray">{p.resource}</span></td>
                                        <td className="p-3" style={{ color: "var(--text-secondary)" }}>{p.description ?? "—"}</td>
                                        <td className="p-3" style={{ color: "var(--text-secondary)" }}>{p.roleCount} role{p.roleCount === 1 ? "" : "s"}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )
            )}

            {/* Create modal */}
            {createOpen && (
                <Modal onClose={() => setCreateOpen(false)}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                            {tab === "roles" ? "Create Role" : "Create Permission"}
                        </h2>
                        <button onClick={() => setCreateOpen(false)} style={{ color: "var(--text-tertiary)" }}><X size={16} /></button>
                    </div>

                    {createError && <div className="error-msg mb-3">{createError}</div>}

                    <div className="space-y-3">
                        {tab === "roles" ? (
                            <div>
                                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Name</label>
                                <input type="text" className="input-base" placeholder="e.g. Editor" value={createForm.name} onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))} />
                            </div>
                        ) : (
                            <div>
                                <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Key</label>
                                <input type="text" className="input-base mono" placeholder="e.g. users.read" value={createForm.key} onChange={(e) => setCreateForm((p) => ({ ...p, key: e.target.value }))} />
                                <p className="text-xs mt-1" style={{ color: "var(--text-tertiary)" }}>Lowercase &quot;resource.action&quot; format, permanent once created.</p>
                            </div>
                        )}
                        <div>
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Description (optional)</label>
                            <input type="text" className="input-base" value={createForm.description} onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))} />
                        </div>
                    </div>

                    <div className="flex gap-2 mt-5">
                        <button onClick={() => setCreateOpen(false)} className="btn-secondary flex-1">Cancel</button>
                        <button
                            onClick={submitCreate}
                            disabled={createSaving || (tab === "roles" ? !createForm.name.trim() : !createForm.key.trim())}
                            className="btn-primary flex-1"
                        >
                            {createSaving && <Loader2 size={12} className="animate-spin" />}
                            Create
                        </button>
                    </div>
                </Modal>
            )}
        </div>
        </AuthGuard>
    );
}

"use client"

import { useState, useEffect, useCallback } from "react"
import { useParams, useRouter } from "next/navigation"
import { Loader2, X, Plus } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { Modal } from "@/components/ui/modal"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import { Skeleton } from "@/components/ui/skeleton"

interface UserSummary {
    consentId: string;
    userId: string;
    name: string;
    email: string;
    username: string | null;
    status: "active" | "suspended";
    providers: string[];
    mfaEnabled: boolean | null;
    passkeyEnabled: boolean | null;
    createdAt: string;
    scopes: string;
    expiresAt: string | null;
}

interface DirectRole {
    id: string;
    name: string;
    isArchived: boolean;
}

interface UserGroup {
    id: string;
    name: string;
    isArchived: boolean;
}

interface EffectiveRole {
    id: string;
    name: string;
    isArchived: boolean;
    source: "direct" | "group";
    groupId?: string;
    groupName?: string;
}

interface EffectiveAccess {
    roles: EffectiveRole[];
    permissions: string[];
}

interface UserDetail {
    user: UserSummary;
    directRoles: DirectRole[];
    groups: UserGroup[];
    effectiveAccess: EffectiveAccess;
}

interface RoleOption {
    id: string;
    name: string;
}

export default function ApplicationUserDetailPage() {

    const params = useParams();
    const router = useRouter();
    const api = useApi();
    const { user } = useAuth();

    const applicationId = params.id as string;
    const userId = params.userId as string;

    const [detail, setDetail] = useState<UserDetail | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const [rolePickerOpen, setRolePickerOpen] = useState(false);
    const [availableRoles, setAvailableRoles] = useState<RoleOption[]>([]);
    const [assigning, setAssigning] = useState<string | null>(null);
    const [removing, setRemoving] = useState<string | null>(null);

    const fetchDetail = useCallback(() => {
        return api.get<UserDetail>(`/applications/${applicationId}/users/${userId}`)
            .then((res) => setDetail(res.data))
            .catch(() => setError("User not found"));
    }, [api, applicationId, userId]);

    useEffect(() => {
        if (!user) return;
        fetchDetail().finally(() => setLoading(false));
    }, [user, fetchDetail]);

    const openRolePicker = async () => {
        setRolePickerOpen(true);
        const res = await api.get<{ roles: RoleOption[] }>(`/applications/${applicationId}/roles`, { params: { limit: 200 } });
        setAvailableRoles(res.data.roles);
    };

    const assignRole = async (roleId: string) => {
        setAssigning(roleId);
        try {
            await api.post(`/applications/${applicationId}/users/${userId}/roles/${roleId}`);
            await fetchDetail();
        } finally {
            setAssigning(null);
        }
    };

    const removeRole = async (roleId: string) => {
        setRemoving(roleId);
        try {
            await api.delete(`/applications/${applicationId}/users/${userId}/roles/${roleId}`);
            await fetchDetail();
        } finally {
            setRemoving(null);
        }
    };

    const directRoleIds = new Set((detail?.directRoles ?? []).map((r) => r.id));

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

    if (error && !detail) {
        return <AuthGuard><div className="flex-1 p-4 md:p-7"><div className="error-msg">{error}</div></div></AuthGuard>;
    }

    if (!detail) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="flex items-center justify-between mb-7">
                <div>
                    <h1 className="text-base font-semibold" style={{ color: "var(--text-primary)" }}>{detail.user.name}</h1>
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>{detail.user.email}</p>
                </div>
                <span className={`badge ${detail.user.status === "active" ? "badge-green" : "badge-amber"}`}>
                    {detail.user.status === "active" ? "Active" : "Suspended"}
                </span>
            </div>

            {error && <div className="error-msg mb-4">{error}</div>}

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3 space-y-4">

                <div className="card p-5">
                    <div className="flex items-center justify-between mb-3">
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Direct Roles</h2>
                        <button onClick={openRolePicker} className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg transition-colors" style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}>
                            <Plus size={12} /> Assign
                        </button>
                    </div>
                    {detail.directRoles.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>No roles directly assigned.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {detail.directRoles.map((r) => (
                                <div key={r.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                    <button onClick={() => router.push(`/applications/${applicationId}/roles-permissions/roles/${r.id}`)} className="text-xs text-left" style={{ color: "var(--text-primary)" }}>
                                        {r.name}
                                    </button>
                                    <button onClick={() => removeRole(r.id)} disabled={removing === r.id} style={{ color: "var(--text-tertiary)" }}>
                                        {removing === r.id ? <Loader2 size={12} className="animate-spin" /> : <X size={13} />}
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>Groups</h2>
                    {detail.groups.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>Not a member of any group.</p>
                    ) : (
                        <div className="space-y-1.5">
                            {detail.groups.map((g) => (
                                <button
                                    key={g.id}
                                    onClick={() => router.push(`/applications/${applicationId}/groups/${g.id}`)}
                                    className="w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-left transition-colors"
                                    style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}
                                >
                                    <span className="text-xs" style={{ color: "var(--text-primary)" }}>{g.name}</span>
                                    {g.isArchived && <span className="badge badge-gray">Archived</span>}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            <div className="lg:col-span-2 space-y-4">
                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-3" style={{ color: "var(--text-secondary)" }}>Effective Access</h2>
                    <p className="text-xs mb-3" style={{ color: "var(--text-tertiary)" }}>
                        The resolved set of roles and permissions this user actually has, and why.
                    </p>
                    {detail.effectiveAccess.roles.length === 0 ? (
                        <p className="text-xs py-2" style={{ color: "var(--text-tertiary)" }}>No effective roles.</p>
                    ) : (
                        <div className="space-y-1.5 mb-4">
                            {detail.effectiveAccess.roles.map((r) => (
                                <div key={r.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)" }}>
                                    <span className="text-xs" style={{ color: "var(--text-primary)" }}>{r.name}</span>
                                    <span className="badge badge-gray">
                                        {r.source === "direct" ? "Direct" : `via ${r.groupName}`}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}

                    <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Permissions</p>
                    {detail.effectiveAccess.permissions.length === 0 ? (
                        <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>None</p>
                    ) : (
                        <div className="flex flex-wrap gap-1">
                            {detail.effectiveAccess.permissions.map((p) => (
                                <code key={p} className="mono badge badge-gray" style={{ fontSize: 10 }}>{p}</code>
                            ))}
                        </div>
                    )}
                </div>
            </div>
            </div>

            {rolePickerOpen && (
                <Modal onClose={() => setRolePickerOpen(false)}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Assign role</h2>
                        <button onClick={() => setRolePickerOpen(false)} style={{ color: "var(--text-tertiary)" }}><X size={16} /></button>
                    </div>
                    <div className="space-y-1.5 overflow-y-auto">
                        {availableRoles.filter((r) => !directRoleIds.has(r.id)).length === 0 ? (
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No more roles to assign.</p>
                        ) : availableRoles.filter((r) => !directRoleIds.has(r.id)).map((r) => (
                            <button
                                key={r.id}
                                onClick={() => assignRole(r.id)}
                                disabled={assigning === r.id}
                                className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition-colors"
                                style={{ border: "1px solid var(--border)" }}
                            >
                                <span className="text-xs" style={{ color: "var(--text-primary)" }}>{r.name}</span>
                                {assigning === r.id ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} style={{ color: "var(--text-tertiary)" }} />}
                            </button>
                        ))}
                    </div>
                </Modal>
            )}
        </div>
        </AuthGuard>
    );
}

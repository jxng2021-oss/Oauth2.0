"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Loader2, X, Plus } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { Modal, ModalHeader } from "@/components/ui/modal";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Section, Status, Field, ListRow, Hint, SkeletonList } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { formatDate } from "@/lib/format";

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
        return api
            .get<UserDetail>(`/applications/${applicationId}/users/${userId}`)
            .then((res) => setDetail(res.data))
            .catch(() => setError("User not found"));
    }, [api, applicationId, userId]);

    useEffect(() => {
        if (!user) return;
        fetchDetail().finally(() => setLoading(false));
    }, [user, fetchDetail]);

    const openRolePicker = async () => {
        setRolePickerOpen(true);
        const res = await api.get<{ roles: RoleOption[] }>(`/applications/${applicationId}/roles`, {
            params: { limit: 200 },
        });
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

    const base = `/applications/${applicationId}`;
    const back = { href: `${base}/users`, label: "Users" };

    if (loading) {
        return (
            <AuthGuard>
                <Page>
                    <SkeletonList rows={4} height={72} />
                </Page>
            </AuthGuard>
        );
    }

    if (error && !detail) {
        return (
            <AuthGuard>
                <Page>
                    <PageHeader back={back} title="User not found" />
                    <div className="error-msg">{error}</div>
                </Page>
            </AuthGuard>
        );
    }

    if (!detail) return null;

    const u = detail.user;
    const assignable = availableRoles.filter((r) => !directRoleIds.has(r.id));
    const initials = (
        u.name
            .trim()
            .split(/\s+/)
            .map((p) => p[0])
            .slice(0, 2)
            .join("") ||
        u.email[0] ||
        "?"
    ).toUpperCase();

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    back={back}
                    title={
                        <span className="flex items-center gap-3.5">
                            <Avatar initials={initials} seed={u.userId} size={44} />
                            <span className="min-w-0">
                                <span className="block truncate">{u.name}</span>
                                <span
                                    className="block text-sm mt-1"
                                    style={{ color: "var(--color-muted)", fontWeight: 400, letterSpacing: 0 }}
                                >
                                    {u.email}
                                </span>
                            </span>
                        </span>
                    }
                    actions={
                        <Status tone={u.status === "active" ? "lime" : "red"}>
                            {u.status === "active" ? "Active" : "Suspended"}
                        </Status>
                    }
                />

                {error && <div className="error-msg mb-4">{error}</div>}

                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 items-start">
                    <div className="space-y-4">
                        <Section title="Profile" bodyClassName="px-5 py-1">
                            <Field label="User ID">
                                <code className="mono text-xs">{u.userId}</code>
                            </Field>
                            <Field label="Username">
                                {u.username ? `@${u.username}` : <span style={{ color: "var(--color-muted)" }}>—</span>}
                            </Field>
                            <Field label="Sign-in methods">
                                <div className="flex flex-wrap gap-1">
                                    {u.providers.length ? u.providers.map((p) => <Badge key={p}>{p}</Badge>) : "—"}
                                </div>
                            </Field>
                            <Field label="MFA">
                                {u.mfaEnabled === null ? "—" : u.mfaEnabled ? "Enabled" : "Not enabled"}
                            </Field>
                            <Field label="Passkey">
                                {u.passkeyEnabled === null ? "—" : u.passkeyEnabled ? "Set up" : "Not set up"}
                            </Field>
                            <Field label="Granted scopes">
                                <div className="flex flex-wrap gap-1">
                                    {u.scopes
                                        .split(/\s+/)
                                        .filter(Boolean)
                                        .map((s) => (
                                            <code key={s} className="badge badge-gray mono">
                                                {s}
                                            </code>
                                        ))}
                                </div>
                            </Field>
                            <Field label="Authorised">{formatDate(u.createdAt)}</Field>
                            {u.expiresAt && <Field label="Consent expires">{formatDate(u.expiresAt)}</Field>}
                        </Section>

                        <Section
                            title="Direct roles"
                            description="Roles given to this user specifically, not through a group."
                            actions={
                                <button type="button" onClick={openRolePicker} className="btn-secondary btn-sm">
                                    <Plus size={13} /> Assign
                                </button>
                            }
                        >
                            {detail.directRoles.length === 0 ? (
                                <Hint>No roles directly assigned.</Hint>
                            ) : (
                                <div className="space-y-1.5">
                                    {detail.directRoles.map((r) => (
                                        <ListRow
                                            key={r.id}
                                            onClick={() => router.push(`${base}/roles-permissions/roles/${r.id}`)}
                                            trailing={
                                                <>
                                                    {r.isArchived && <Badge>Archived</Badge>}
                                                    <button
                                                        type="button"
                                                        onClick={() => removeRole(r.id)}
                                                        disabled={removing === r.id}
                                                        className="btn-ghost btn-sm"
                                                        aria-label={`Remove ${r.name}`}
                                                    >
                                                        {removing === r.id ? (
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

                        <Section title="Groups">
                            {detail.groups.length === 0 ? (
                                <Hint>Not a member of any group.</Hint>
                            ) : (
                                <div className="space-y-1.5">
                                    {detail.groups.map((g) => (
                                        <ListRow
                                            key={g.id}
                                            onClick={() => router.push(`${base}/groups/${g.id}`)}
                                            trailing={g.isArchived ? <Badge>Archived</Badge> : undefined}
                                        >
                                            {g.name}
                                        </ListRow>
                                    ))}
                                </div>
                            )}
                        </Section>
                    </div>

                    <Section
                        title="Effective access"
                        description="What this user actually has, and where each role comes from. This is what goes into their access token."
                    >
                        {detail.effectiveAccess.roles.length === 0 ? (
                            <Hint>No effective roles.</Hint>
                        ) : (
                            <div className="space-y-1.5 mb-5">
                                {detail.effectiveAccess.roles.map((r) => (
                                    <ListRow
                                        key={`${r.id}-${r.groupId ?? "d"}`}
                                        trailing={
                                            <Badge tone={r.source === "direct" ? "lime" : "neutral"}>
                                                {r.source === "direct" ? "Direct" : `via ${r.groupName}`}
                                            </Badge>
                                        }
                                    >
                                        {r.name}
                                    </ListRow>
                                ))}
                            </div>
                        )}
                        <div className="eyebrow mb-2">Permissions</div>
                        {detail.effectiveAccess.permissions.length === 0 ? (
                            <Hint>None</Hint>
                        ) : (
                            <div className="flex flex-wrap gap-1">
                                {detail.effectiveAccess.permissions.map((p) => (
                                    <code key={p} className="badge badge-gray mono">
                                        {p}
                                    </code>
                                ))}
                            </div>
                        )}
                    </Section>
                </div>

                {rolePickerOpen && (
                    <Modal onClose={() => setRolePickerOpen(false)}>
                        <ModalHeader
                            title="Assign role"
                            description={`Give ${u.name} a role directly.`}
                            onClose={() => setRolePickerOpen(false)}
                        />
                        <div className="space-y-1.5 overflow-y-auto">
                            {assignable.length === 0 ? (
                                <Hint>No more roles to assign.</Hint>
                            ) : (
                                assignable.map((r) => (
                                    <button
                                        key={r.id}
                                        type="button"
                                        onClick={() => assignRole(r.id)}
                                        disabled={assigning === r.id}
                                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left transition-colors hover:bg-[var(--color-surface-soft)]"
                                        style={{ border: "1px solid var(--color-hairline)" }}
                                    >
                                        <span className="text-[13px]" style={{ color: "var(--color-ink)" }}>
                                            {r.name}
                                        </span>
                                        {assigning === r.id ? (
                                            <Loader2 size={13} className="animate-spin" />
                                        ) : (
                                            <Plus size={13} style={{ color: "var(--color-muted)" }} />
                                        )}
                                    </button>
                                ))
                            )}
                        </div>
                    </Modal>
                )}
            </Page>
        </AuthGuard>
    );
}

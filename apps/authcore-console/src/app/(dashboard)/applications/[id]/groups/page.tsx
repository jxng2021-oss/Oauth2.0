"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Plus, Search, Users2, Loader2 } from "lucide-react";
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
} from "@/components/ui/page";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";

interface GroupSummary {
    id: string;
    name: string;
    description: string | null;
    isArchived: boolean;
    memberCount: number;
    roleCount: number;
}

export default function GroupsPage() {
    const params = useParams();
    const router = useRouter();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [groups, setGroups] = useState<GroupSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");

    const [createOpen, setCreateOpen] = useState(false);
    const [createForm, setCreateForm] = useState({ name: "", description: "" });
    const [createSaving, setCreateSaving] = useState(false);
    const [createError, setCreateError] = useState("");

    const fetchGroups = useCallback(() => {
        return api
            .get<{ groups: GroupSummary[] }>(`/applications/${applicationId}/groups`, { params: { limit: 100 } })
            .then((res) => setGroups(res.data.groups));
    }, [api, applicationId]);

    useEffect(() => {
        if (!user) return;
        fetchGroups().finally(() => setLoading(false));
    }, [user, fetchGroups]);

    const openCreate = () => {
        setCreateForm({ name: "", description: "" });
        setCreateError("");
        setCreateOpen(true);
    };

    const submitCreate = async () => {
        setCreateSaving(true);
        setCreateError("");
        try {
            await api.post(`/applications/${applicationId}/groups`, {
                name: createForm.name,
                description: createForm.description || undefined,
            });
            await fetchGroups();
            setCreateOpen(false);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) setCreateError(err.response?.data?.message ?? "Failed to create group");
        } finally {
            setCreateSaving(false);
        }
    };

    const q = search.trim().toLowerCase();
    const filtered = groups.filter((g) => !q || g.name.toLowerCase().includes(q));

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="Groups"
                    description="Organise this application's users into groups and grant them roles together."
                    actions={
                        <button type="button" onClick={openCreate} className="btn-primary">
                            <Plus size={15} /> New group
                        </button>
                    }
                />

                {loading ? (
                    <SkeletonList rows={3} height={52} />
                ) : groups.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={Users2}
                            title="No groups yet"
                            description="Create a group, add members, then assign it roles. Every member inherits them."
                            action={
                                <button type="button" onClick={openCreate} className="btn-primary">
                                    <Plus size={15} /> New group
                                </button>
                            }
                        />
                    </Section>
                ) : (
                    <TableCard
                        toolbar={
                            <SearchInput
                                value={search}
                                onChange={setSearch}
                                placeholder="Search groups"
                                className="w-full max-w-sm"
                            />
                        }
                        footer={`${filtered.length} of ${groups.length} group${groups.length === 1 ? "" : "s"}`}
                    >
                        {filtered.length === 0 ? (
                            <EmptyState compact icon={Search} title="No matching groups" />
                        ) : (
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Name</th>
                                        <th>Members</th>
                                        <th>Roles</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.map((g) => (
                                        <tr
                                            key={g.id}
                                            onClick={() => router.push(`/applications/${applicationId}/groups/${g.id}`)}
                                            className="cursor-pointer"
                                        >
                                            <td>
                                                <div style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                                                    {g.name}
                                                </div>
                                                {g.description && (
                                                    <div
                                                        className="text-xs mt-0.5 truncate max-w-md"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        {g.description}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="mono">{g.memberCount}</td>
                                            <td className="mono">{g.roleCount}</td>
                                            <td>
                                                <Status tone={g.isArchived ? "gray" : "lime"}>
                                                    {g.isArchived ? "Archived" : "Active"}
                                                </Status>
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
                            title="New group"
                            description="Members of a group inherit every role assigned to it."
                            onClose={() => setCreateOpen(false)}
                        />
                        {createError && <div className="error-msg mb-3">{createError}</div>}
                        <div className="space-y-4">
                            <FormField label="Name">
                                <input
                                    type="text"
                                    autoFocus
                                    className="input-base"
                                    placeholder="e.g. Billing team"
                                    value={createForm.name}
                                    onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
                                />
                            </FormField>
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
                                disabled={createSaving || !createForm.name.trim()}
                                className="btn-primary"
                            >
                                {createSaving && <Loader2 size={13} className="animate-spin" />}
                                Create group
                            </button>
                        </ModalActions>
                    </Modal>
                )}
            </Page>
        </AuthGuard>
    );
}

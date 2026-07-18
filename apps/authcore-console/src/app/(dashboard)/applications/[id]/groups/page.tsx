"use client"

import { useState, useEffect, useCallback } from "react"
import { useParams, useRouter } from "next/navigation"
import { Plus, Search, Users2, X, Loader2 } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { Modal } from "@/components/ui/modal"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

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
        return api.get<{ groups: GroupSummary[] }>(`/applications/${applicationId}/groups`, { params: { limit: 100 } })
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
            await api.post(`/applications/${applicationId}/groups`, { name: createForm.name, description: createForm.description || undefined });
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
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="flex items-center justify-between mb-6">
                <div>
                    <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>Groups</h1>
                    <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                        Organize this application&apos;s users into groups and grant them roles together.
                    </p>
                </div>
                <button onClick={openCreate} className="btn-primary">
                    <Plus size={14} />
                    Create Group
                </button>
            </div>

            <div className="relative max-w-sm mb-4">
                <Search size={13} className="absolute top-1/2 -translate-y-1/2 left-2.5" style={{ color: "var(--text-tertiary)" }} />
                <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search groups"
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
            ) : filtered.length === 0 ? (
                <div className="card p-14 text-center">
                    <Users2 size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                    <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>No groups yet</p>
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Create a group, add members, then assign it roles.</p>
                </div>
            ) : (
                <div className="card overflow-hidden">
                    <table className="w-full text-xs">
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Name</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Members</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Roles</th>
                                <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((g) => (
                                <tr
                                    key={g.id}
                                    onClick={() => router.push(`/applications/${applicationId}/groups/${g.id}`)}
                                    className="cursor-pointer transition-colors"
                                    style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                                >
                                    <td className="p-3 font-medium" style={{ color: "var(--text-primary)" }}>{g.name}</td>
                                    <td className="p-3" style={{ color: "var(--text-secondary)" }}>{g.memberCount}</td>
                                    <td className="p-3" style={{ color: "var(--text-secondary)" }}>{g.roleCount}</td>
                                    <td className="p-3">
                                        <span className={`badge ${g.isArchived ? "badge-gray" : "badge-green"}`}>
                                            {g.isArchived ? "Archived" : "Active"}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {createOpen && (
                <Modal onClose={() => setCreateOpen(false)}>
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>Create Group</h2>
                        <button onClick={() => setCreateOpen(false)} style={{ color: "var(--text-tertiary)" }}><X size={16} /></button>
                    </div>

                    {createError && <div className="error-msg mb-3">{createError}</div>}

                    <div className="space-y-3">
                        <div>
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Name</label>
                            <input type="text" className="input-base" placeholder="e.g. Billing team" value={createForm.name} onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))} />
                        </div>
                        <div>
                            <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Description (optional)</label>
                            <input type="text" className="input-base" value={createForm.description} onChange={(e) => setCreateForm((p) => ({ ...p, description: e.target.value }))} />
                        </div>
                    </div>

                    <div className="flex gap-2 mt-5">
                        <button onClick={() => setCreateOpen(false)} className="btn-secondary flex-1">Cancel</button>
                        <button onClick={submitCreate} disabled={createSaving || !createForm.name.trim()} className="btn-primary flex-1">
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

"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { Users as UsersIcon, ShieldOff, ShieldCheck, Trash2, Search, SlidersHorizontal, X } from "lucide-react";
import {
    Page,
    PageHeader,
    Section,
    EmptyState,
    TableCard,
    Status,
    SkeletonList,
    SearchInput,
    StatCard,
} from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { timeAgo } from "@/lib/format";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";

interface ConsentedUser {
    consentId: string;
    userId: string;
    name: string;
    email: string;
    username: string | null;
    status: "active" | "suspended";
    providers: string[];
    roles: string[];
    mfaEnabled: boolean | null;
    passkeyEnabled: boolean | null;
    lastSignInAt: string | null;
    createdAt: string;
    scopes: string;
    expiresAt: string | null;
}

interface AppConfig {
    mfaEnabled: boolean;
    passkeySupported: boolean;
}

type PendingAction = "suspend" | "unsuspend" | "delete";
type DateRangeFilter = "any" | "never" | "7d" | "30d" | "90d";

const PROVIDER_LABELS: Record<string, string> = {
    email: "Email",
    username: "Username",
    google: "Google",
    github: "GitHub",
};

function withinRange(date: string | null, range: DateRangeFilter): boolean {
    if (range === "any") return true;
    if (range === "never") return date === null;
    if (date === null) return false;

    const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
    const cutoff = Date.now() - days * 86400000;
    return new Date(date).getTime() >= cutoff;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className="text-xs px-2.5 py-1 rounded-full capitalize transition-colors"
            style={{
                background: active ? "var(--brand-soft)" : "transparent",
                border: `1px solid ${active ? "var(--brand-border)" : "var(--color-hairline)"}`,
                color: active ? "var(--accent)" : "var(--color-body)",
            }}
        >
            {children}
        </button>
    );
}

function initialsOf(name: string, email: string) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const s = parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0]?.[0] ?? email[0] ?? "?");
    return s.toUpperCase();
}

export default function ApplicationUsersPage() {
    const params = useParams();
    const router = useRouter();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [users, setUsers] = useState<ConsentedUser[]>([]);
    const [appConfig, setAppConfig] = useState<AppConfig>({ mfaEnabled: false, passkeySupported: false });
    const [loading, setLoading] = useState(true);
    const [working, setWorking] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<{ userId: string; action: PendingAction } | null>(null);

    const [search, setSearch] = useState("");
    const [filtersOpen, setFiltersOpen] = useState(false);
    const filtersRef = useRef<HTMLDivElement>(null);

    const [statusFilter, setStatusFilter] = useState<Set<"active" | "suspended">>(new Set());
    const [mfaFilter, setMfaFilter] = useState<Set<"on" | "off">>(new Set());
    const [providerFilter, setProviderFilter] = useState<Set<string>>(new Set());
    const [lastSignInFilter, setLastSignInFilter] = useState<DateRangeFilter>("any");
    const [createdFilter, setCreatedFilter] = useState<DateRangeFilter>("any");

    const fetchUsers = () => {
        return api
            .get<{ appConfig: AppConfig; users: ConsentedUser[] }>(`/applications/${applicationId}/users`)
            .then((res) => {
                setUsers(res.data.users);
                setAppConfig(res.data.appConfig);
            });
    };

    useEffect(() => {
        if (!user) return;

        fetchUsers().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    // Close the filter panel on outside click
    useEffect(() => {
        if (!filtersOpen) return;
        const onClick = (e: MouseEvent) => {
            if (filtersRef.current && !filtersRef.current.contains(e.target as Node)) setFiltersOpen(false);
        };
        document.addEventListener("mousedown", onClick);
        return () => document.removeEventListener("mousedown", onClick);
    }, [filtersOpen]);

    const availableProviders = useMemo(() => {
        const set = new Set<string>();
        users.forEach((u) => u.providers.forEach((p) => set.add(p)));
        return Array.from(set);
    }, [users]);

    const activeFilterCount =
        statusFilter.size +
        mfaFilter.size +
        providerFilter.size +
        (lastSignInFilter !== "any" ? 1 : 0) +
        (createdFilter !== "any" ? 1 : 0);

    const clearFilters = () => {
        setStatusFilter(new Set());
        setMfaFilter(new Set());
        setProviderFilter(new Set());
        setLastSignInFilter("any");
        setCreatedFilter("any");
    };

    const toggleInSet = <T,>(set: Set<T>, value: T, setter: (s: Set<T>) => void) => {
        const next = new Set(set);
        if (next.has(value)) next.delete(value);
        else next.add(value);
        setter(next);
    };

    const filteredUsers = useMemo(() => {
        const q = search.trim().toLowerCase();

        return users.filter((u) => {
            if (
                q &&
                !(
                    u.name.toLowerCase().includes(q) ||
                    u.email.toLowerCase().includes(q) ||
                    (u.username ?? "").toLowerCase().includes(q)
                )
            ) {
                return false;
            }

            if (statusFilter.size > 0 && !statusFilter.has(u.status)) return false;

            if (appConfig.mfaEnabled && mfaFilter.size > 0) {
                const state = u.mfaEnabled ? "on" : "off";
                if (!mfaFilter.has(state)) return false;
            }

            if (providerFilter.size > 0 && !u.providers.some((p) => providerFilter.has(p))) return false;

            if (!withinRange(u.lastSignInAt, lastSignInFilter)) return false;
            if (!withinRange(u.createdAt, createdFilter)) return false;

            return true;
        });
    }, [users, search, statusFilter, mfaFilter, providerFilter, lastSignInFilter, createdFilter, appConfig.mfaEnabled]);

    const runAction = async (userId: string, action: PendingAction) => {
        setWorking(userId);

        try {
            if (action === "suspend") {
                await api.post(`/applications/${applicationId}/users/${userId}/suspend`);
            } else if (action === "unsuspend") {
                await api.post(`/applications/${applicationId}/users/${userId}/unsuspend`);
            } else {
                await api.delete(`/applications/${applicationId}/users/${userId}`);
            }
            await fetchUsers();
        } finally {
            setWorking(null);
            setConfirming(null);
        }
    };

    const suspendedCount = users.filter((u) => u.status === "suspended").length;
    const activeRecently = users.filter((u) => withinRange(u.lastSignInAt, "7d")).length;
    const mfaCount = users.filter((u) => u.mfaEnabled).length;

    const filterPanel = (
        <div className="relative" ref={filtersRef}>
            <button
                type="button"
                onClick={() => setFiltersOpen((o) => !o)}
                className="btn-secondary btn-sm"
                aria-expanded={filtersOpen}
            >
                <SlidersHorizontal size={13} />
                Filters
                {activeFilterCount > 0 && (
                    <span
                        className="flex items-center justify-center rounded-full mono"
                        style={{
                            minWidth: 16,
                            height: 16,
                            padding: "0 4px",
                            fontSize: 10,
                            background: "var(--brand)",
                            color: "var(--brand-ink)",
                        }}
                    >
                        {activeFilterCount}
                    </span>
                )}
            </button>

            {filtersOpen && (
                <div
                    className="glass-card absolute right-0 mt-2 p-4 z-20 animate-fade-up"
                    style={{ width: 300, borderRadius: 12 }}
                >
                    <div className="flex items-center justify-between mb-4">
                        <span className="text-[13px]" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                            Filters
                        </span>
                        {activeFilterCount > 0 && (
                            <button
                                type="button"
                                onClick={clearFilters}
                                className="text-xs hover:text-[var(--color-ink)]"
                                style={{ color: "var(--color-muted)" }}
                            >
                                Clear all
                            </button>
                        )}
                    </div>
                    <div className="space-y-4">
                        <div>
                            <div className="eyebrow mb-2" style={{ fontSize: 10 }}>
                                Status
                            </div>
                            <div className="flex gap-1.5">
                                {(["active", "suspended"] as const).map((s) => (
                                    <Chip
                                        key={s}
                                        active={statusFilter.has(s)}
                                        onClick={() => toggleInSet(statusFilter, s, setStatusFilter)}
                                    >
                                        {s}
                                    </Chip>
                                ))}
                            </div>
                        </div>
                        {/* MFA — only meaningful if the developer has enabled it for this app */}
                        {appConfig.mfaEnabled && (
                            <div>
                                <div className="eyebrow mb-2" style={{ fontSize: 10 }}>
                                    MFA
                                </div>
                                <div className="flex gap-1.5">
                                    {(["on", "off"] as const).map((s) => (
                                        <Chip
                                            key={s}
                                            active={mfaFilter.has(s)}
                                            onClick={() => toggleInSet(mfaFilter, s, setMfaFilter)}
                                        >
                                            {s === "on" ? "Enabled" : "Disabled"}
                                        </Chip>
                                    ))}
                                </div>
                            </div>
                        )}
                        {availableProviders.length > 0 && (
                            <div>
                                <div className="eyebrow mb-2" style={{ fontSize: 10 }}>
                                    Sign-in method
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                    {availableProviders.map((p) => (
                                        <Chip
                                            key={p}
                                            active={providerFilter.has(p)}
                                            onClick={() => toggleInSet(providerFilter, p, setProviderFilter)}
                                        >
                                            {PROVIDER_LABELS[p] ?? p}
                                        </Chip>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                            <label className="block">
                                <span className="eyebrow block mb-2" style={{ fontSize: 10 }}>
                                    Last sign-in
                                </span>
                                <select
                                    value={lastSignInFilter}
                                    onChange={(e) => setLastSignInFilter(e.target.value as DateRangeFilter)}
                                    className="select-base w-full"
                                >
                                    <option value="any">Any time</option>
                                    <option value="7d">Last 7 days</option>
                                    <option value="30d">Last 30 days</option>
                                    <option value="90d">Last 90 days</option>
                                    <option value="never">Never</option>
                                </select>
                            </label>
                            <label className="block">
                                <span className="eyebrow block mb-2" style={{ fontSize: 10 }}>
                                    Created
                                </span>
                                <select
                                    value={createdFilter}
                                    onChange={(e) => setCreatedFilter(e.target.value as DateRangeFilter)}
                                    className="select-base w-full"
                                >
                                    <option value="any">Any time</option>
                                    <option value="7d">Last 7 days</option>
                                    <option value="30d">Last 30 days</option>
                                    <option value="90d">Last 90 days</option>
                                </select>
                            </label>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );

    return (
        <AuthGuard>
            <Page width="wide">
                <PageHeader
                    title="Users"
                    description="People who have authorised this application and can sign in through it."
                />

                {loading ? (
                    <SkeletonList rows={5} height={52} />
                ) : users.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={UsersIcon}
                            title="No users yet"
                            description="Once someone signs in and authorises this application, they'll show up here."
                        />
                    </Section>
                ) : (
                    <>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
                            <StatCard label="Total users" value={users.length} />
                            <StatCard label="Active · 7d" value={activeRecently} />
                            <StatCard label="Suspended" value={suspendedCount} />
                            <StatCard
                                label="MFA enrolled"
                                value={appConfig.mfaEnabled ? mfaCount : "—"}
                                hint={appConfig.mfaEnabled ? undefined : "MFA is off"}
                            />
                        </div>

                        <TableCard
                            toolbar={
                                <>
                                    <SearchInput
                                        value={search}
                                        onChange={setSearch}
                                        placeholder="Search name, email or username"
                                        className="flex-1 max-w-sm"
                                    />
                                    <div className="flex-1" />
                                    {filterPanel}
                                </>
                            }
                            footer={`${filteredUsers.length} of ${users.length} user${users.length === 1 ? "" : "s"}`}
                        >
                            {filteredUsers.length === 0 ? (
                                <EmptyState
                                    compact
                                    icon={Search}
                                    title="No users match these filters"
                                    action={
                                        activeFilterCount > 0 ? (
                                            <button
                                                type="button"
                                                onClick={clearFilters}
                                                className="btn-secondary btn-sm"
                                            >
                                                Clear filters
                                            </button>
                                        ) : undefined
                                    }
                                />
                            ) : (
                                <table className="data-table">
                                    <thead>
                                        <tr>
                                            <th>User</th>
                                            <th>Status</th>
                                            <th className="hidden md:table-cell">Sign-in methods</th>
                                            <th className="hidden lg:table-cell">Roles</th>
                                            {appConfig.mfaEnabled && <th className="hidden lg:table-cell">MFA</th>}
                                            {appConfig.passkeySupported && (
                                                <th className="hidden xl:table-cell">Passkey</th>
                                            )}
                                            <th>Last sign-in</th>
                                            <th />
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredUsers.map((row) => (
                                            <tr
                                                key={row.consentId}
                                                onClick={() =>
                                                    router.push(`/applications/${applicationId}/users/${row.userId}`)
                                                }
                                                className="cursor-pointer"
                                            >
                                                <td>
                                                    <div className="flex items-center gap-3 min-w-0">
                                                        <Avatar
                                                            initials={initialsOf(row.name, row.email)}
                                                            seed={row.userId}
                                                            size={30}
                                                        />
                                                        <div className="min-w-0">
                                                            <div
                                                                className="truncate"
                                                                style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                                            >
                                                                {row.name}
                                                            </div>
                                                            <div
                                                                className="text-xs truncate"
                                                                style={{ color: "var(--color-muted)" }}
                                                            >
                                                                {row.email}
                                                                {row.username ? ` · @${row.username}` : ""}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>
                                                    <Status tone={row.status === "suspended" ? "red" : "lime"}>
                                                        {row.status === "suspended" ? "Suspended" : "Active"}
                                                    </Status>
                                                </td>
                                                <td className="hidden md:table-cell">
                                                    <div className="flex flex-wrap gap-1 max-w-[180px]">
                                                        {row.providers.length === 0 ? (
                                                            <span style={{ color: "var(--color-muted-soft)" }}>—</span>
                                                        ) : (
                                                            row.providers.map((p) => (
                                                                <Badge key={p}>{PROVIDER_LABELS[p] ?? p}</Badge>
                                                            ))
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="hidden lg:table-cell">
                                                    <div className="flex flex-wrap gap-1 max-w-[180px]">
                                                        {row.roles.length === 0 ? (
                                                            <span style={{ color: "var(--color-muted-soft)" }}>—</span>
                                                        ) : (
                                                            row.roles.map((r) => (
                                                                <Badge key={r} tone="purple">
                                                                    {r}
                                                                </Badge>
                                                            ))
                                                        )}
                                                    </div>
                                                </td>
                                                {appConfig.mfaEnabled && (
                                                    <td className="hidden lg:table-cell">
                                                        <Status tone={row.mfaEnabled ? "green" : "gray"}>
                                                            {row.mfaEnabled ? "On" : "Off"}
                                                        </Status>
                                                    </td>
                                                )}
                                                {appConfig.passkeySupported && (
                                                    <td
                                                        className="hidden xl:table-cell text-xs"
                                                        style={{ color: "var(--color-muted)" }}
                                                    >
                                                        {row.passkeyEnabled ? "Set up" : "Not set up"}
                                                    </td>
                                                )}
                                                <td className="text-xs whitespace-nowrap">
                                                    {row.lastSignInAt ? (
                                                        timeAgo(row.lastSignInAt)
                                                    ) : (
                                                        <span style={{ color: "var(--color-muted-soft)" }}>Never</span>
                                                    )}
                                                </td>
                                                <td className="text-right" onClick={(e) => e.stopPropagation()}>
                                                    {confirming?.userId === row.userId ? (
                                                        <div className="flex items-center justify-end gap-1.5">
                                                            <span
                                                                className="text-xs whitespace-nowrap"
                                                                style={{ color: "var(--color-body)" }}
                                                            >
                                                                {confirming.action === "delete"
                                                                    ? "Delete?"
                                                                    : confirming.action === "suspend"
                                                                      ? "Suspend?"
                                                                      : "Unsuspend?"}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() => runAction(row.userId, confirming.action)}
                                                                disabled={working === row.userId}
                                                                className={
                                                                    confirming.action === "unsuspend"
                                                                        ? "btn-primary btn-sm"
                                                                        : "btn-danger btn-sm"
                                                                }
                                                            >
                                                                {working === row.userId ? "Working…" : "Confirm"}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setConfirming(null)}
                                                                className="btn-ghost btn-sm"
                                                                aria-label="Cancel"
                                                            >
                                                                <X size={13} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center justify-end gap-1">
                                                            {row.status === "active" ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setConfirming({
                                                                            userId: row.userId,
                                                                            action: "suspend",
                                                                        })
                                                                    }
                                                                    className="btn-ghost btn-sm"
                                                                    title="Suspend"
                                                                >
                                                                    <ShieldOff size={13} />{" "}
                                                                    <span className="hidden xl:inline">Suspend</span>
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() =>
                                                                        setConfirming({
                                                                            userId: row.userId,
                                                                            action: "unsuspend",
                                                                        })
                                                                    }
                                                                    className="btn-ghost btn-sm"
                                                                    title="Unsuspend"
                                                                >
                                                                    <ShieldCheck size={13} />{" "}
                                                                    <span className="hidden xl:inline">Unsuspend</span>
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setConfirming({
                                                                        userId: row.userId,
                                                                        action: "delete",
                                                                    })
                                                                }
                                                                className="btn-ghost btn-sm hover:text-[var(--color-error-text)]"
                                                                title="Delete"
                                                                aria-label="Delete user"
                                                            >
                                                                <Trash2 size={13} />
                                                            </button>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </TableCard>
                    </>
                )}
            </Page>
        </AuthGuard>
    );
}

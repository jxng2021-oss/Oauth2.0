"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import { useParams, useRouter } from "next/navigation"
import { Users as UsersIcon, ShieldOff, ShieldCheck, Trash2, Search, SlidersHorizontal, X } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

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

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function withinRange(date: string | null, range: DateRangeFilter): boolean {
    if (range === "any") return true;
    if (range === "never") return date === null;
    if (date === null) return false;

    const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
    const cutoff = Date.now() - days * 86400000;
    return new Date(date).getTime() >= cutoff;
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
        return api.get<{ appConfig: AppConfig; users: ConsentedUser[] }>(`/applications/${applicationId}/users`).then((res) => {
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
        statusFilter.size + mfaFilter.size + providerFilter.size +
        (lastSignInFilter !== "any" ? 1 : 0) + (createdFilter !== "any" ? 1 : 0);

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

            if (q && !(u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.username ?? "").toLowerCase().includes(q))) {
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

    const columnCount = 6 + (appConfig.mfaEnabled ? 1 : 0) + (appConfig.passkeySupported ? 1 : 0);

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-5">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Users
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                End users who have authorized this application and can currently sign in through it.
                </p>
            </div>

            {/* Search + filter bar */}
            <div className="flex items-center gap-2 mb-4">
                <div className="relative flex-1 max-w-sm">
                    <Search size={13} className="absolute top-1/2 -translate-y-1/2 left-2.5" style={{ color: "var(--text-tertiary)" }} />
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search by name, email, or username"
                        className="w-full text-xs pl-7 pr-3 py-2 rounded-lg outline-none"
                        style={{ background: "var(--color-surface-card)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
                    />
                </div>

                <div className="relative" ref={filtersRef}>
                    <button
                        onClick={() => setFiltersOpen((o) => !o)}
                        className="relative flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg transition-colors"
                        style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                    >
                        <SlidersHorizontal size={12} />
                        Filter
                        {activeFilterCount > 0 && (
                            <span
                                className="flex items-center justify-center rounded-full text-[10px] font-semibold"
                                style={{ width: 15, height: 15, background: "var(--accent)", color: "white" }}
                            >
                                {activeFilterCount}
                            </span>
                        )}
                    </button>

                    {filtersOpen && (
                        <div
                            className="absolute right-0 mt-2 rounded-xl p-4 z-10"
                            style={{ width: 280, background: "var(--color-surface-card)", border: "1px solid var(--border)", boxShadow: "var(--shadow-lg, 0 8px 24px rgba(0,0,0,0.12))" }}
                        >
                            <div className="flex items-center justify-between mb-3">
                                <p className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>Filters</p>
                                {activeFilterCount > 0 && (
                                    <button onClick={clearFilters} className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                        Clear all
                                    </button>
                                )}
                            </div>

                            <div className="space-y-4">
                                {/* Status */}
                                <div>
                                    <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Status</p>
                                    <div className="flex gap-1.5">
                                        {(["active", "suspended"] as const).map((s) => (
                                            <button
                                                key={s}
                                                onClick={() => toggleInSet(statusFilter, s, setStatusFilter)}
                                                className="text-xs px-2.5 py-1 rounded-full capitalize transition-colors"
                                                style={{
                                                    border: `1px solid ${statusFilter.has(s) ? "var(--accent)" : "var(--border)"}`,
                                                    color: statusFilter.has(s) ? "var(--accent)" : "var(--text-secondary)",
                                                }}
                                            >
                                                {s}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* MFA — only meaningful if the developer has enabled it for this app */}
                                {appConfig.mfaEnabled && (
                                    <div>
                                        <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>MFA</p>
                                        <div className="flex gap-1.5">
                                            {(["on", "off"] as const).map((s) => (
                                                <button
                                                    key={s}
                                                    onClick={() => toggleInSet(mfaFilter, s, setMfaFilter)}
                                                    className="text-xs px-2.5 py-1 rounded-full transition-colors"
                                                    style={{
                                                        border: `1px solid ${mfaFilter.has(s) ? "var(--accent)" : "var(--border)"}`,
                                                        color: mfaFilter.has(s) ? "var(--accent)" : "var(--text-secondary)",
                                                    }}
                                                >
                                                    {s === "on" ? "Enabled" : "Disabled"}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Providers */}
                                {availableProviders.length > 0 && (
                                    <div>
                                        <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Provider(s)</p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {availableProviders.map((p) => (
                                                <button
                                                    key={p}
                                                    onClick={() => toggleInSet(providerFilter, p, setProviderFilter)}
                                                    className="text-xs px-2.5 py-1 rounded-full transition-colors"
                                                    style={{
                                                        border: `1px solid ${providerFilter.has(p) ? "var(--accent)" : "var(--border)"}`,
                                                        color: providerFilter.has(p) ? "var(--accent)" : "var(--text-secondary)",
                                                    }}
                                                >
                                                    {PROVIDER_LABELS[p] ?? p}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Last sign-in */}
                                <div>
                                    <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Last sign-in</p>
                                    <select
                                        value={lastSignInFilter}
                                        onChange={(e) => setLastSignInFilter(e.target.value as DateRangeFilter)}
                                        className="w-full text-xs px-2.5 py-1.5 rounded-lg outline-none"
                                        style={{ background: "var(--color-canvas)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
                                    >
                                        <option value="any">Any time</option>
                                        <option value="7d">Last 7 days</option>
                                        <option value="30d">Last 30 days</option>
                                        <option value="90d">Last 90 days</option>
                                        <option value="never">Never signed in</option>
                                    </select>
                                </div>

                                {/* Created */}
                                <div>
                                    <p className="text-xs font-medium mb-1.5" style={{ color: "var(--text-secondary)" }}>Created</p>
                                    <select
                                        value={createdFilter}
                                        onChange={(e) => setCreatedFilter(e.target.value as DateRangeFilter)}
                                        className="w-full text-xs px-2.5 py-1.5 rounded-lg outline-none"
                                        style={{ background: "var(--color-canvas)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
                                    >
                                        <option value="any">Any time</option>
                                        <option value="7d">Last 7 days</option>
                                        <option value="30d">Last 30 days</option>
                                        <option value="90d">Last 90 days</option>
                                    </select>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {loading ? (
            <div className="space-y-2">
                {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : users.length === 0 ? (
            <div className="card p-14 text-center">
                <UsersIcon size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No users yet
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                Once someone signs in and authorizes this application, they&apos;ll show up here.
                </p>
            </div>
            ) : (
            <div className="card overflow-hidden">
                <div className="overflow-x-auto">
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead>
                            <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                {[
                                    "Name", "Email", "Username", "Status", "Provider(s)", "Role(s)",
                                    ...(appConfig.mfaEnabled ? ["MFA"] : []),
                                    ...(appConfig.passkeySupported ? ["Passkey"] : []),
                                    "Last Sign-in", "",
                                ].map((h) => (
                                    <th key={h} className="text-left px-4 py-2.5 text-xs font-medium whitespace-nowrap" style={{ color: "var(--text-tertiary)" }}>
                                        {h}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {filteredUsers.length === 0 ? (
                                <tr>
                                    <td colSpan={columnCount + 1} className="px-4 py-8 text-center text-xs" style={{ color: "var(--text-tertiary)" }}>
                                        No users match these filters.
                                    </td>
                                </tr>
                            ) : filteredUsers.map((row) => (
                                <tr
                                    key={row.consentId}
                                    onClick={() => router.push(`/applications/${applicationId}/users/${row.userId}`)}
                                    className="cursor-pointer transition-colors"
                                    style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                    onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                                >
                                    <td className="px-4 py-2.5 text-xs font-medium whitespace-nowrap" style={{ color: "var(--text-primary)" }}>
                                        {row.name}
                                    </td>
                                    <td className="px-4 py-2.5 text-xs whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                                        {row.email}
                                    </td>
                                    <td className="px-4 py-2.5 text-xs whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                                        {row.username ?? "—"}
                                    </td>
                                    <td className="px-4 py-2.5">
                                        {row.status === "suspended" ? (
                                            <span className="text-xs px-2 py-0.5 rounded-full" style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}>
                                                Suspended
                                            </span>
                                        ) : (
                                            <span className="badge badge-gray" style={{ fontSize: 10 }}>Active</span>
                                        )}
                                    </td>
                                    <td className="px-4 py-2.5">
                                        <div className="flex flex-wrap gap-1 max-w-[160px]">
                                            {row.providers.length === 0 ? (
                                                <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>—</span>
                                            ) : row.providers.map((p) => (
                                                <span key={p} className="badge badge-gray" style={{ fontSize: 10 }}>{PROVIDER_LABELS[p] ?? p}</span>
                                            ))}
                                        </div>
                                    </td>
                                    <td className="px-4 py-2.5">
                                        <div className="flex flex-wrap gap-1 max-w-[160px]">
                                            {row.roles.length === 0 ? (
                                                <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>—</span>
                                            ) : row.roles.map((r) => (
                                                <span key={r} className="badge badge-purple" style={{ fontSize: 10 }}>{r}</span>
                                            ))}
                                        </div>
                                    </td>
                                    {appConfig.mfaEnabled && (
                                        <td className="px-4 py-2.5 text-xs whitespace-nowrap" style={{ color: row.mfaEnabled ? "var(--success)" : "var(--text-tertiary)" }}>
                                            {row.mfaEnabled ? "Enabled" : "Disabled"}
                                        </td>
                                    )}
                                    {appConfig.passkeySupported && (
                                        <td className="px-4 py-2.5 text-xs whitespace-nowrap" style={{ color: "var(--text-tertiary)" }}>
                                            {row.passkeyEnabled ? "Enabled" : "Not set up"}
                                        </td>
                                    )}
                                    <td className="px-4 py-2.5 text-xs whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                                        {row.lastSignInAt ? formatDate(row.lastSignInAt) : "Never"}
                                    </td>
                                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                                        {confirming?.userId === row.userId ? (
                                            <div className="flex items-center justify-end gap-2">
                                                <span className="text-xs whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                                                    {confirming.action === "delete" ? "Delete?" : confirming.action === "suspend" ? "Suspend?" : "Unsuspend?"}
                                                </span>
                                                <button
                                                    onClick={() => runAction(row.userId, confirming.action)}
                                                    disabled={working === row.userId}
                                                    className="text-xs px-2.5 py-1 rounded-lg whitespace-nowrap"
                                                    style={{ background: "var(--danger-bg)", border: "1px solid var(--danger-border)", color: "var(--danger)" }}
                                                >
                                                    {working === row.userId ? "Working…" : "Confirm"}
                                                </button>
                                                <button onClick={() => setConfirming(null)} className="text-xs px-2 py-1" style={{ color: "var(--text-secondary)" }}>
                                                    <X size={12} />
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-end gap-2">
                                                {row.status === "active" ? (
                                                    <button
                                                        onClick={() => setConfirming({ userId: row.userId, action: "suspend" })}
                                                        className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                                                        style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                                    >
                                                        <ShieldOff size={12} />
                                                        Suspend
                                                    </button>
                                                ) : (
                                                    <button
                                                        onClick={() => setConfirming({ userId: row.userId, action: "unsuspend" })}
                                                        className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                                                        style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                                    >
                                                        <ShieldCheck size={12} />
                                                        Unsuspend
                                                    </button>
                                                )}
                                                <button
                                                    onClick={() => setConfirming({ userId: row.userId, action: "delete" })}
                                                    className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg shrink-0 transition-colors"
                                                    style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
                                                >
                                                    <Trash2 size={12} />
                                                    Delete
                                                </button>
                                            </div>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            )}
        </div>
        </AuthGuard>
    );
}

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";
import { Pagination, type PaginationInfo } from "@/components/pagination";

type Status = "active" | "suspended" | "locked";
type Role = "DEVELOPER" | "SUPER_ADMIN" | "PLATFORM_ADMIN" | "SECURITY_ADMIN" | "SUPPORT_ADMIN" | "READ_ONLY_ADMIN";

interface UserRow {
    id: string;
    name: string;
    email: string;
    status: Status;
    emailVerified: boolean;
    role: Role;
    appsCount: number;
    workspacesCount: number;
    lastLoginAt: string | null;
    createdAt: string;
}

const STATUS_OPTIONS = [
    { value: "", label: "All statuses" },
    { value: "active", label: "Active" },
    { value: "suspended", label: "Suspended" },
    { value: "locked", label: "Locked" },
    { value: "pending_verification", label: "Pending verification" },
];

const ROLE_OPTIONS: { value: string; label: string }[] = [
    { value: "", label: "All roles" },
    { value: "DEVELOPER", label: "Developer" },
    { value: "SUPPORT_ADMIN", label: "Support Admin" },
    { value: "SECURITY_ADMIN", label: "Security Admin" },
    { value: "PLATFORM_ADMIN", label: "Platform Admin" },
    { value: "SUPER_ADMIN", label: "Super Admin" },
    { value: "READ_ONLY_ADMIN", label: "Read-Only Admin" },
];

// Purely cosmetic for now — no risk scoring exists yet, so this filter never affects the query.
const RISK_OPTIONS = [
    { value: "", label: "All risk levels" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
];

const CREATED_OPTIONS = [
    { value: "", label: "Any time" },
    { value: "today", label: "Today" },
    { value: "7d", label: "Last 7 days" },
    { value: "month", label: "Last month" },
    { value: "custom", label: "Custom range" },
];

const LAST_LOGIN_OPTIONS = [
    { value: "", label: "Any time" },
    { value: "today", label: "Today" },
    { value: "week", label: "Last week" },
    { value: "inactive30", label: "Inactive > 30 days" },
];

const ROLE_LABELS: Record<Role, string> = {
    DEVELOPER: "Developer",
    SUPPORT_ADMIN: "Support Admin",
    SECURITY_ADMIN: "Security Admin",
    PLATFORM_ADMIN: "Platform Admin",
    SUPER_ADMIN: "Super Admin",
    READ_ONLY_ADMIN: "Read-Only Admin",
};

const STATUS_BADGE: Record<Status, string> = {
    active: "badge badge-green",
    suspended: "badge badge-red",
    locked: "badge badge-amber",
};

function timeAgo(date: string): string {
    const diff = Date.now() - new Date(date).getTime();
    const days = Math.floor(diff / 86400000);
    if (days < 1) return "Today";
    if (days === 1) return "Yesterday";
    if (days < 7) return `${days} days ago`;
    if (days < 30) return `${Math.floor(days / 7)}w ago`;
    return new Date(date).toLocaleDateString();
}

function Select({
    value,
    onChange,
    options,
}: {
    value: string;
    onChange: (v: string) => void;
    options: { value: string; label: string }[];
}) {
    return (
        <select
            className="input-base text-xs"
            style={{ width: "auto", minWidth: 140 }}
            value={value}
            onChange={(e) => onChange(e.target.value)}
        >
            {options.map((o) => (
                <option key={o.value} value={o.value}>
                    {o.label}
                </option>
            ))}
        </select>
    );
}

export default function UsersPage() {
    const api = useApi();
    const router = useRouter();
    const [users, setUsers] = useState<UserRow[]>([]);
    const [pagination, setPagination] = useState<PaginationInfo | null>(null);
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState("");

    const [status, setStatus] = useState("");
    const [role, setRole] = useState("");
    const [risk, setRisk] = useState(""); // cosmetic only, never sent to the API
    const [createdRange, setCreatedRange] = useState("");
    const [createdFrom, setCreatedFrom] = useState("");
    const [createdTo, setCreatedTo] = useState("");
    const [lastLoginRange, setLastLoginRange] = useState("");

    useEffect(() => {
        api.get("/internal-admin/users", {
            params: {
                page,
                limit: 20,
                search: search || undefined,
                status: status || undefined,
                role: role || undefined,
                createdRange: createdRange || undefined,
                createdFrom: createdRange === "custom" ? createdFrom || undefined : undefined,
                createdTo: createdRange === "custom" ? createdTo || undefined : undefined,
                lastLoginRange: lastLoginRange || undefined,
            },
        })
            .then((res) => {
                setUsers(res.data.users);
                setPagination(res.data.pagination);
            })
            .catch(() => {});
    }, [api, page, search, status, role, createdRange, createdFrom, createdTo, lastLoginRange]);

    return (
        <div className="p-7 fade-up">
            <PageHeader title="Users" description="Every AuthCore user account." />

            <input
                type="text"
                placeholder="Search by name, username, email, user ID, workspace, or application…"
                className="input-base mb-3 max-w-lg"
                value={search}
                onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                }}
            />

            <div className="flex flex-wrap gap-2 mb-4">
                <Select
                    value={status}
                    onChange={(v) => {
                        setStatus(v);
                        setPage(1);
                    }}
                    options={STATUS_OPTIONS}
                />
                <Select
                    value={role}
                    onChange={(v) => {
                        setRole(v);
                        setPage(1);
                    }}
                    options={ROLE_OPTIONS}
                />
                <Select value={risk} onChange={setRisk} options={RISK_OPTIONS} />
                <Select
                    value={createdRange}
                    onChange={(v) => {
                        setCreatedRange(v);
                        setPage(1);
                    }}
                    options={CREATED_OPTIONS}
                />
                {createdRange === "custom" && (
                    <>
                        <input
                            type="date"
                            className="input-base text-xs"
                            style={{ width: "auto" }}
                            value={createdFrom}
                            onChange={(e) => {
                                setCreatedFrom(e.target.value);
                                setPage(1);
                            }}
                        />
                        <input
                            type="date"
                            className="input-base text-xs"
                            style={{ width: "auto" }}
                            value={createdTo}
                            onChange={(e) => {
                                setCreatedTo(e.target.value);
                                setPage(1);
                            }}
                        />
                    </>
                )}
                <Select
                    value={lastLoginRange}
                    onChange={(v) => {
                        setLastLoginRange(v);
                        setPage(1);
                    }}
                    options={LAST_LOGIN_OPTIONS}
                />
            </div>

            <div className="card overflow-hidden" style={{ overflowX: "auto" }}>
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                User
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Email
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Status
                            </th>
                            <th className="text-center p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Verified
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Role
                            </th>
                            <th className="text-right p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Apps
                            </th>
                            <th className="text-right p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Workspaces
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Last login
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Created
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Risk
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {users.map((u) => (
                            <tr
                                key={u.id}
                                onClick={() => router.push(`/users/${u.id}`)}
                                className="table-row-clickable"
                                style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                            >
                                <td className="p-3" style={{ color: "var(--text-primary)" }}>
                                    <span className="font-medium">{u.name}</span>
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {u.email}
                                </td>
                                <td className="p-3">
                                    <span className={STATUS_BADGE[u.status]}>
                                        {u.status[0].toUpperCase() + u.status.slice(1)}
                                    </span>
                                </td>
                                <td className="p-3 text-center">
                                    {u.emailVerified ? (
                                        <Check size={14} style={{ color: "var(--color-success)", display: "inline" }} />
                                    ) : (
                                        <X size={14} style={{ color: "var(--color-error)", display: "inline" }} />
                                    )}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {ROLE_LABELS[u.role]}
                                </td>
                                <td className="p-3 text-right" style={{ color: "var(--text-secondary)" }}>
                                    {u.appsCount}
                                </td>
                                <td className="p-3 text-right" style={{ color: "var(--text-secondary)" }}>
                                    {u.workspacesCount}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                    {u.lastLoginAt ? timeAgo(u.lastLoginAt) : "Never"}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                    {new Date(u.createdAt).toLocaleDateString()}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                    —
                                </td>
                            </tr>
                        ))}
                        {users.length === 0 && (
                            <tr>
                                <td colSpan={10} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No users found.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {pagination && <Pagination info={pagination} onChange={setPage} />}
        </div>
    );
}

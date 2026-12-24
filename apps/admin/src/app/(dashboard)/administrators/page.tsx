"use client";

import { useEffect, useState, useCallback } from "react";
import { useApi } from "@/hooks/use-api";
import { useAuth } from "@/hooks/use-auth";
import { PageHeader } from "@/components/page-header";

interface AdminRole {
    id: string;
    name: string;
    description: string | null;
    isSystem: boolean;
    permissions: { permission: { id: string; name: string; description: string | null } }[];
}

interface Administrator {
    user: { id: string; email: string; givenName: string | null; familyName: string | null };
    roles: AdminRole[];
}

export default function AdministratorsPage() {
    const api = useApi();
    const { hasPermission } = useAuth();

    const [administrators, setAdministrators] = useState<Administrator[]>([]);
    const [roles, setRoles] = useState<AdminRole[]>([]);
    const [userId, setUserId] = useState("");
    const [roleId, setRoleId] = useState("");
    const [message, setMessage] = useState("");

    const load = useCallback(() => {
        api.get("/internal-admin/administrators")
            .then((res) => setAdministrators(res.data))
            .catch(() => {});
        api.get("/internal-admin/administrators/roles")
            .then((res) => setRoles(res.data))
            .catch(() => {});
    }, [api]);

    useEffect(load, [load]);

    const canManage = hasPermission("authcore.admins.manage");

    const assign = async (e: React.FormEvent) => {
        e.preventDefault();
        setMessage("");
        try {
            await api.post("/internal-admin/administrators/roles/assign", { userId, roleId });
            setMessage("Role assigned");
            setUserId("");
            setRoleId("");
            load();
        } catch {
            setMessage("Failed to assign role — check the user ID");
        }
    };

    const removeRole = async (targetUserId: string, targetRoleId: string) => {
        if (!confirm("Remove this admin role?")) return;
        await api.delete(`/internal-admin/administrators/${targetUserId}/roles/${targetRoleId}`);
        load();
    };

    return (
        <div className="p-7 fade-up max-w-3xl">
            <PageHeader title="Administrators" description="Internal AuthCore staff and their assigned admin roles." />

            {canManage && (
                <div className="card p-5 mb-6">
                    <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                        Assign a role
                    </h3>
                    {message && (
                        <div className={message === "Role assigned" ? "success-msg mb-3" : "error-msg mb-3"}>
                            {message}
                        </div>
                    )}
                    <form onSubmit={assign} className="flex gap-2 items-end flex-wrap">
                        <div className="flex-1 min-w-48">
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                User ID
                            </label>
                            <input
                                className="input-base"
                                value={userId}
                                onChange={(e) => setUserId(e.target.value)}
                                required
                            />
                        </div>
                        <div className="flex-1 min-w-48">
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Role
                            </label>
                            <select
                                className="input-base"
                                value={roleId}
                                onChange={(e) => setRoleId(e.target.value)}
                                required
                            >
                                <option value="">Select a role…</option>
                                {roles.map((r) => (
                                    <option key={r.id} value={r.id}>
                                        {r.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <button type="submit" className="btn-primary">
                            Assign
                        </button>
                    </form>
                </div>
            )}

            <div className="card overflow-hidden mb-6">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Administrator
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Roles
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {administrators.map((a) => (
                            <tr key={a.user.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3" style={{ color: "var(--text-primary)" }}>
                                    {a.user.email}
                                </td>
                                <td className="p-3 flex flex-wrap gap-1.5">
                                    {a.roles.map((r) => (
                                        <span key={r.id} className="badge badge-purple flex items-center gap-1.5">
                                            {r.name}
                                            {canManage && (
                                                <button
                                                    onClick={() => removeRole(a.user.id, r.id)}
                                                    style={{ color: "var(--color-purple-text)" }}
                                                >
                                                    ×
                                                </button>
                                            )}
                                        </span>
                                    ))}
                                </td>
                            </tr>
                        ))}
                        {administrators.length === 0 && (
                            <tr>
                                <td colSpan={2} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No internal administrators yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="space-y-3">
                <h3 className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                    Roles &amp; Permissions
                </h3>
                {roles.map((r) => (
                    <div key={r.id} className="card p-5">
                        <div className="flex items-center gap-2 mb-1">
                            <h4 className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                                {r.name}
                            </h4>
                            {r.isSystem && <span className="badge badge-gray">System</span>}
                        </div>
                        <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                            {r.description}
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            {r.permissions.map((rp) => (
                                <span
                                    key={rp.permission.id}
                                    className="badge badge-gray mono"
                                    style={{ fontSize: "10px" }}
                                >
                                    {rp.permission.name}
                                </span>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}

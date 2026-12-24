"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";

export function AdminUserMenu() {
    const { user, roles, logout } = useAuth();
    const [open, setOpen] = useState(false);

    if (!user) return null;

    const initials =
        [user.givenName?.[0], user.familyName?.[0]].filter(Boolean).join("").toUpperCase() ||
        user.username?.[0]?.toUpperCase() ||
        "?";

    return (
        <div className="relative">
            <button
                onClick={() => setOpen((o) => !o)}
                className="flex items-center gap-2 px-2 py-1.5 rounded-lg"
                style={{ color: "var(--text-primary)" }}
            >
                <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold"
                    style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                >
                    {initials}
                </div>
            </button>

            {open && (
                <>
                    <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
                    <div
                        className="absolute right-0 mt-2 w-56 card p-2 z-20"
                        style={{ background: "var(--color-canvas)" }}
                    >
                        <div className="px-2 py-1.5 mb-1" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <p className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>
                                {user.email}
                            </p>
                            <p className="text-xs truncate" style={{ color: "var(--text-tertiary)" }}>
                                {roles.map((r) => r.name).join(", ") || "No roles"}
                            </p>
                        </div>
                        <button
                            onClick={logout}
                            className="w-full text-left px-2 py-1.5 rounded-md text-xs"
                            style={{ color: "var(--danger)" }}
                        >
                            Sign out
                        </button>
                    </div>
                </>
            )}
        </div>
    );
}

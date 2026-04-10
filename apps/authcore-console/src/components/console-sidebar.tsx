"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { LayoutDashboard, AppWindow, Key, ScrollText, Settings, LogOut, ChevronRight, BookOpen } from "lucide-react"
import { ConsoleLogo } from "./console-logo"
import { useAuth } from "@/hooks/use-auth"

const NAV = [
    { href: "/", label: "Overview", icon: LayoutDashboard },
    { href: "/clients", label: "OAuth Clients", icon: AppWindow },
    { href: "/keys", label: "Signing Keys", icon: Key },
    { href: "/audit-logs", label: "Audit Logs", icon: ScrollText },
    { href: "/learn", label: "How to use", icon: BookOpen },
];

export function ConsoleSidebar() {

    const pathname = usePathname();
    const { user, logout } = useAuth();
    
    const initials = [user?.givenName?.[0], user?.familyName?.[0]]
        .filter(Boolean).join("").toUpperCase() ||
        user?.username?.[0]?.toUpperCase() || "?";

    return (
        <aside
        className="w-58 shrink-0 flex flex-col min-h-screen sticky top-0"
        style={{
            background: "rgba(255,255,255,0.015)",
            borderRight: "1px solid var(--border)",
        }}
        >
        {/* Logo */}
        <div className="px-5 py-5" style={{ borderBottom: "1px solid var(--border)" }}>
            <ConsoleLogo size="sm" />
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2 py-3">
            {NAV.map(({ href, label, icon: Icon }) => {
            const active = href === "/"
                ? pathname === "/"
                : pathname.startsWith(href);
            return (
                <Link
                key={href}
                href={href}
                className="flex items-center justify-between px-2.5 py-3 rounded-lg text-xs mb-0.5 transition-all group"
                style={{
                    background: active ? "rgba(99,102,241,0.1)" : "transparent",
                    color: active ? "var(--text-primary)" : "var(--text-secondary)",
                    fontWeight: active ? 500 : 400,
                }}
                >
                <div className="flex items-center gap-2">
                    <Icon
                    size={14}
                    style={{
                        color: active ? "var(--accent)" : "var(--text-tertiary)",
                        flexShrink: 0,
                    }}
                    />
                    {label}
                </div>
                {active && (
                    <ChevronRight size={11} style={{ color: "var(--accent)" }} />
                )}
                </Link>
            );
            })}
        </nav>

        {/* Footer */}
        <div className="px-2 py-3" style={{ borderTop: "1px solid var(--border)" }}>
            <div
            className="flex items-center gap-2 px-2.5 py-2 rounded-lg mb-1"
            style={{ background: "rgba(255,255,255,0.02)" }}
            >
            <div
                className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                style={{ background: "var(--accent)", color: "white" }}
            >
                {initials}
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>
                {user?.givenName ?? user?.username}
                </p>
                <p className="text-xs truncate" style={{ color: "var(--text-tertiary)", fontSize: "10px" }}>
                {user?.email}
                </p>
            </div>
            </div>
            <button
            onClick={logout}
            className="flex items-center gap-2 w-full px-2.5 py-1.5 rounded-lg text-xs transition-all"
            style={{ color: "var(--text-tertiary)" }}
            onMouseEnter={(e) => {
                e.currentTarget.style.color = "var(--danger)";
                e.currentTarget.style.background = "var(--danger-bg)";
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.color = "var(--text-tertiary)";
                e.currentTarget.style.background = "transparent";
            }}
            >
            <LogOut size={13} />
            Sign out
            </button>
        </div>
        </aside>
    );
}
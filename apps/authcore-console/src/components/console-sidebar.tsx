"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { LayoutDashboard, AppWindow, Key, ScrollText, BookOpen, Settings, Shield, BarChart3, Webhook, Users, LogOut, ChevronRight } from "lucide-react"
import { ConsoleLogo } from "./console-logo"
import { useAuth } from "@/hooks/use-auth"

const NAV_SECTIONS = [
    {
        items: [
            { href: "/", label: "Overview", icon: LayoutDashboard },
            { href: "/clients", label: "OAuth Clients", icon: AppWindow },
            { href: "/keys", label: "Signing Keys", icon: Key },
            { href: "/audit-logs", label: "Audit Logs", icon: ScrollText },
        ],
    },
    {
        label: "Integrations",
        items: [
            { href: "/api-keys", label: "API Keys (Not Ready)", icon: Key },
            { href: "/webhooks", label: "Webhooks (Not Ready)", icon: Webhook },
            { href: "/usage", label: "Usage & Analytics (Not Ready)", icon: BarChart3 },
        ],
    },
    {
        label: "Security",
        items: [
            { href: "/security-settings", label: "Security Settings (Not Ready)", icon: Shield },
            { href: "/team", label: "Team Members (Not Ready)", icon: Users },
        ],
    },
    {
        label: "Resources",
        items: [
            { href: "/learn", label: "Documentation", icon: BookOpen },
            { href: "/settings", label: "Settings (Not Ready)", icon: Settings },
        ],
    },
];

export function ConsoleSidebar() {
    const pathname = usePathname();
    const { user, logout } = useAuth();
    
    const initials = [user?.givenName?.[0], user?.familyName?.[0]]
        .filter(Boolean).join("").toUpperCase() ||
        user?.username?.[0]?.toUpperCase() || "?";

    const displayName = user?.givenName 
        ? `${user.givenName}${user.familyName ? " " + user.familyName : ""}` 
        : user?.username ?? "Account";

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
            <nav className="flex-1 px-2 py-4 space-y-4 overflow-y-auto">
                {NAV_SECTIONS.map((section, si) => (
                    <div key={si}>
                        {section.label && (
                            <p
                                className="text-[11px] font-medium px-2 mb-2 tracking-wider uppercase"
                                style={{ color: "rgba(255,255,255,0.25)" }}
                            >
                                {section.label}
                            </p>
                        )}
                        <div className="space-y-0.5">
                            {section.items.map(({ href, label, icon: Icon }) => {
                                const active = href === "/" 
                                    ? pathname === "/" 
                                    : pathname.startsWith(href);
                                return (
                                    <Link
                                        key={href}
                                        href={href}
                                        className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all group"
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
                        </div>
                        {si < NAV_SECTIONS.length - 1 && (
                            <div
                                className="mt-3"
                                style={{ height: 1, background: "rgba(255,255,255,0.05)" }}
                            />
                        )}
                    </div>
                ))}
            </nav>

            {/* Footer */}
            <div className="px-3 py-4" style={{ borderTop: "1px solid var(--border)" }}>
                <div className="flex items-center gap-2 px-2 py-2 rounded-lg mb-2" style={{ background: "rgba(255,255,255,0.02)" }}>
                    <div
                        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                        style={{ background: "var(--accent)", color: "white" }}
                    >
                        {initials}
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>
                            {displayName}
                        </p>
                        <p className="text-[10px] truncate" style={{ color: "var(--text-tertiary)" }}>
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
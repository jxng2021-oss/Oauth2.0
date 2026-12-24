"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, AppWindow, Wallet, Key, Monitor, ScrollText, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { AuthCoreLogo } from "../authcore-logo";
import { UserMenu } from "./user-menu";
import { useAuth } from "@/hooks/use-auth";

const NAV_SECTIONS = [
    {
        items: [{ href: "/dashboard", label: "Home", icon: Home }],
    },
    {
        label: "Security",
        items: [
            { href: "/dashboard/sessions", label: "Sessions & devices", icon: Monitor },
            { href: "/dashboard/activity", label: "Activity log", icon: ScrollText },
        ],
    },
    {
        label: "Privacy",
        items: [{ href: "/dashboard/third-party-apps", label: "Third-party apps", icon: AppWindow }],
    },
    {
        items: [{ href: "/dashboard/wallet", label: "Wallet (Not Ready)", icon: Wallet }],
    },
    {
        label: "OAuth",
        items: [
            {
                href: process.env.NEXT_PUBLIC_AUTHCORE_CONSOLE || "http://localhost:3001",
                label: "Developer Console",
                icon: Key,
            },
        ],
    },
];

interface SidebarProps {
    collapsed: boolean;
    onToggle: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
    const pathName = usePathname();
    const { user, logout } = useAuth();

    const initials =
        [user?.givenName?.[0], user?.familyName?.[0]].filter(Boolean).join("").toUpperCase() ||
        user?.username?.[0]?.toUpperCase() ||
        "?";

    const displayName = user?.givenName
        ? `${user.givenName}${user.familyName ? " " + user.familyName : ""}`
        : (user?.username ?? "Account");

    return (
        <aside
            className="shrink-0 flex flex-col overflow-hidden"
            style={{
                width: collapsed ? 72 : 240,
                height: "100vh",
                position: "fixed",
                top: 0,
                left: 0,
                background: "var(--color-canvas)",
                borderRight: "1px solid var(--color-hairline)",
                transition: "width 0.2s ease",
                zIndex: 10,
            }}
        >
            {/* Logo / toggle */}
            <div
                className={
                    collapsed
                        ? "px-0 py-4 flex flex-col items-center gap-2"
                        : "px-4 py-4 flex items-center justify-between"
                }
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
            >
                <Link href="/" title="Go to AuthCore home">
                    {collapsed ? <AuthCoreLogo size="sm" iconOnly /> : <AuthCoreLogo size="sm" />}
                </Link>
                <button
                    onClick={onToggle}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className="btn-icon-circular"
                    style={{ width: 28, height: 28, flexShrink: 0 }}
                >
                    {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
                </button>
            </div>

            {/* Nav */}
            <nav className="flex-1 px-2 py-4 space-y-4 overflow-y-auto overflow-x-hidden">
                {NAV_SECTIONS.map((section, si) => (
                    <div key={si}>
                        {!collapsed && section.label && (
                            <p
                                className="text-[11px] font-medium px-2 mb-2 tracking-wider uppercase"
                                style={{ color: "var(--color-muted-soft)" }}
                            >
                                {section.label}
                            </p>
                        )}
                        <div className="space-y-0.5">
                            {section.items.map(({ href, label, icon: Icon }) => {
                                const active = pathName === href;
                                return (
                                    <Link
                                        key={href}
                                        href={href}
                                        title={collapsed ? label : undefined}
                                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-all"
                                        style={{
                                            background: active ? "var(--color-surface-soft)" : "transparent",
                                            color: active ? "var(--color-ink)" : "var(--color-muted)",
                                            fontWeight: active ? 600 : 400,
                                            justifyContent: collapsed ? "center" : "flex-start",
                                        }}
                                    >
                                        <Icon
                                            size={15}
                                            style={{
                                                color: active ? "var(--color-ink)" : "var(--color-muted-soft)",
                                                flexShrink: 0,
                                            }}
                                        />
                                        {!collapsed && label}
                                    </Link>
                                );
                            })}
                        </div>
                        {si < NAV_SECTIONS.length - 1 && (
                            <div className="mt-4" style={{ height: 1, background: "var(--color-hairline-soft)" }} />
                        )}
                    </div>
                ))}
            </nav>

            {/* Footer */}
            <div className="px-3 py-4" style={{ borderTop: "1px solid var(--color-hairline)" }}>
                <UserMenu
                    displayName={displayName}
                    email={user?.email ?? ""}
                    initials={initials}
                    collapsed={collapsed}
                    onLogout={logout}
                />
            </div>
        </aside>
    );
}

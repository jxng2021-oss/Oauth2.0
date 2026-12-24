"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    LayoutDashboard,
    Users,
    AppWindow,
    Link2,
    Building2,
    ScrollText,
    ShieldAlert,
    Laptop,
    KeySquare,
    KeyRound,
    Mail,
    Cog,
    BarChart3,
    HeartPulse,
    Settings,
    UserCog,
    CreditCard,
    PanelLeftClose,
    PanelLeftOpen,
    type LucideIcon,
} from "lucide-react";
import { AdminLogo } from "./admin-logo";
import { useAuth } from "@/hooks/use-auth";

interface NavLinkItem {
    href: string;
    label: string;
    icon: LucideIcon;
    permission?: string;
}

// Matches the "Planned Admin Sidebar" section of instructions.md exactly, in the same order
// and grouping — each group given a label so the sections read distinctly, same pattern as
// authcore-console's own per-application sidebar. Each item's required permission mirrors the
// read permission its page's underlying /internal-admin endpoint requires.
const NAV_SECTIONS: { label?: string; items: NavLinkItem[] }[] = [
    { items: [{ href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }] },
    {
        label: "Platform",
        items: [
            { href: "/users", label: "Users", icon: Users, permission: "authcore.users.read" },
            { href: "/applications", label: "Applications", icon: AppWindow, permission: "authcore.applications.read" },
            { href: "/oauth-clients", label: "OAuth Clients", icon: Link2, permission: "authcore.oauth_clients.read" },
            { href: "/workspaces", label: "Workspaces", icon: Building2, permission: "authcore.workspaces.read" },
        ],
    },
    {
        label: "Monitoring",
        items: [
            { href: "/audit-logs", label: "Audit Logs", icon: ScrollText, permission: "authcore.audit_logs.read" },
            {
                href: "/security-events",
                label: "Security Events",
                icon: ShieldAlert,
                permission: "authcore.security.read",
            },
            { href: "/sessions", label: "Sessions", icon: Laptop, permission: "authcore.sessions.read" },
        ],
    },
    {
        label: "Infrastructure",
        items: [
            { href: "/signing-keys", label: "Signing Keys", icon: KeySquare, permission: "authcore.signing_keys.read" },
            { href: "/api-keys", label: "API Keys", icon: KeyRound, permission: "authcore.api_keys.manage" },
            { href: "/emails", label: "Emails", icon: Mail, permission: "authcore.email.send" },
            { href: "/background-jobs", label: "Background Jobs", icon: Cog, permission: "authcore.jobs.read" },
        ],
    },
    {
        label: "System",
        items: [
            { href: "/analytics", label: "Analytics", icon: BarChart3, permission: "authcore.analytics.read" },
            { href: "/system-health", label: "System Health", icon: HeartPulse, permission: "authcore.system.read" },
            { href: "/settings", label: "Settings", icon: Settings, permission: "authcore.system.read" },
            { href: "/administrators", label: "Administrators", icon: UserCog, permission: "authcore.admins.read" },
            { href: "/plans", label: "Plans", icon: CreditCard, permission: "authcore.billing.read" },
        ],
    },
];

export function AdminSidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
    const pathname = usePathname();
    const { hasPermission } = useAuth();

    return (
        <aside
            className="shrink-0 flex flex-col overflow-hidden"
            style={{
                width: collapsed ? 72 : 232,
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
            <div
                className={
                    collapsed
                        ? "px-0 py-5 flex flex-col items-center gap-2"
                        : "px-5 py-5 flex items-center justify-between"
                }
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
            >
                <Link href="/dashboard" title="Go to AuthCore Admin home">
                    {collapsed ? <AdminLogo size="sm" iconOnly /> : <AdminLogo size="sm" />}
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

            <nav className="flex-1 px-2 py-4 space-y-4 overflow-y-auto overflow-x-hidden">
                {NAV_SECTIONS.map((section, si) => {
                    const visibleItems = section.items.filter(
                        (item) => !item.permission || hasPermission(item.permission)
                    );
                    if (visibleItems.length === 0) return null;

                    return (
                        <div key={si}>
                            {!collapsed && section.label && (
                                <p
                                    className="text-[11px] font-medium px-2.5 mb-2 tracking-wider uppercase"
                                    style={{ color: "var(--color-muted-soft)" }}
                                >
                                    {section.label}
                                </p>
                            )}
                            <div className="space-y-0.5">
                                {visibleItems.map(({ href, label, icon: Icon }) => {
                                    const active = pathname === href || pathname.startsWith(`${href}/`);
                                    return (
                                        <Link
                                            key={href}
                                            href={href}
                                            title={collapsed ? label : undefined}
                                            className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs transition-all"
                                            style={{
                                                background: active ? "var(--color-surface-soft)" : "transparent",
                                                color: active ? "var(--color-ink)" : "var(--color-body)",
                                                fontWeight: active ? 600 : 400,
                                                justifyContent: collapsed ? "center" : "flex-start",
                                            }}
                                        >
                                            <Icon
                                                size={14}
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
                        </div>
                    );
                })}
            </nav>
        </aside>
    );
}

"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useParams } from "next/navigation"
import {
    LayoutDashboard, AppWindow, BookOpen, ChevronRight, ChevronDown, PanelLeftClose, PanelLeftOpen,
    Settings, Users, ScrollText, KeyRound, Webhook, BarChart3, ArrowLeft, Building2, X,
    Fingerprint, Laptop, Link2, KeySquare, UserCog, ShieldCheck, Users2, type LucideIcon,
} from "lucide-react"
import { ConsoleLogo } from "./console-logo"
import { ConsoleUserMenu } from "./console-user-menu"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

const NAV_ITEMS = [
    { href: "/overview", label: "Overview", icon: LayoutDashboard },
    { href: "/applications", label: "Applications", icon: AppWindow },
    { href: "/organisations", label: "Organisations", icon: Building2 },
    { href: "/docs", label: "Documentation", icon: BookOpen },
];

interface NavLinkItem {
    href: string;
    label: string;
    icon: LucideIcon;
    exact: boolean;
}

interface NavGroupItem {
    label: string;
    icon: LucideIcon;
    children: NavLinkItem[];
}

type NavItem = NavLinkItem | NavGroupItem;

function isGroupItem(item: NavItem): item is NavGroupItem {
    return "children" in item;
}

interface ConsoleSidebarProps {
    collapsed: boolean;
    onToggle: () => void;
    isDesktop: boolean;
    mobileOpen: boolean;
    onNavigate: () => void;
}

interface AppHeader {
    name: string;
    logoUri: string | null;
}

export function ConsoleSidebar({ collapsed, onToggle, isDesktop, mobileOpen, onNavigate }: ConsoleSidebarProps) {
    const pathname = usePathname();
    const params = useParams();
    const { user, logout } = useAuth();
    const api = useApi();

    // Present whenever we're anywhere under /applications/[id]/... — swaps the whole
    // sidebar to that application's own nav instead of the workspace-level one.
    const applicationId = pathname.startsWith("/applications/") ? (params.id as string | undefined) : undefined;

    const [app, setApp] = useState<AppHeader | null>(null);

    useEffect(() => {
        if (!applicationId) {
            setApp(null);
            return;
        }

        api.get<AppHeader>(`/applications/${applicationId}`)
            .then((res) => setApp(res.data))
            .catch(() => {});
    }, [applicationId]);

    const initials = [user?.givenName?.[0], user?.familyName?.[0]]
        .filter(Boolean).join("").toUpperCase() ||
        user?.username?.[0]?.toUpperCase() || "?";

    const displayName = user?.givenName
        ? `${user.givenName}${user.familyName ? " " + user.familyName : ""}`
        : user?.username ?? "Account";

    const appBasePath = applicationId ? `/applications/${applicationId}` : null;

    const identityChildren = appBasePath ? [
        { href: `${appBasePath}/users`, label: "Users", icon: Users, exact: false },
        { href: `${appBasePath}/roles-permissions`, label: "Roles & Permissions", icon: ShieldCheck, exact: false },
        { href: `${appBasePath}/groups`, label: "Groups", icon: Users2, exact: false },
    ] : [];

    // Expanded whenever the current route is one of its own children, so navigating straight
    // to e.g. /groups doesn't leave the section looking collapsed/empty.
    const identityActive = identityChildren.some((c) => pathname.startsWith(c.href));
    const [identityOpen, setIdentityOpen] = useState(false);

    useEffect(() => {
        if (identityActive) setIdentityOpen(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pathname]);

    const navSections: { label?: string; items: NavItem[] }[] = appBasePath
        ? [
            {
                items: [
                    { href: appBasePath, label: "Configuration", icon: Settings, exact: true },
                    {
                        label: "Identity",
                        icon: UserCog,
                        children: identityChildren,
                    },
                ],
            },
            {
                label: "Security",
                items: [
                    { href: `${appBasePath}/security`, label: "MFA & Passkeys", icon: Fingerprint, exact: false },
                    { href: `${appBasePath}/sessions`, label: "Sessions", icon: Laptop, exact: false },
                    { href: `${appBasePath}/oauth-clients`, label: "OAuth Clients", icon: Link2, exact: false },
                    { href: `${appBasePath}/signing-keys`, label: "Signing Keys", icon: KeySquare, exact: false },
                ],
            },
            {
                label: "Monitoring",
                items: [
                    { href: `${appBasePath}/audit-logs`, label: "Audit Logs", icon: ScrollText, exact: false },
                    { href: `${appBasePath}/usage`, label: "Usage & Analytics", icon: BarChart3, exact: false },
                ],
            },
            {
                label: "Integrations",
                items: [
                    { href: `${appBasePath}/api-keys`, label: "API Keys", icon: KeyRound, exact: false },
                    { href: `${appBasePath}/webhooks`, label: "Webhooks", icon: Webhook, exact: false },
                ],
            },
        ]
        : [
            {
                items: NAV_ITEMS.map((item) => ({ ...item, exact: item.href === "/overview" })),
            },
        ];

    return (
        <aside
            className="shrink-0 flex flex-col overflow-hidden"
            style={{
                // On mobile the sidebar is never "collapsed" (that's a desktop space-saving
                // feature) — it's a full-width drawer that's either fully on- or off-screen.
                width: isDesktop ? (collapsed ? 72 : 232) : 232,
                height: "100vh",
                position: "fixed",
                top: 0,
                left: 0,
                background: "var(--color-canvas)",
                borderRight: "1px solid var(--color-hairline)",
                transition: "width 0.2s ease, transform 0.2s ease",
                transform: !isDesktop && !mobileOpen ? "translateX(-100%)" : "translateX(0)",
                zIndex: 20,
            }}
        >
            {/* Logo / toggle */}
            <div
                className={collapsed ? "px-0 py-5 flex flex-col items-center gap-2" : "px-5 py-5 flex items-center justify-between"}
                style={{ borderBottom: "1px solid var(--color-hairline)" }}
            >
                <Link href="/" title="Go to AuthCore Console home" onClick={onNavigate}>
                    {collapsed ? (
                        <ConsoleLogo size="sm" iconOnly />
                    ) : (
                        <ConsoleLogo size="sm" />
                    )}
                </Link>
                {isDesktop ? (
                    <button
                        onClick={onToggle}
                        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                        className="btn-icon-circular"
                        style={{ width: 28, height: 28, flexShrink: 0 }}
                    >
                        {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
                    </button>
                ) : (
                    <button
                        onClick={onNavigate}
                        aria-label="Close navigation"
                        title="Close navigation"
                        className="btn-icon-circular"
                        style={{ width: 28, height: 28, flexShrink: 0 }}
                    >
                        <X size={14} />
                    </button>
                )}
            </div>

            {/* Active application identity — only shown inside /applications/[id]/... */}
            {appBasePath && (
                <div
                    className={collapsed ? "px-2 py-3 flex flex-col items-center gap-2" : "px-3 py-3 flex items-center gap-2"}
                    style={{ borderBottom: "1px solid var(--color-hairline)" }}
                >
                    <Link
                        href="/applications"
                        title="Back to Applications"
                        onClick={onNavigate}
                        className="btn-icon-circular shrink-0"
                        style={{ width: 26, height: 26 }}
                    >
                        <ArrowLeft size={12} />
                    </Link>
                    {!collapsed && (
                        <div className="flex items-center gap-2 min-w-0">
                            <div
                                className="w-6 h-6 rounded-md flex items-center justify-center text-xs font-semibold overflow-hidden shrink-0"
                                style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                            >
                                {app?.logoUri ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={app.logoUri} alt="" className="w-full h-full object-cover" />
                                ) : (
                                    app?.name[0]?.toUpperCase() ?? "…"
                                )}
                            </div>
                            <span
                                className="text-xs font-medium truncate"
                                style={{ color: "var(--text-primary)" }}
                            >
                                {app?.name ?? "Loading…"}
                            </span>
                        </div>
                    )}
                </div>
            )}

            {/* Nav */}
            <nav className="flex-1 px-2 py-4 space-y-4 overflow-y-auto overflow-x-hidden">
                {navSections.map((section, si) => (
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
                            {section.items.map((item) => {

                                // Expandable group (currently only "Identity") — a toggle button
                                // instead of a Link, with its own links indented below it.
                                if (isGroupItem(item)) {
                                    const Icon = item.icon;
                                    const open = identityOpen;
                                    return (
                                        <div key={item.label}>
                                            <button
                                                type="button"
                                                onClick={() => setIdentityOpen((o) => !o)}
                                                title={collapsed ? item.label : undefined}
                                                className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all"
                                                style={{
                                                    color: identityActive ? "var(--color-ink)" : "var(--color-body)",
                                                    fontWeight: identityActive ? 600 : 400,
                                                    justifyContent: collapsed ? "center" : "space-between",
                                                }}
                                            >
                                                <div className="flex items-center gap-2" style={{ justifyContent: collapsed ? "center" : "flex-start" }}>
                                                    <Icon
                                                        size={14}
                                                        style={{
                                                            color: identityActive ? "var(--color-ink)" : "var(--color-muted-soft)",
                                                            flexShrink: 0,
                                                        }}
                                                    />
                                                    {!collapsed && item.label}
                                                </div>
                                                {!collapsed && (
                                                    open
                                                        ? <ChevronDown size={11} style={{ color: "var(--color-muted-soft)" }} />
                                                        : <ChevronRight size={11} style={{ color: "var(--color-muted-soft)" }} />
                                                )}
                                            </button>
                                            {!collapsed && open && (
                                                <div className="mt-0.5 space-y-0.5" style={{ paddingLeft: 20 }}>
                                                    {item.children.map((child) => {
                                                        const childActive = pathname.startsWith(child.href);
                                                        const ChildIcon = child.icon;
                                                        return (
                                                            <Link
                                                                key={child.href}
                                                                href={child.href}
                                                                onClick={onNavigate}
                                                                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-all"
                                                                style={{
                                                                    background: childActive ? "var(--color-surface-soft)" : "transparent",
                                                                    color: childActive ? "var(--color-ink)" : "var(--color-body)",
                                                                    fontWeight: childActive ? 600 : 400,
                                                                }}
                                                            >
                                                                <ChildIcon
                                                                    size={13}
                                                                    style={{
                                                                        color: childActive ? "var(--color-ink)" : "var(--color-muted-soft)",
                                                                        flexShrink: 0,
                                                                    }}
                                                                />
                                                                {child.label}
                                                            </Link>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                }

                                const { href, label, icon: Icon, exact } = item;
                                const active = exact ? pathname === href : pathname.startsWith(href);
                                return (
                                    <Link
                                        key={href}
                                        href={href}
                                        title={collapsed ? label : undefined}
                                        onClick={onNavigate}
                                        className="flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all group"
                                        style={{
                                            background: active ? "var(--color-surface-soft)" : "transparent",
                                            color: active ? "var(--color-ink)" : "var(--color-body)",
                                            fontWeight: active ? 600 : 400,
                                            justifyContent: collapsed ? "center" : "space-between",
                                        }}
                                    >
                                        <div className="flex items-center gap-2" style={{ justifyContent: collapsed ? "center" : "flex-start" }}>
                                            <Icon
                                                size={14}
                                                style={{
                                                    color: active ? "var(--color-ink)" : "var(--color-muted-soft)",
                                                    flexShrink: 0,
                                                }}
                                            />
                                            {!collapsed && label}
                                        </div>
                                        {!collapsed && active && (
                                            <ChevronRight size={11} style={{ color: "var(--color-ink)" }} />
                                        )}
                                    </Link>
                                );
                            })}
                        </div>
                        {si < navSections.length - 1 && (
                            <div
                                className="mt-3"
                                style={{ height: 1, background: "var(--color-hairline-soft)" }}
                            />
                        )}
                    </div>
                ))}
            </nav>

            {/* Footer */}
            <div className="px-3 py-4" style={{ borderTop: "1px solid var(--color-hairline)" }}>
                <ConsoleUserMenu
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

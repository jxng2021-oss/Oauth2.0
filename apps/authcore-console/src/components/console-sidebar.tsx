"use client";

import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import {
    LayoutDashboard,
    AppWindow,
    BookOpen,
    PanelLeftClose,
    PanelLeftOpen,
    Settings,
    Users,
    ScrollText,
    KeyRound,
    Webhook,
    BarChart3,
    ArrowLeft,
    Building2,
    X,
    Fingerprint,
    Laptop,
    Link2,
    KeySquare,
    ShieldCheck,
    Users2,
    Sparkles,
    ArrowUpRight,
    type LucideIcon,
} from "lucide-react";
import { ConsoleLogo } from "./console-logo";
import { ConsoleUserMenu } from "./console-user-menu";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { useAuth } from "@/hooks/use-auth";
import { useAppSummary } from "@/lib/app-summary";
import { DOCS_URL } from "@/lib/links";

interface NavItem {
    href: string;
    label: string;
    icon: LucideIcon;
    exact?: boolean;
    external?: boolean;
}

interface NavSection {
    label?: string;
    items: NavItem[];
}

interface ConsoleSidebarProps {
    collapsed: boolean;
    onToggle: () => void;
    isDesktop: boolean;
    mobileOpen: boolean;
    onNavigate: () => void;
}

function workspaceNav(): NavSection[] {
    return [
        {
            items: [
                { href: "/overview", label: "Overview", icon: LayoutDashboard, exact: true },
                { href: "/applications", label: "Applications", icon: AppWindow },
                { href: "/organisations", label: "Organisations", icon: Building2 },
            ],
        },
        {
            label: "Resources",
            items: [
                { href: DOCS_URL, label: "Documentation", icon: BookOpen, external: true },
                { href: "/upgrade", label: "Plans", icon: Sparkles },
            ],
        },
    ];
}

function applicationNav(base: string): NavSection[] {
    return [
        {
            items: [{ href: base, label: "Configuration", icon: Settings, exact: true }],
        },
        {
            label: "Identity",
            items: [
                { href: `${base}/users`, label: "Users", icon: Users },
                { href: `${base}/roles-permissions`, label: "Roles & permissions", icon: ShieldCheck },
                { href: `${base}/groups`, label: "Groups", icon: Users2 },
            ],
        },
        {
            label: "Security",
            items: [
                { href: `${base}/security`, label: "MFA & passkeys", icon: Fingerprint },
                { href: `${base}/sessions`, label: "Sessions", icon: Laptop },
                { href: `${base}/oauth-clients`, label: "OAuth clients", icon: Link2 },
                { href: `${base}/signing-keys`, label: "Signing keys", icon: KeySquare },
            ],
        },
        {
            label: "Monitoring",
            items: [
                { href: `${base}/audit-logs`, label: "Audit logs", icon: ScrollText },
                { href: `${base}/usage`, label: "Usage", icon: BarChart3 },
            ],
        },
        {
            label: "Integrations",
            items: [
                { href: `${base}/api-keys`, label: "API keys", icon: KeyRound },
                { href: `${base}/webhooks`, label: "Webhooks", icon: Webhook },
            ],
        },
    ];
}

function NavLink({
    item,
    active,
    collapsed,
    onNavigate,
}: {
    item: NavItem;
    active: boolean;
    collapsed: boolean;
    onNavigate: () => void;
}) {
    const { href, label, icon: Icon, external } = item;
    const className =
        "relative flex items-center gap-2.5 rounded-lg transition-colors hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]";
    const style: React.CSSProperties = {
        padding: collapsed ? "8px 0" : "7px 10px",
        justifyContent: collapsed ? "center" : "flex-start",
        fontSize: 13,
        background: active ? "var(--color-surface-soft)" : undefined,
        color: active ? "var(--color-ink)" : "var(--color-body)",
        fontWeight: active ? 500 : 400,
    };
    const content = (
        <>
            {active && (
                <span
                    aria-hidden
                    className="absolute rounded-full"
                    style={{ left: collapsed ? 4 : -8, top: 8, bottom: 8, width: 2, background: "var(--brand)" }}
                />
            )}
            <Icon size={15} style={{ flexShrink: 0, color: active ? "var(--color-ink)" : "var(--color-muted)" }} />
            {!collapsed && <span className="flex-1 truncate">{label}</span>}
            {!collapsed && external && <ArrowUpRight size={12} style={{ color: "var(--color-muted-soft)" }} />}
        </>
    );

    if (external) {
        return (
            <a
                href={href}
                target="_blank"
                rel="noreferrer"
                title={collapsed ? label : undefined}
                className={className}
                style={style}
            >
                {content}
            </a>
        );
    }
    return (
        <Link
            href={href}
            onClick={onNavigate}
            title={collapsed ? label : undefined}
            aria-current={active ? "page" : undefined}
            className={className}
            style={style}
        >
            {content}
        </Link>
    );
}

export function ConsoleSidebar({ collapsed, onToggle, isDesktop, mobileOpen, onNavigate }: ConsoleSidebarProps) {
    const pathname = usePathname();
    const params = useParams();
    const { user, logout } = useAuth();

    // Anywhere under /applications/[id]/… the sidebar switches to that application's own nav.
    const applicationId = pathname.startsWith("/applications/") ? (params.id as string | undefined) : undefined;
    const app = useAppSummary(applicationId);
    const base = applicationId ? `/applications/${applicationId}` : null;
    const sections = base ? applicationNav(base) : workspaceNav();

    const initials =
        [user?.givenName?.[0], user?.familyName?.[0]].filter(Boolean).join("").toUpperCase() ||
        user?.username?.[0]?.toUpperCase() ||
        "?";
    const displayName = user?.givenName
        ? `${user.givenName}${user.familyName ? " " + user.familyName : ""}`
        : (user?.username ?? "Account");

    const width = isDesktop && collapsed ? "var(--sidebar-w-collapsed)" : "var(--sidebar-w)";

    return (
        <aside
            className="shrink-0 flex flex-col"
            aria-label="Console navigation"
            style={{
                width,
                height: "100vh",
                position: "fixed",
                top: 0,
                left: 0,
                background: "var(--color-canvas)",
                borderRight: "1px solid var(--color-hairline)",
                transition: "width 0.2s ease, transform 0.25s cubic-bezier(0.2, 0.7, 0.2, 1)",
                transform: !isDesktop && !mobileOpen ? "translateX(-100%)" : "translateX(0)",
                zIndex: 30,
            }}
        >
            {/* Logo + collapse */}
            <div
                className="flex items-center shrink-0"
                style={{
                    height: "var(--topbar-h)",
                    padding: collapsed ? 0 : "0 12px 0 18px",
                    justifyContent: collapsed ? "center" : "space-between",
                }}
            >
                {!collapsed && (
                    <Link href="/overview" onClick={onNavigate} aria-label="Console home">
                        <ConsoleLogo size="sm" />
                    </Link>
                )}
                <button
                    type="button"
                    onClick={isDesktop ? onToggle : onNavigate}
                    aria-label={isDesktop ? (collapsed ? "Expand sidebar" : "Collapse sidebar") : "Close navigation"}
                    title={isDesktop ? (collapsed ? "Expand sidebar" : "Collapse sidebar") : "Close navigation"}
                    className="btn-ghost"
                    style={{ width: 30, minHeight: 30, padding: 0 }}
                >
                    {!isDesktop ? (
                        <X size={15} />
                    ) : collapsed ? (
                        <PanelLeftOpen size={15} />
                    ) : (
                        <PanelLeftClose size={15} />
                    )}
                </button>
            </div>

            {/* Workspace */}
            <div className="shrink-0" style={{ padding: collapsed ? "4px 10px 10px" : "4px 10px 12px" }}>
                <WorkspaceSwitcher collapsed={collapsed} />
            </div>

            {/* Application context */}
            {base && (
                <div className="shrink-0" style={{ padding: collapsed ? "0 10px 8px" : "0 10px 10px" }}>
                    <Link
                        href="/applications"
                        onClick={onNavigate}
                        title="All applications"
                        className="flex items-center gap-2 rounded-lg transition-colors hover:text-[var(--color-ink)]"
                        style={{
                            padding: collapsed ? "6px 0" : "4px 10px",
                            justifyContent: collapsed ? "center" : "flex-start",
                            fontSize: 12,
                            color: "var(--color-muted)",
                        }}
                    >
                        <ArrowLeft size={13} />
                        {!collapsed && "All applications"}
                    </Link>
                    {!collapsed && (
                        <div
                            className="mt-2 flex items-center gap-2.5 rounded-lg"
                            style={{
                                padding: "9px 10px",
                                background: "var(--color-surface-soft)",
                                border: "1px solid var(--color-hairline)",
                            }}
                        >
                            <div
                                className="shrink-0 flex items-center justify-center overflow-hidden"
                                style={{
                                    width: 26,
                                    height: 26,
                                    borderRadius: 7,
                                    background: "var(--color-surface-card)",
                                    fontSize: 12,
                                    fontWeight: 600,
                                    color: "var(--color-ink)",
                                }}
                            >
                                {app?.logoUri ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={app.logoUri} alt="" className="w-full h-full object-cover" />
                                ) : (
                                    (app?.name[0]?.toUpperCase() ?? "…")
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div
                                    className="text-[13px] truncate"
                                    style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                >
                                    {app?.name ?? "Loading…"}
                                </div>
                                {app && (
                                    <div
                                        className="flex items-center gap-1.5 mono"
                                        style={{ fontSize: 10, color: "var(--color-muted)" }}
                                    >
                                        <span
                                            className="status-dot"
                                            style={{
                                                width: 6,
                                                height: 6,
                                                background: app.isActive ? "var(--brand)" : "var(--color-warning)",
                                            }}
                                        />
                                        {app.isActive ? "Active" : "Deactivated"}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Nav */}
            <nav
                className="flex-1 overflow-y-auto overflow-x-hidden"
                style={{ padding: collapsed ? "4px 10px 16px" : "4px 18px 16px" }}
            >
                {sections.map((section, si) => (
                    <div key={section.label ?? si} style={{ marginTop: si === 0 ? 0 : 18 }}>
                        {section.label && !collapsed && (
                            <div className="eyebrow" style={{ padding: "0 10px 6px", fontSize: 10 }}>
                                {section.label}
                            </div>
                        )}
                        {section.label && collapsed && (
                            <div className="mx-2 mb-2" style={{ height: 1, background: "var(--color-hairline)" }} />
                        )}
                        <div className="flex flex-col gap-0.5">
                            {section.items.map((item) => {
                                const active =
                                    !item.external &&
                                    (item.exact ? pathname === item.href : pathname.startsWith(item.href));
                                return (
                                    <NavLink
                                        key={item.href}
                                        item={item}
                                        active={active}
                                        collapsed={collapsed}
                                        onNavigate={onNavigate}
                                    />
                                );
                            })}
                        </div>
                    </div>
                ))}
            </nav>

            {/* Account */}
            <div className="shrink-0" style={{ padding: 10, borderTop: "1px solid var(--color-hairline)" }}>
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

"use client"

import { useEffect, useState } from "react";
import { Bell, HelpCircle, Menu } from "lucide-react";
import { ConsoleSidebar } from "@/components/console-sidebar";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { GlobalSearch } from "@/components/global-search";

function HeaderIconButton({ icon }: { icon: React.ReactNode }) {
    return (
        <button
            type="button"
            className="shrink-0 flex items-center justify-center rounded-lg transition-colors"
            style={{ width: 30, height: 30, color: "var(--text-secondary)" }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-soft)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
        >
            {icon}
        </button>
    );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {

    const [collapsed, setCollapsed] = useState(false);
    // Below this width the sidebar becomes a slide-in drawer over the content instead of an
    // always-visible column — there isn't room for both a sidebar and a usable content area.
    const [isDesktop, setIsDesktop] = useState(true);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);

    useEffect(() => {
        const mql = window.matchMedia("(min-width: 768px)");
        const update = () => setIsDesktop(mql.matches);
        update();
        mql.addEventListener("change", update);
        return () => mql.removeEventListener("change", update);
    }, []);

    // Closing the drawer on every route change is handled by ConsoleSidebar's own links
    // (see onNavigate), not here — this only needs to reset if the viewport grows past mobile.
    useEffect(() => {
        if (isDesktop) setMobileNavOpen(false);
    }, [isDesktop]);

    const sidebarWidth = collapsed ? 72 : 232;

    return (
        <div className="min-h-screen flex" style={{ position: "relative", zIndex: 1 }}>
        <ConsoleSidebar
            collapsed={isDesktop && collapsed}
            onToggle={() => setCollapsed((c) => !c)}
            isDesktop={isDesktop}
            mobileOpen={mobileNavOpen}
            onNavigate={() => setMobileNavOpen(false)}
        />
        {!isDesktop && mobileNavOpen && (
            <div
                onClick={() => setMobileNavOpen(false)}
                style={{ position: "fixed", inset: 0, background: "rgba(17,17,17,0.4)", zIndex: 9 }}
            />
        )}
        <div
            className="flex-1 flex flex-col min-h-screen overflow-x-hidden"
            style={{ marginLeft: isDesktop ? sidebarWidth : 0, transition: "margin-left 0.2s ease" }}
        >
            <div
                className="shrink-0 flex items-center justify-between gap-2 h-14 px-3 md:px-4"
                style={{ borderBottom: "1px solid var(--color-hairline)", background: "var(--color-canvas)" }}
            >
                <div className="flex items-center gap-2 min-w-0">
                    {!isDesktop && (
                        <button
                            type="button"
                            aria-label="Open navigation"
                            onClick={() => setMobileNavOpen(true)}
                            className="shrink-0 flex items-center justify-center rounded-lg"
                            style={{ width: 30, height: 30, color: "var(--text-secondary)" }}
                        >
                            <Menu size={18} />
                        </button>
                    )}
                    <WorkspaceSwitcher />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <GlobalSearch />
                    <HeaderIconButton icon={<Bell size={16} />} />
                    <HeaderIconButton icon={<HelpCircle size={16} />} />
                </div>
            </div>
            {children}
        </div>
        </div>
    );
}

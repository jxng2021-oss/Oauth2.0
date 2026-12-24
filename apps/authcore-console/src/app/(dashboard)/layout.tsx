"use client";

import { useEffect, useState } from "react";
import { BookOpen, Menu } from "lucide-react";
import { ConsoleSidebar } from "@/components/console-sidebar";
import { GlobalSearch } from "@/components/global-search";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { DOCS_URL } from "@/lib/links";

const COLLAPSE_KEY = "authcore-sidebar-collapsed";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    const [collapsed, setCollapsed] = useState(false);
    // Below this width the sidebar becomes a slide-in drawer over the content instead of an
    // always-visible column — there isn't room for both a sidebar and a usable content area.
    const [isDesktop, setIsDesktop] = useState(true);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);

    // Remembered between visits. Restored after mount (not in useState) so the server and
    // first client render agree.
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (localStorage.getItem(COLLAPSE_KEY) === "1") setCollapsed(true);
    }, []);

    useEffect(() => {
        const mql = window.matchMedia("(min-width: 900px)");
        const update = () => {
            setIsDesktop(mql.matches);
            if (mql.matches) setMobileNavOpen(false);
        };
        update();
        mql.addEventListener("change", update);
        return () => mql.removeEventListener("change", update);
    }, []);

    const toggle = () => {
        setCollapsed((c) => {
            localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
            return !c;
        });
    };

    const sidebarCollapsed = isDesktop && collapsed;
    const offset = !isDesktop ? 0 : sidebarCollapsed ? "var(--sidebar-w-collapsed)" : "var(--sidebar-w)";

    return (
        <div
            className="min-h-screen flex"
            style={{ position: "relative", zIndex: 1, background: "var(--color-canvas)" }}
        >
            <ConsoleSidebar
                collapsed={sidebarCollapsed}
                onToggle={toggle}
                isDesktop={isDesktop}
                mobileOpen={mobileNavOpen}
                onNavigate={() => setMobileNavOpen(false)}
            />
            {!isDesktop && mobileNavOpen && (
                <div
                    onClick={() => setMobileNavOpen(false)}
                    aria-hidden
                    style={{ position: "fixed", inset: 0, background: "var(--overlay)", zIndex: 25 }}
                />
            )}
            <div
                className="flex-1 flex flex-col min-h-screen min-w-0"
                style={{ marginLeft: offset, transition: "margin-left 0.2s ease" }}
            >
                <header
                    className="shrink-0 sticky top-0 flex items-center justify-between gap-3 px-3 md:px-6"
                    style={{
                        height: "var(--topbar-h)",
                        zIndex: 20,
                        borderBottom: "1px solid var(--color-hairline)",
                        background: "color-mix(in srgb, var(--color-canvas) 82%, transparent)",
                        backdropFilter: "blur(12px)",
                        WebkitBackdropFilter: "blur(12px)",
                    }}
                >
                    <div className="flex items-center gap-2 min-w-0">
                        {!isDesktop && (
                            <button
                                type="button"
                                aria-label="Open navigation"
                                onClick={() => setMobileNavOpen(true)}
                                className="btn-ghost shrink-0"
                                style={{ width: 34, minHeight: 34, padding: 0 }}
                            >
                                <Menu size={17} />
                            </button>
                        )}
                        <Breadcrumbs />
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <GlobalSearch />
                        <a
                            href={DOCS_URL}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-ghost hidden sm:inline-flex"
                            style={{ minHeight: 32, padding: "0 10px", fontSize: 12.5 }}
                        >
                            <BookOpen size={14} />
                            Docs
                        </a>
                    </div>
                </header>
                <main className="flex-1 min-w-0">{children}</main>
            </div>
        </div>
    );
}

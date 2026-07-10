"use client"

import { useState } from "react";
import { Bell, HelpCircle } from "lucide-react";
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

    const sidebarWidth = collapsed ? 72 : 232;

    return (
        <div className="min-h-screen flex" style={{ position: "relative", zIndex: 1 }}>
        <ConsoleSidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
        <div
            className="flex-1 flex flex-col min-h-screen overflow-x-hidden"
            style={{ marginLeft: sidebarWidth, transition: "margin-left 0.2s ease" }}
        >
            <div
                className="shrink-0 flex items-center justify-between h-14 px-4"
                style={{ borderBottom: "1px solid var(--color-hairline)", background: "var(--color-canvas)" }}
            >
                <WorkspaceSwitcher />
                <div className="flex items-center gap-2" style={{ marginRight: 210 }}>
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

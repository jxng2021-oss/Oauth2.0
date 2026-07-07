"use client"

import { useState } from "react";
import { ConsoleSidebar } from "@/components/console-sidebar";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";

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
                className="shrink-0 flex items-center h-14 px-4"
                style={{ borderBottom: "1px solid var(--color-hairline)", background: "var(--color-canvas)" }}
            >
                <WorkspaceSwitcher />
            </div>
            {children}
        </div>
        </div>
    );
}

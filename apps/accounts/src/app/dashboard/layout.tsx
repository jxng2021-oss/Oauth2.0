"use client"

import { useState, type ReactNode } from "react";
import { Sidebar } from "@/components/dashboard/sidebar";

export default function DashboardLayout({ children }: { children: ReactNode}) {

    const [collapsed, setCollapsed] = useState(false);

    return (
        <div
            className="min-h-screen flex"
            style={{ zIndex: 1, position: "relative" }}
        >
        <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
            <div
                className="flex-1 flex flex-col min-h-screen overflow-x-hidden"
                style={{ marginLeft: collapsed ? 72 : 240, transition: "margin-left 0.2s ease" }}
            >
                {children}
            </div>
        </div>
    );
}

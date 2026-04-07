import type { ReactNode } from "react";
import { ConsoleSidebar } from "@/components/console-sidebar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {

    return (
        <div className="min-h-screen flex" style={{ position: "relative", zIndex: 1 }}>
        <ConsoleSidebar />
        <div className="flex-1 flex flex-col min-h-screen overflow-x-hidden">
            {children}
        </div>
        </div>
    );
}
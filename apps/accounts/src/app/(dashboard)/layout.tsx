import type { ReactNode } from "react";
import { Sidebar } from "@/components/dashboard/sidebar";

export default function DashboardLayout({ children }: { children: ReactNode}) {
    
    return (
        <div
            className="min-h-screen flex"
            style={{ zIndex: 1, position: "relative" }}
        >
        <Sidebar />
            <div className="flex-1 flex flex-col min-h-screen overflow-x-hidden">
                {children}
            </div>
        </div>
    );
}
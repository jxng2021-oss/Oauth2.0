import type { ReactNode } from "react";

export default function OAuthLayout({ children }: { children: ReactNode }) {

    return (
        <div
        className="relative min-h-screen flex items-center justify-center p-4"
        style={{ zIndex: 1 }}
        >
        {children}
        </div>
    );
}
// app/(marketing)/layout.tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "AuthCore - OAuth 2.0 Authorization Server",
    description: "Production-grade OAuth 2.0 / OIDC Authorization Server built from scratch",
};

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className="min-h-screen" style={{ background: "var(--color-canvas)" }}>
            {children}
        </div>
    );
}

import type { Metadata } from "next";
import { LandingHead, landingFonts } from "@/components/landing/landing-head";

export const metadata: Metadata = {
    title: "AuthCore Console - Developer Console for Your Identity Platform",
    description:
        "Manage users, roles, and passkeys. Register OAuth clients and rotate signing keys. Organize teams into workspaces. All from one console.",
};

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className={`min-h-screen ${landingFonts}`} style={{ background: "var(--lp-page-bg, #ffffff)" }}>
            <LandingHead />
            {children}
        </div>
    );
}

import { LandingHead, landingFonts } from "@/components/landing/landing-head";
import AuthShell from "@/components/landing/auth-shell";

// Sign-in and sign-up share the marketing site's look: its typefaces, its light/dark theme (and
// the theme-switch transition) and the hero's tile relief, inside a split layout (auth-shell).
export default function AuthLayout({ children }: { children: React.ReactNode }) {
    return (
        <div className={landingFonts} style={{ background: "var(--lp-page-bg, #ffffff)" }}>
            <LandingHead />
            <AuthShell>{children}</AuthShell>
        </div>
    );
}

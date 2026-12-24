import type { Metadata } from "next";
import { AuthProvider } from "@/context/auth-context";
import { WorkspaceProvider } from "@/context/workspace-context";
import { MOTION_INIT, THEME_INIT as LANDING_THEME_INIT } from "@/components/landing/landing-scripts";
import "./globals.css";

export const metadata: Metadata = {
    title: "Authcore Console",
    description: "AuthCore developer console",
    icons: [
        {
            url: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10",
            href: "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10",
        },
    ],
};

// Applies the persisted theme to <html> before first paint, on every page load —
// not just when the settings modal happens to mount. Without this, a full page
// navigation (e.g. switching workspace) drops back to the light-mode default
// because data-theme was never set on the fresh document.
const THEME_INIT_SCRIPT = `
(function() {
    try {
        var theme = localStorage.getItem("authcore-theme") || "dark";
        var resolved = theme === "system"
            ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
            : theme;
        document.documentElement.setAttribute("data-theme", resolved);
    } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" suppressHydrationWarning>
            <head>
                <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
                {/* Marketing + sign-in pages: their light/dark theme and reveal-motion flags, set before
                first paint (see components/landing/landing-scripts.ts). */}
                <script dangerouslySetInnerHTML={{ __html: LANDING_THEME_INIT }} />
                <script dangerouslySetInnerHTML={{ __html: MOTION_INIT }} />
            </head>
            <body>
                <AuthProvider>
                    <WorkspaceProvider>{children}</WorkspaceProvider>
                </AuthProvider>
            </body>
        </html>
    );
}

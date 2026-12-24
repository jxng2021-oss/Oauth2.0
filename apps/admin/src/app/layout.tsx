import type { Metadata } from "next";
import { AuthProvider } from "@/context/auth-context";
import "./globals.css";

export const metadata: Metadata = {
    title: "AuthCore Admin",
    description: "AuthCore internal administration",
};

// Unlike the Console/Accounts apps, the Admin app defaults to light regardless of the OS
// theme preference — it only switches to dark once an administrator explicitly picks it in
// Settings (see /settings), at which point this reads that persisted choice back.
const THEME_INIT_SCRIPT = `
(function() {
    try {
        var theme = localStorage.getItem("authcore-theme") || "light";
        document.documentElement.setAttribute("data-theme", theme);
    } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <html lang="en" suppressHydrationWarning>
            <head>
                <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
            </head>
            <body>
                <AuthProvider>{children}</AuthProvider>
            </body>
        </html>
    );
}

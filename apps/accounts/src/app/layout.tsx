import type { Metadata } from "next";
import { AuthProvider } from "@/context/auth-context";
import "./globals.css"

export const metadata: Metadata = {
    title: "AuthCore",
    description: "Manage your AuthCore account",
    icons: [
        {
            url: 'https://www.elizabethclohosey.com/assets/images/projects/authCore.webp',
            href: 'https://www.elizabethclohosey.com/assets/images/projects/authCore.webp',
        },
    ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {

    return (
        <html lang="en">
        <body>
            <AuthProvider>{children}</AuthProvider>
        </body>
        </html>
    );
}
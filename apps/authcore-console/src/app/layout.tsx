import type { Metadata } from "next";
import { AuthProvider } from "@/context/auth-context";
import "./globals.css"

export const metadata: Metadata = {
    title: "Authcore Console",
    description: "AuthCore developer console",
    icons: [
        {
            url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Oauth_logo.svg/960px-Oauth_logo.svg.png',
            href: 'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d2/Oauth_logo.svg/960px-Oauth_logo.svg.png',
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
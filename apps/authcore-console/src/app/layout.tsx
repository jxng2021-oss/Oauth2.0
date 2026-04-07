import type { Metadata } from "next";
import { AuthProvider } from "@/context/auth-context";
import "./globals.css"

export const metadata: Metadata = {
    title: "Authcore Console",
    description: "AuthCore developer console",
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
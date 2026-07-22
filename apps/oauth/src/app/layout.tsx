import type { Metadata } from "next";
import "./globals.css"
import { CsrfInit } from "@/lib/csrf"

export const metadata: Metadata = {
    title: "Sign in - AuthCore",
    description: "AuthCore hosted authorization pages",
    icons: [
        {
            url: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10',
            href: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10',
        },
    ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {

    return (
        <html lang="en">
        <body>
            <CsrfInit />
            <div
            className="relative min-h-screen flex items-center justify-center p-4"
            style={{ zIndex: 1 }}
            >
            {children}
            </div>
        </body>
        </html>
    );
}

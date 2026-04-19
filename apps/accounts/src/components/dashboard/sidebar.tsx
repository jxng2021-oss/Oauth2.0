"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Home, User, ShieldCheck, KeyRound, AppWindow, Database, Users, Wallet, LogOut, Key, Monitor, ScrollText, Bell } from "lucide-react"
import { AuthCoreLogo } from "../authcore-logo"
import { useAuth } from "@/hooks/use-auth"

const NAV_SECTIONS = [
    {
        items: [
            { href: "/dashboard", label: "Home", icon: Home },
            { href: "/dashboard/personal-info", label: "Personal info", icon: User },
            { href: "/dashboard/security", label: "Security", icon: ShieldCheck },
            { href: "/dashboard/sign-in-and-password", label: "Sign-in & password", icon: KeyRound }
        ],
    },
    {
        label: "Security",
        items: [
            { href: "/dashboard/sessions", label: "Sessions & devices", icon: Monitor },  
            { href: "/dashboard/activity", label: "Activity log (Not Ready)", icon: ScrollText },    
        ],
    },
    {
        label: "Privacy",
        items: [
            { href: "/dashboard/third-party-apps", label: "Third-party apps (Not Ready)", icon: AppWindow },
            { href: "/dashboard/people-and-sharing", label: "People & Sharing (Not Ready)", icon: Users },
        ],
    },
    {
        items: [
            { href: "/dashboard/wallet", label: "Wallet (Not Ready)", icon: Wallet },
        ],
    },
    {
        label: "Preferences",
        items: [
            { href: "/dashboard/notifications", label: "Notifications (Not Ready)", icon: Bell }, 
            { href: "/dashboard/data-and-privacy", label: "Data & Privacy (Not Ready)", icon: Database },
        ],
    },
    {
        label: "OAuth",
        items: [
            { href: process.env.NEXT_PUBLIC_AUTHCORE_CONSOLE || "https://oauth-console.onrender.com", label: "Developer Console", icon: Key}
        ]
    }
];

export function Sidebar() {

    const pathName = usePathname();
    const { user, logout } = useAuth();

    const initials = [user?.givenName?.[0], user?.familyName?.[0]]
        .filter(Boolean)
        .join("")
        .toUpperCase() || user?.username?.[0]?.toUpperCase() || "?";

    const displayName = user?.givenName ? `${user.givenName}${user.familyName ? " " + user.familyName : ""}` : user?.username ?? "Account";

    return (
        <aside
        className="w-60 shrink-0 flex flex-col min-h-screen sticky top-0"
        style={{
            background: "rgba(255,255,255,0.02)",
            borderRight: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        {/* Logo */}
        <div
            className="px-4 py-4"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
        >
            <AuthCoreLogo size="sm" />
        </div>

        {/* Nav */}
        <nav className="flex-1 px-2 py-4 space-y-4 overflow-y-auto">
            {NAV_SECTIONS.map((section, si) => (
            <div key={si}>
                {section.label && (
                <p
                    className="text-[11px] font-medium px-2 mb-2 tracking-wider uppercase"
                    style={{ color: "rgba(255,255,255,0.25)" }}
                >
                    {section.label}
                </p>
                )}
                <div className="space-y-0.5">
                {section.items.map(({ href, label, icon: Icon }) => {
                    const active = pathName === href;
                    return (
                    <Link
                        key={href}
                        href={href}
                        className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-all"
                        style={{
                        background: active
                            ? "rgba(99,102,241,0.12)"
                            : "transparent",
                        color: active
                            ? "rgba(255,255,255,0.95)"
                            : "rgba(255,255,255,0.45)",
                        fontWeight: active ? 500 : 400,
                        }}
                    >
                        <Icon
                        size={15}
                        style={{
                            color: active ? "#6366f1" : "rgba(255,255,255,0.3)",
                            flexShrink: 0,
                        }}
                        />
                        {label}
                    </Link>
                    );
                })}
                </div>
                {si < NAV_SECTIONS.length - 1 && (
                <div
                    className="mt-4"
                    style={{ height: 1, background: "rgba(255,255,255,0.05)" }}
                />
                )}
            </div>
            ))}
        </nav>

        {/* Footer */}
        <div
            className="px-3 py-4"
            style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}
        >
            <div className="flex items-center gap-2.5 px-2 py-2 rounded-lg mb-1">
            <div
                className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                style={{ background: "#6366f1", color: "white" }}
            >
                {initials}
            </div>
            <div className="flex-1 min-w-0">
                <p
                className="text-xs font-medium truncate"
                style={{ color: "rgba(255,255,255,0.8)" }}
                >
                {displayName}
                </p>
                <p
                className="text-xs truncate"
                style={{ color: "rgba(255,255,255,0.3)" }}
                >
                {user?.email ?? ""}
                </p>
            </div>
            </div>
            <button
            onClick={logout}
            className="flex items-center gap-2 w-full px-2.5 py-2 rounded-lg text-sm transition-all"
            style={{ color: "rgba(255,255,255,0.35)" }}
            onMouseEnter={(e) => {
                e.currentTarget.style.color = "#f87171";
                e.currentTarget.style.background = "rgba(248,113,113,0.08)";
            }}
            onMouseLeave={(e) => {
                e.currentTarget.style.color = "rgba(255,255,255,0.35)";
                e.currentTarget.style.background = "transparent";
            }}
            >
            <LogOut size={14} />
            Sign out
            </button>
        </div>
        </aside>
    );
}
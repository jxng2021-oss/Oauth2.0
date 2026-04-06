"use client"

import { Shield, Eye, Download, Trash2 } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import Link from "next/link"

function PrivacyCard({ icon, title, description, action, href, danger }: { icon: React.ReactNode; title: string; description: string; action: string; href?: string; danger?: boolean }) {

    return (
        <div
        className="rounded-xl p-5 flex items-start justify-between gap-4"
        style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        <div className="flex items-start gap-3 flex-1">
            <div
            className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5"
            style={{
                background: danger
                ? "rgba(248,113,113,0.08)"
                : "rgba(99,102,241,0.08)",
            }}
            >
            {icon}
            </div>
            <div>
            <p
                className="text-sm font-medium mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                {title}
            </p>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {description}
            </p>
            </div>
        </div>
        {href ? (
            <Link
            href={href}
            className="text-xs px-3 py-1.5 rounded-lg flex-shrink-0 transition-colors"
            style={{
                border: `1px solid ${
                danger
                    ? "rgba(248,113,113,0.2)"
                    : "rgba(99,102,241,0.2)"
                }`,
                color: danger ? "#f87171" : "var(--accent)",
            }}
            >
            {action}
            </Link>
        ) : (
            <button
            className="text-xs px-3 py-1.5 rounded-lg flex-shrink-0 transition-colors"
            style={{
                border: `1px solid ${
                danger
                    ? "rgba(248,113,113,0.2)"
                    : "rgba(99,102,241,0.2)"
                }`,
                color: danger ? "#f87171" : "var(--accent)",
            }}
            >
            {action}
            </button>
        )}
        </div>
    );
}

export default function DataAndPrivacyPage() {

    const { user } = useAuth();
    if (!user) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-8 max-w-2xl animate-fade-up">
            <div className="mb-8">
            <h1
                className="text-2xl font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                Data & privacy
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Control your data and understand how AuthCore uses your information
            </p>
            </div>

            <div className="space-y-3">
            <PrivacyCard
                icon={<Eye size={15} style={{ color: "var(--accent)" }} />}
                title="What data AuthCore stores"
                description="AuthCore stores your email, username, profile information, and a record of apps you've authorised. We never store your passwords in plain text."
                action="Learn more"
            />
            <PrivacyCard
                icon={<Shield size={15} style={{ color: "var(--accent)" }} />}
                title="Connected app permissions"
                description="Review and manage what data each connected app can access. You can revoke access at any time."
                action="Manage apps"
                href="/third-party-apps"
            />
            <PrivacyCard
                icon={<Download size={15} style={{ color: "var(--accent)" }} />}
                title="Download your data"
                description="Request a copy of your AuthCore account data including profile information and activity history."
                action="Request export"
            />
            <PrivacyCard
                icon={<Trash2 size={15} style={{ color: "#f87171" }} />}
                title="Delete your account"
                description="Permanently delete your AuthCore account and all associated data. This action cannot be undone."
                action="Delete account"
                danger
            />
            </div>

            <div
            className="rounded-xl p-5 mt-6"
            style={{
                background: "rgba(99,102,241,0.04)",
                border: "1px solid rgba(99,102,241,0.1)",
            }}
            >
            <p
                className="text-xs"
                style={{ color: "var(--text-secondary)", lineHeight: 1.7 }}
            >
                AuthCore is built with privacy in mind. Your credentials are hashed
                and salted — we cannot see your password. OAuth tokens are stored as
                SHA-256 hashes. All security events are logged for your protection.
            </p>
            </div>
        </div>
        </AuthGuard>
    );
}
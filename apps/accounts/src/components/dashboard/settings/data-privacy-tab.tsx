"use client";

import { Shield, Eye, Download, Trash2 } from "lucide-react";
import Link from "next/link";

function PrivacyCard({
    icon,
    title,
    description,
    action,
    href,
    danger,
    onNavigate,
}: {
    icon: React.ReactNode;
    title: string;
    description: string;
    action: string;
    href?: string;
    danger?: boolean;
    onNavigate?: () => void;
}) {
    return (
        <div className="card-mockup p-5 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 flex-1">
                <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                    style={{ background: danger ? "var(--color-error-bg)" : "var(--color-surface-card)" }}
                >
                    {icon}
                </div>
                <div>
                    <p className="text-sm font-medium mb-1" style={{ color: "var(--text-primary)" }}>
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
                    onClick={onNavigate}
                    className="text-xs px-3 py-1.5 rounded-lg shrink-0 transition-colors"
                    style={{
                        border: `1px solid ${danger ? "#fecaca" : "var(--color-hairline)"}`,
                        color: danger ? "var(--color-error)" : "var(--accent)",
                    }}
                >
                    {action}
                </Link>
            ) : (
                <button
                    className="text-xs px-3 py-1.5 rounded-lg shrink-0 transition-colors"
                    style={{
                        border: `1px solid ${danger ? "#fecaca" : "var(--color-hairline)"}`,
                        color: danger ? "var(--color-error)" : "var(--accent)",
                    }}
                >
                    {action}
                </button>
            )}
        </div>
    );
}

export function DataPrivacyTab({ onNavigate }: { onNavigate?: () => void }) {
    return (
        <div>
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
                    href="/dashboard/third-party-apps"
                    onNavigate={onNavigate}
                />
                <PrivacyCard
                    icon={<Download size={15} style={{ color: "var(--accent)" }} />}
                    title="Download your data"
                    description="Request a copy of your AuthCore account data including profile information and activity history."
                    action="Request export"
                />
                <PrivacyCard
                    icon={<Trash2 size={15} style={{ color: "var(--color-error)" }} />}
                    title="Delete your account"
                    description="Permanently delete your AuthCore account and all associated data. This action cannot be undone."
                    action="Delete account"
                    danger
                />
            </div>

            <div
                className="rounded-xl p-5 mt-6"
                style={{ background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}
            >
                <p className="text-xs" style={{ color: "var(--text-secondary)", lineHeight: 1.7 }}>
                    AuthCore is built with privacy in mind. Your credentials are hashed and salted — we cannot see your
                    password. OAuth tokens are stored as SHA-256 hashes. All security events are logged for your
                    protection.
                </p>
            </div>
        </div>
    );
}

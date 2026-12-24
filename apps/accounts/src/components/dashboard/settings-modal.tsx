"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
    X,
    Settings as SettingsIcon,
    User,
    Palette,
    Globe,
    ShieldCheck,
    Bell,
    Database,
    CreditCard,
    type LucideIcon,
} from "lucide-react";
import { GeneralTab } from "./settings/general-tab";
import { AccountTab } from "./settings/account-tab";
import { AppearanceTab } from "./settings/appearance-tab";
import { LanguageRegionTab } from "./settings/language-region-tab";
import { SecurityTab } from "./settings/security-tab";
import { DataPrivacyTab } from "./settings/data-privacy-tab";

const TABS: { id: TabId; label: string; icon: LucideIcon }[] = [
    { id: "general", label: "General", icon: SettingsIcon },
    { id: "account", label: "Account", icon: User },
    { id: "appearance", label: "Appearance", icon: Palette },
    { id: "language-region", label: "Language & Region", icon: Globe },
    { id: "security", label: "Security", icon: ShieldCheck },
    { id: "notifications", label: "Notifications", icon: Bell },
    { id: "data-privacy", label: "Data & Privacy", icon: Database },
    { id: "billing", label: "Billing", icon: CreditCard },
];

type TabId =
    | "general"
    | "account"
    | "appearance"
    | "language-region"
    | "security"
    | "notifications"
    | "data-privacy"
    | "billing";

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
    const [activeTab, setActiveTab] = useState<TabId>("general");

    useEffect(() => {
        if (!open) return;
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("keydown", handleKey);
        return () => document.removeEventListener("keydown", handleKey);
    }, [open, onClose]);

    if (!open || typeof document === "undefined") return null;

    const activeLabel = TABS.find((t) => t.id === activeTab)?.label ?? "";

    return createPortal(
        <div
            onClick={onClose}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 200,
                background: "rgba(17,17,17,0.4)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 16,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass-card"
                style={{
                    width: "100%",
                    maxWidth: 960,
                    height: "min(760px, 88vh)",
                    display: "flex",
                    overflow: "hidden",
                }}
            >
                {/* Tab list */}
                <div
                    className="shrink-0"
                    style={{
                        width: 208,
                        borderRight: "1px solid var(--color-hairline)",
                        padding: 16,
                        background: "var(--color-surface-soft)",
                        overflowY: "auto",
                    }}
                >
                    <p className="text-sm font-semibold mb-4 px-2" style={{ color: "var(--color-ink)" }}>
                        Settings
                    </p>
                    <div className="space-y-0.5">
                        {TABS.map(({ id, label, icon: Icon }) => {
                            const active = activeTab === id;
                            return (
                                <button
                                    key={id}
                                    onClick={() => setActiveTab(id)}
                                    className="flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg text-xs transition-all text-left"
                                    style={{
                                        background: active ? "var(--color-canvas)" : "transparent",
                                        color: active ? "var(--color-ink)" : "var(--color-muted)",
                                        fontWeight: active ? 600 : 400,
                                        boxShadow: active ? "0 1px 2px rgba(0,0,0,0.05)" : "none",
                                    }}
                                >
                                    <Icon
                                        size={14}
                                        style={{
                                            color: active ? "var(--color-ink)" : "var(--color-muted-soft)",
                                            flexShrink: 0,
                                        }}
                                    />
                                    {label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1 flex flex-col" style={{ minWidth: 0 }}>
                    <div
                        className="flex items-center justify-between px-6 py-4 shrink-0"
                        style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                    >
                        <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                            {activeLabel}
                        </p>
                        <button
                            onClick={onClose}
                            aria-label="Close settings"
                            className="btn-icon-circular"
                            style={{ width: 28, height: 28 }}
                        >
                            <X size={14} />
                        </button>
                    </div>
                    <div className="flex-1 overflow-y-auto px-6 py-5">
                        {activeTab === "general" && <GeneralTab />}
                        {activeTab === "account" && <AccountTab />}
                        {activeTab === "appearance" && <AppearanceTab />}
                        {activeTab === "language-region" && <LanguageRegionTab />}
                        {activeTab === "security" && <SecurityTab />}
                        {activeTab === "notifications" && <ComingSoon />}
                        {activeTab === "data-privacy" && <DataPrivacyTab onNavigate={onClose} />}
                        {activeTab === "billing" && <ComingSoon />}
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}

function ComingSoon() {
    return (
        <div className="h-full flex items-center justify-center">
            <p className="text-sm" style={{ color: "var(--color-muted)" }}>
                Coming soon.
            </p>
        </div>
    );
}

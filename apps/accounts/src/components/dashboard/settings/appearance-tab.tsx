"use client";

import { Monitor, Sun, Moon, Palette, LayoutGrid } from "lucide-react";
import { useLocalPreference } from "@/hooks/use-local-preference";
import { Section } from "./settings-ui";

const THEME_OPTIONS = [
    { id: "system", label: "System", desc: "Match your device setting", icon: Monitor },
    { id: "auto", label: "Auto", desc: "Switch by time of day", icon: Sun },
    { id: "dark", label: "Dark", desc: "Always use dark mode", icon: Moon },
] as const;

export function AppearanceTab() {
    const [theme, setTheme] = useLocalPreference<string>("authcore:pref:theme", "system");

    return (
        <div>
            <Section
                title="Theme"
                description="Appearance customization is coming soon — your preference is saved for when it ships"
            >
                <div className="grid grid-cols-3 gap-2">
                    {THEME_OPTIONS.map(({ id, label, desc, icon: Icon }) => {
                        const selected = theme === id;
                        return (
                            <button
                                key={id}
                                type="button"
                                onClick={() => setTheme(id)}
                                className="p-3 rounded-lg text-left transition-all"
                                style={{
                                    background: selected ? "var(--color-surface-card)" : "var(--color-canvas)",
                                    border: `1px solid ${selected ? "var(--color-ink)" : "var(--border)"}`,
                                }}
                            >
                                <Icon
                                    size={15}
                                    style={{ color: selected ? "var(--color-ink)" : "var(--text-tertiary)" }}
                                />
                                <p
                                    className="text-xs font-medium mt-2 mb-0.5"
                                    style={{ color: selected ? "var(--text-primary)" : "var(--text-secondary)" }}
                                >
                                    {label}
                                </p>
                                <p className="text-xs" style={{ color: "var(--text-tertiary)", fontSize: 10 }}>
                                    {desc}
                                </p>
                            </button>
                        );
                    })}
                </div>
            </Section>

            <Section title="Accent color" description="Coming soon">
                <div className="flex items-center gap-3">
                    <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)" }}
                    >
                        <Palette size={16} style={{ color: "var(--text-tertiary)" }} />
                    </div>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Custom accent colors are planned for a future release
                    </p>
                </div>
            </Section>

            <Section title="Compact mode" description="Coming soon">
                <div className="flex items-center gap-3">
                    <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)" }}
                    >
                        <LayoutGrid size={16} style={{ color: "var(--text-tertiary)" }} />
                    </div>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        A denser layout option is planned for a future release
                    </p>
                </div>
            </Section>
        </div>
    );
}

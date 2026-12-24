"use client";

import { useEffect, useState } from "react";
import { Sun, Moon, Check } from "lucide-react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";

interface Settings {
    environment: string;
    note: string;
}

type Theme = "light" | "dark";

const THEME_OPTIONS: { value: Theme; label: string; icon: typeof Sun }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
];

export default function SettingsPage() {
    const api = useApi();
    const [settings, setSettings] = useState<Settings | null>(null);
    // Defaults to light regardless of OS preference — only changes once picked here.
    const [theme, setThemeState] = useState<Theme>("light");

    useEffect(() => {
        api.get<Settings>("/internal-admin/settings")
            .then((res) => setSettings(res.data))
            .catch(() => {});
        const stored = localStorage.getItem("authcore-theme");
        if (stored === "light" || stored === "dark") setThemeState(stored);
    }, [api]);

    const setTheme = (t: Theme) => {
        setThemeState(t);
        localStorage.setItem("authcore-theme", t);
        document.documentElement.setAttribute("data-theme", t);
    };

    return (
        <div className="p-7 fade-up max-w-lg">
            <PageHeader title="Settings" description="Platform system configuration." />

            <div className="card p-5 mb-4">
                <h3 className="text-xs font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                    Appearance
                </h3>
                <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                    The Admin app defaults to light — switch to dark here if you prefer.
                </p>
                <div className="flex gap-2">
                    {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
                        const selected = theme === value;
                        return (
                            <button
                                key={value}
                                onClick={() => setTheme(value)}
                                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium"
                                style={{
                                    border: `1px solid ${selected ? "var(--color-ink)" : "var(--color-hairline)"}`,
                                    color: selected ? "var(--text-primary)" : "var(--text-secondary)",
                                }}
                            >
                                <Icon size={13} />
                                {label}
                                {selected && <Check size={12} />}
                            </button>
                        );
                    })}
                </div>
            </div>

            {settings && (
                <div className="card p-5 space-y-3 text-xs">
                    <div className="flex justify-between">
                        <span style={{ color: "var(--text-tertiary)" }}>Environment</span>
                        <span className="mono" style={{ color: "var(--text-primary)" }}>
                            {settings.environment}
                        </span>
                    </div>
                    <p
                        className="pt-2"
                        style={{ color: "var(--text-tertiary)", borderTop: "1px solid var(--color-hairline)" }}
                    >
                        {settings.note}
                    </p>
                </div>
            )}
        </div>
    );
}

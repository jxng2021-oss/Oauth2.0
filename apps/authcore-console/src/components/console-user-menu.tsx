"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
    Settings,
    CircleHelp,
    BookOpen,
    Sparkles,
    LogOut,
    Sun,
    Moon,
    Monitor,
    ChevronsUpDown,
    type LucideIcon,
} from "lucide-react";
import { ConsoleSettingsModal } from "./console-settings-modal";
import { DOCS_URL, docs } from "@/lib/links";
import { readTheme, setTheme, type Theme } from "@/lib/theme";

interface ConsoleUserMenuProps {
    displayName: string;
    email: string;
    initials: string;
    collapsed: boolean;
    onLogout: () => void;
}

const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
    { value: "dark", label: "Dark", icon: Moon },
    { value: "light", label: "Light", icon: Sun },
    { value: "system", label: "System", icon: Monitor },
];

function Initials({ initials, size = 28 }: { initials: string; size?: number }) {
    return (
        <span
            className="flex items-center justify-center shrink-0"
            style={{
                width: size,
                height: size,
                borderRadius: "50%",
                background: "var(--brand-soft)",
                border: "1px solid var(--brand-border)",
                color: "var(--accent)",
                fontSize: size * 0.38,
                fontWeight: 600,
            }}
        >
            {initials}
        </span>
    );
}

export function ConsoleUserMenu({ displayName, email, initials, collapsed, onLogout }: ConsoleUserMenuProps) {
    const [open, setOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [theme, setThemeState] = useState<Theme>("dark");
    const [position, setPosition] = useState({ top: 0, left: 0 });
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const handleClick = (e: MouseEvent) => {
            const target = e.target as Node;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        document.addEventListener("mousedown", handleClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("mousedown", handleClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    const toggleOpen = () => {
        if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            setPosition({ top: rect.top - 8, left: collapsed ? rect.right + 10 : rect.left });
            setThemeState(readTheme());
        }
        setOpen((o) => !o);
    };

    const chooseTheme = (t: Theme) => {
        setTheme(t);
        setThemeState(t);
    };

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={toggleOpen}
                aria-haspopup="menu"
                aria-expanded={open}
                className="w-full flex items-center gap-2.5 rounded-lg text-left transition-colors hover:bg-[var(--color-surface-soft)]"
                style={{
                    padding: collapsed ? "6px 0" : "6px 8px",
                    justifyContent: collapsed ? "center" : "flex-start",
                    background: open ? "var(--color-surface-soft)" : undefined,
                }}
                title={collapsed ? email : undefined}
            >
                <Initials initials={initials} />
                {!collapsed && (
                    <>
                        <span className="flex-1 min-w-0">
                            <span
                                className="block text-[13px] truncate"
                                style={{ color: "var(--color-ink)", fontWeight: 500 }}
                            >
                                {displayName}
                            </span>
                            <span className="block text-[11px] truncate" style={{ color: "var(--color-muted)" }}>
                                {email}
                            </span>
                        </span>
                        <ChevronsUpDown size={14} style={{ color: "var(--color-muted-soft)" }} />
                    </>
                )}
            </button>

            {open &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={menuRef}
                        role="menu"
                        className="glass-card animate-fade-up"
                        style={{
                            position: "fixed",
                            top: position.top,
                            left: position.left,
                            width: 248,
                            transform: "translateY(-100%)",
                            padding: 6,
                            borderRadius: 12,
                            zIndex: 100,
                        }}
                    >
                        <div
                            className="flex items-center gap-2.5 px-2.5 py-2.5 mb-1"
                            style={{ borderBottom: "1px solid var(--color-hairline)" }}
                        >
                            <Initials initials={initials} size={32} />
                            <div className="min-w-0">
                                <p
                                    className="text-[13px] truncate"
                                    style={{ color: "var(--color-ink)", fontWeight: 500 }}
                                >
                                    {displayName}
                                </p>
                                <p className="text-[11px] truncate" style={{ color: "var(--color-muted)" }}>
                                    {email}
                                </p>
                            </div>
                        </div>

                        <MenuItem
                            icon={Settings}
                            label="Account settings"
                            onClick={() => {
                                setOpen(false);
                                setSettingsOpen(true);
                            }}
                        />
                        <MenuItem icon={Sparkles} label="Plans" href="/upgrade" onClick={() => setOpen(false)} />
                        <MenuItem icon={BookOpen} label="Documentation" href={DOCS_URL} external />
                        <MenuItem icon={CircleHelp} label="Troubleshooting" href={docs("/troubleshooting")} external />

                        <div
                            className="px-2.5 pt-2.5 pb-1.5"
                            style={{ borderTop: "1px solid var(--color-hairline)", marginTop: 4 }}
                        >
                            <div className="eyebrow mb-2" style={{ fontSize: 10 }}>
                                Theme
                            </div>
                            <div
                                className="grid grid-cols-3 gap-1 p-0.5 rounded-lg"
                                style={{
                                    background: "var(--color-surface-soft)",
                                    border: "1px solid var(--color-hairline)",
                                }}
                            >
                                {THEMES.map(({ value, label, icon: Icon }) => {
                                    const selected = theme === value;
                                    return (
                                        <button
                                            key={value}
                                            type="button"
                                            onClick={() => chooseTheme(value)}
                                            aria-pressed={selected}
                                            className="flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11.5px] transition-colors"
                                            style={{
                                                background: selected ? "var(--color-panel)" : "transparent",
                                                color: selected ? "var(--color-ink)" : "var(--color-muted)",
                                                boxShadow: selected ? "0 0 0 1px var(--color-hairline)" : undefined,
                                            }}
                                        >
                                            <Icon size={12} />
                                            {label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="my-1" style={{ height: 1, background: "var(--color-hairline)" }} />

                        <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                                setOpen(false);
                                onLogout();
                            }}
                            className="flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg text-[13px] transition-colors hover:bg-[var(--color-error-bg)] hover:text-[var(--color-error-text)]"
                            style={{ color: "var(--color-body)" }}
                        >
                            <LogOut size={14} style={{ flexShrink: 0, color: "var(--color-muted)" }} />
                            Log out
                        </button>
                    </div>,
                    document.body
                )}

            <ConsoleSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        </>
    );
}

function MenuItem({
    icon: Icon,
    label,
    href,
    external,
    onClick,
}: {
    icon: LucideIcon;
    label: string;
    href?: string;
    external?: boolean;
    onClick?: () => void;
}) {
    const content: ReactNode = (
        <>
            <Icon size={14} style={{ color: "var(--color-muted)", flexShrink: 0 }} />
            <span className="flex-1">{label}</span>
            {external && (
                <span aria-hidden style={{ color: "var(--color-muted-soft)", fontSize: 11 }}>
                    ↗
                </span>
            )}
        </>
    );

    const className =
        "flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg text-[13px] transition-colors text-left hover:bg-[var(--color-surface-soft)] hover:text-[var(--color-ink)]";
    const style: React.CSSProperties = { color: "var(--color-body)" };

    if (href && external) {
        return (
            <a href={href} target="_blank" rel="noreferrer" role="menuitem" className={className} style={style}>
                {content}
            </a>
        );
    }
    if (href) {
        return (
            <Link href={href} onClick={onClick} role="menuitem" className={className} style={style}>
                {content}
            </Link>
        );
    }
    return (
        <button type="button" role="menuitem" onClick={onClick} className={className} style={style}>
            {content}
        </button>
    );
}

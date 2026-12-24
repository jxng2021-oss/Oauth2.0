"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Settings, Languages, CircleHelp, BookOpen, LogOut, type LucideIcon } from "lucide-react";
import { SettingsModal } from "./settings-modal";

interface UserMenuProps {
    displayName: string;
    email: string;
    initials: string;
    collapsed: boolean;
    onLogout: () => void;
}

export function UserMenu({ displayName, email, initials, collapsed, onLogout }: UserMenuProps) {
    const [open, setOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [position, setPosition] = useState({ top: 0, left: 0, width: 240 });
    const triggerRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;

        const handleClick = (e: MouseEvent) => {
            const target = e.target as Node;
            if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
            setOpen(false);
        };

        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, [open]);

    const toggleOpen = () => {
        if (!open && triggerRef.current) {
            const rect = triggerRef.current.getBoundingClientRect();
            setPosition({
                top: rect.top - 8,
                left: collapsed ? rect.right + 8 : rect.left,
                width: 240,
            });
        }
        setOpen((o) => !o);
    };

    return (
        <>
            <button
                ref={triggerRef}
                onClick={toggleOpen}
                className={
                    collapsed
                        ? "flex items-center justify-center w-full py-2 rounded-lg"
                        : "flex items-center gap-2.5 w-full px-2 py-2 rounded-lg text-left"
                }
                style={{ background: open ? "var(--color-surface-soft)" : "transparent" }}
                onMouseEnter={(e) => {
                    if (!open) e.currentTarget.style.background = "var(--color-surface-soft)";
                }}
                onMouseLeave={(e) => {
                    if (!open) e.currentTarget.style.background = "transparent";
                }}
                title={collapsed ? email : undefined}
            >
                <div
                    className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold shrink-0"
                    style={{ background: "var(--color-primary)", color: "var(--color-on-primary)" }}
                >
                    {initials}
                </div>
                {!collapsed && (
                    <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium truncate" style={{ color: "var(--color-ink)" }}>
                            {displayName}
                        </p>
                        <p className="text-xs truncate" style={{ color: "var(--color-muted-soft)" }}>
                            {email}
                        </p>
                    </div>
                )}
            </button>

            {open &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        ref={menuRef}
                        className="glass-card"
                        style={{
                            position: "fixed",
                            top: position.top,
                            left: position.left,
                            width: position.width,
                            transform: "translateY(-100%)",
                            padding: 6,
                            zIndex: 100,
                        }}
                    >
                        <div
                            className="px-2.5 py-2 mb-1"
                            style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                        >
                            <p className="text-xs font-medium truncate" style={{ color: "var(--color-ink)" }}>
                                {displayName}
                            </p>
                            <p className="text-xs truncate" style={{ color: "var(--color-muted-soft)" }}>
                                {email}
                            </p>
                        </div>

                        <MenuItem
                            icon={Settings}
                            label="Settings"
                            onClick={() => {
                                setOpen(false);
                                setSettingsOpen(true);
                            }}
                        />
                        <MenuItem icon={Languages} label="Language (Not Ready)" disabled />
                        <MenuItem icon={CircleHelp} label="Get help (Not Ready)" disabled />
                        <MenuItem icon={BookOpen} label="Learn more" href="/" onClick={() => setOpen(false)} />

                        <div className="my-1" style={{ height: 1, background: "var(--color-hairline-soft)" }} />

                        <button
                            onClick={() => {
                                setOpen(false);
                                onLogout();
                            }}
                            className="flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg text-xs transition-all"
                            style={{ color: "var(--color-muted)" }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.color = "var(--color-error)";
                                e.currentTarget.style.background = "var(--color-error-bg)";
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.color = "var(--color-muted)";
                                e.currentTarget.style.background = "transparent";
                            }}
                        >
                            <LogOut size={14} style={{ flexShrink: 0 }} />
                            Log out
                        </button>
                    </div>,
                    document.body
                )}

            <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        </>
    );
}

function MenuItem({
    icon: Icon,
    label,
    href,
    disabled,
    onClick,
}: {
    icon: LucideIcon;
    label: string;
    href?: string;
    disabled?: boolean;
    onClick?: () => void;
}) {
    const content: ReactNode = (
        <>
            <Icon size={14} style={{ color: "var(--color-muted-soft)", flexShrink: 0 }} />
            {label}
        </>
    );

    const className = "flex items-center gap-2.5 w-full px-2.5 py-2 rounded-lg text-xs transition-all text-left";
    const style: React.CSSProperties = {
        color: disabled ? "var(--color-muted-soft)" : "var(--color-body)",
        cursor: disabled ? "default" : "pointer",
    };

    if (disabled) {
        return (
            <div className={className} style={style}>
                {content}
            </div>
        );
    }

    const hoverProps = {
        onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
            e.currentTarget.style.background = "var(--color-surface-soft)";
        },
        onMouseLeave: (e: React.MouseEvent<HTMLElement>) => {
            e.currentTarget.style.background = "transparent";
        },
    };

    if (href) {
        return (
            <Link href={href} onClick={onClick} className={className} style={style} {...hoverProps}>
                {content}
            </Link>
        );
    }

    return (
        <button onClick={onClick} className={className} style={style} {...hoverProps}>
            {content}
        </button>
    );
}

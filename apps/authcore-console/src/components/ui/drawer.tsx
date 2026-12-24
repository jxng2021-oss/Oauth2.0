"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/** Slide-over panel from the right, for inspecting one record without leaving the list. */
export function Drawer({
    title,
    subtitle,
    onClose,
    children,
    width = 460,
}: {
    title: ReactNode;
    subtitle?: ReactNode;
    onClose: () => void;
    children: ReactNode;
    width?: number;
}) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!mounted) return null;

    return createPortal(
        <div className="fixed inset-0 z-50" onClick={onClose} style={{ background: "var(--overlay)" }}>
            <aside
                role="dialog"
                aria-modal="true"
                onClick={(e) => e.stopPropagation()}
                className="absolute top-0 right-0 h-full flex flex-col drawer-in"
                style={{
                    width: `min(${width}px, 100vw)`,
                    background: "var(--color-panel)",
                    borderLeft: "1px solid var(--color-hairline)",
                    boxShadow: "var(--shadow-elevated)",
                }}
            >
                <div
                    className="flex items-start justify-between gap-3 px-5 py-4 shrink-0"
                    style={{ borderBottom: "1px solid var(--color-hairline)" }}
                >
                    <div className="min-w-0">
                        <h2 className="text-[15px] truncate" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                            {title}
                        </h2>
                        {subtitle && (
                            <div className="text-xs mt-1" style={{ color: "var(--color-muted)" }}>
                                {subtitle}
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close"
                        className="btn-ghost shrink-0"
                        style={{ width: 30, minHeight: 30, padding: 0 }}
                    >
                        <X size={15} />
                    </button>
                </div>
                <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
            </aside>
        </div>,
        document.body
    );
}

export function DrawerRow({ label, children }: { label: ReactNode; children: ReactNode }) {
    return (
        <div
            className="flex items-start justify-between gap-4 py-2.5"
            style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
        >
            <span className="text-xs shrink-0" style={{ color: "var(--color-muted)" }}>
                {label}
            </span>
            <span className="text-[13px] text-right min-w-0 break-words" style={{ color: "var(--color-ink)" }}>
                {children}
            </span>
        </div>
    );
}

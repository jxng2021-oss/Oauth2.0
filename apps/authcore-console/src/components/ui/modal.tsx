"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// Rendered via a portal straight into document.body so it's never nested inside a page's
// `fade-up`-animated wrapper. Any element with a finished (but forwards-filled) CSS transform
// animation becomes a containing block for position:fixed descendants, which silently clips
// "fixed" modals to that element's box instead of the viewport — this sidesteps that entirely.
export function Modal({
    onClose,
    children,
    maxWidth = 420,
}: {
    onClose: () => void;
    children: React.ReactNode;
    maxWidth?: number;
}) {
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!mounted) return null;

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: "var(--overlay)", backdropFilter: "blur(3px)", WebkitBackdropFilter: "blur(3px)" }}
            onClick={onClose}
        >
            <div
                className="glass-card p-6 w-full animate-fade-up"
                role="dialog"
                aria-modal="true"
                style={{ maxWidth, maxHeight: "85vh", display: "flex", flexDirection: "column" }}
                onClick={(e) => e.stopPropagation()}
            >
                {children}
            </div>
        </div>,
        document.body
    );
}

export function ModalHeader({
    title,
    description,
    onClose,
}: {
    title: React.ReactNode;
    description?: React.ReactNode;
    onClose: () => void;
}) {
    return (
        <div className="flex items-start justify-between gap-4 mb-5">
            <div className="min-w-0">
                <h2
                    className="text-[15px]"
                    style={{ color: "var(--color-ink)", fontWeight: 500, letterSpacing: "-0.01em" }}
                >
                    {title}
                </h2>
                {description && (
                    <p className="text-xs mt-1" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                        {description}
                    </p>
                )}
            </div>
            <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="btn-ghost shrink-0"
                style={{ width: 28, minHeight: 28, padding: 0, marginTop: -4, marginRight: -6 }}
            >
                <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                >
                    <path d="M18 6 6 18M6 6l12 12" />
                </svg>
            </button>
        </div>
    );
}

export function ModalActions({ children }: { children: React.ReactNode }) {
    return <div className="flex justify-end gap-2 mt-6">{children}</div>;
}

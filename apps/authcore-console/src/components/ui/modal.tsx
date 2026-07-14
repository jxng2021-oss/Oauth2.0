"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

// Rendered via a portal straight into document.body so it's never nested inside a page's
// `fade-up`-animated wrapper. Any element with a finished (but forwards-filled) CSS transform
// animation becomes a containing block for position:fixed descendants, which silently clips
// "fixed" modals to that element's box instead of the viewport — this sidesteps that entirely.
export function Modal({ onClose, children, maxWidth = 384 }: { onClose: () => void; children: React.ReactNode; maxWidth?: number }) {

    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        const onKeyDown = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    if (!mounted) return null;

    return createPortal(
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: "rgba(0,0,0,0.4)" }}
            onClick={onClose}
        >
            <div className="card p-5 w-full" style={{ maxWidth, maxHeight: "85vh", display: "flex", flexDirection: "column" }} onClick={(e) => e.stopPropagation()}>
                {children}
            </div>
        </div>,
        document.body
    );
}

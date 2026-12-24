"use client";

// One-shot scroll reveal. The element gets data-in once its top crosses ~82% of the viewport;
// CSS (landing.module.css → "Reveal system") does the rest, so React never re-renders for it.
//
// Hidden start states only apply while <html data-lp-motion> is set. A tiny inline script in the
// marketing layout sets it before first paint (and removes it again if JS never arrives), and
// it is never set under prefers-reduced-motion, so content is always visible without motion.

import { useCallback, type CSSProperties, type ReactNode } from "react";

declare global {
    interface Window {
        __lpMotionReady?: boolean;
    }
}

type Tag = "div" | "section" | "article" | "ul" | "header" | "footer" | "aside";

export function Reveal({
    as = "div",
    className,
    style,
    id,
    children,
    margin = "0px 0px -18% 0px",
    ...aria
}: {
    as?: Tag;
    className?: string;
    style?: CSSProperties;
    id?: string;
    children: ReactNode;
    /** IntersectionObserver rootMargin. The default triggers at 82% of the viewport height. */
    margin?: string;
    "aria-label"?: string;
    "aria-labelledby"?: string;
}) {
    // Callback ref with cleanup (React 19): observe on attach, disconnect on detach.
    const attach = useCallback(
        (el: HTMLElement | null) => {
            if (!el) return;
            window.__lpMotionReady = true;

            if (!("IntersectionObserver" in window)) {
                el.dataset.in = "";
                return;
            }
            const io = new IntersectionObserver(
                (entries) => {
                    for (const e of entries) {
                        if (e.isIntersecting) {
                            (e.target as HTMLElement).dataset.in = "";
                            io.disconnect();
                        }
                    }
                },
                { rootMargin: margin, threshold: 0 }
            );
            io.observe(el);
            return () => io.disconnect();
        },
        [margin]
    );

    const Tag = as;
    return (
        <Tag ref={attach} className={className} style={style} id={id} {...aria}>
            {children}
        </Tag>
    );
}

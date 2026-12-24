// Server-safe building blocks shared by the landing sections (no hooks, no client code).

import type { CSSProperties, ReactNode } from "react";
import s from "./landing.module.css";

/** Inline style for the reveal CSS: stagger delay and (optionally) duration, both in seconds. */
export const d = (delay: number, dur?: number): CSSProperties => {
    const v: Record<string, string> = { "--d": `${delay}s` };
    if (dur !== undefined) v["--dur"] = `${dur}s`;
    return v as CSSProperties;
};

/**
 * Masked line reveal. Each entry is one deliberate line of a heading; the text stays plain
 * text inside the heading, so its accessible name is unaffected.
 */
export function Lines({ lines, start = 0, step = 0.1 }: { lines: ReactNode[]; start?: number; step?: number }) {
    return (
        <>
            {lines.map((line, i) => (
                <span key={i} className={s.ln}>
                    <span className={s.lnIn} style={d(start + i * step)}>
                        {line}
                    </span>
                </span>
            ))}
        </>
    );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
    return <p className={`${s.eyebrow} ${className}`}>{children}</p>;
}

export function Mark({ className = "" }: { className?: string }) {
    return <span className={`${s.mark} ${className}`} aria-hidden />;
}

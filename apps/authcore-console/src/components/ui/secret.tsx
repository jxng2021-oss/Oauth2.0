"use client";

import { useState, type ReactNode } from "react";
import { Check, Copy, AlertTriangle } from "lucide-react";

/** A value with a copy button (client IDs, URLs, keys). */
export function CopyField({ value, label, mono = true }: { value: string; label?: ReactNode; mono?: boolean }) {
    const [copied, setCopied] = useState(false);
    const copy = async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
    };
    return (
        <div>
            {label && (
                <div className="text-xs mb-1.5" style={{ color: "var(--color-muted)" }}>
                    {label}
                </div>
            )}
            <div
                className="flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-lg"
                style={{ background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}
            >
                <code
                    className={`${mono ? "mono" : ""} text-xs break-all flex-1 min-w-0`}
                    style={{ color: "var(--color-ink)" }}
                >
                    {value}
                </code>
                <button
                    type="button"
                    onClick={copy}
                    className="btn-ghost shrink-0"
                    style={{ width: 28, minHeight: 28, padding: 0 }}
                    aria-label="Copy"
                >
                    {copied ? <Check size={13} style={{ color: "var(--color-success)" }} /> : <Copy size={13} />}
                </button>
            </div>
        </div>
    );
}

/** Shown once after creating a credential: success header, "store it now" warning, copyable values. */
export function SecretReveal({
    title,
    children,
    actions,
}: {
    title: ReactNode;
    children: ReactNode;
    actions: ReactNode;
}) {
    return (
        <div className="card overflow-hidden animate-fade-up">
            <div className="p-6">
                <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center mb-4"
                    style={{
                        background: "var(--brand-soft)",
                        border: "1px solid var(--brand-border)",
                        color: "var(--accent)",
                    }}
                >
                    <Check size={18} />
                </div>
                <h2
                    className="text-[17px]"
                    style={{ color: "var(--color-ink)", fontWeight: 500, letterSpacing: "-0.02em" }}
                >
                    {title}
                </h2>
                <div
                    className="flex gap-2.5 rounded-lg p-3 mt-4 mb-5"
                    style={{ background: "var(--color-warning-bg)", border: "1px solid var(--color-warning-border)" }}
                >
                    <AlertTriangle
                        size={14}
                        className="shrink-0 mt-0.5"
                        style={{ color: "var(--color-warning-text)" }}
                    />
                    <p className="text-xs" style={{ color: "var(--color-body)", lineHeight: 1.6 }}>
                        <strong style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                            This is the only time it&apos;s shown.
                        </strong>{" "}
                        Store it somewhere secure, like a secrets manager or environment variable, before leaving this
                        page.
                    </p>
                </div>
                <div className="space-y-3">{children}</div>
            </div>
            <div
                className="flex gap-2 px-6 py-4"
                style={{ borderTop: "1px solid var(--color-hairline)", background: "var(--color-surface-soft)" }}
            >
                {actions}
            </div>
        </div>
    );
}

/** Card-like radio option. */
export function OptionCard({
    selected,
    onClick,
    title,
    description,
    icon,
}: {
    selected: boolean;
    onClick: () => void;
    title: ReactNode;
    description?: ReactNode;
    icon?: ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            className="text-left p-3 rounded-lg transition-colors hover:border-[var(--color-surface-strong)]"
            style={{
                background: selected ? "var(--brand-soft)" : "var(--color-panel)",
                border: `1px solid ${selected ? "var(--brand-border)" : "var(--color-hairline)"}`,
            }}
        >
            <span
                className="flex items-center gap-2 text-[13px]"
                style={{ color: "var(--color-ink)", fontWeight: 500 }}
            >
                {icon && <span style={{ color: selected ? "var(--accent)" : "var(--color-muted)" }}>{icon}</span>}
                {title}
            </span>
            {description && (
                <span className="block text-xs mt-1" style={{ color: "var(--color-muted)", lineHeight: 1.5 }}>
                    {description}
                </span>
            )}
        </button>
    );
}

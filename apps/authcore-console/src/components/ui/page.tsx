// Layout primitives shared by every console page, so pages are assembled from the same
// parts instead of each hand-rolling headers, sections and tables with inline styles.

import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/** Page body: consistent padding and max width, with a gentle entrance. */
export function Page({
    children,
    width = "default",
    className,
}: {
    children: ReactNode;
    width?: "default" | "wide" | "narrow";
    className?: string;
}) {
    const max = width === "wide" ? 1400 : width === "narrow" ? 760 : 1160;
    return (
        <div
            className={cn("w-full mx-auto px-4 md:px-8 pt-6 md:pt-8 pb-16 fade-up", className)}
            style={{ maxWidth: max }}
        >
            {children}
        </div>
    );
}

export function PageHeader({
    eyebrow,
    title,
    description,
    actions,
    back,
}: {
    eyebrow?: ReactNode;
    title: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    back?: { href: string; label: string };
}) {
    return (
        <header className="mb-7">
            {back && (
                <Link
                    href={back.href}
                    className="inline-flex items-center gap-1.5 text-xs mb-4 transition-colors hover:text-[var(--color-ink)]"
                    style={{ color: "var(--color-muted)" }}
                >
                    <span aria-hidden>←</span> {back.label}
                </Link>
            )}
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
                <div className="min-w-0">
                    {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
                    <h1
                        className="truncate"
                        style={{
                            fontSize: 26,
                            fontWeight: 500,
                            letterSpacing: "-0.03em",
                            lineHeight: 1.15,
                            color: "var(--color-ink)",
                        }}
                    >
                        {title}
                    </h1>
                    {description && (
                        <p className="mt-2 text-sm max-w-2xl" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                            {description}
                        </p>
                    )}
                </div>
                {actions && <div className="flex items-center gap-2 flex-wrap shrink-0">{actions}</div>}
            </div>
        </header>
    );
}

/** A titled block of settings or content. Renders as a card unless `plain`. */
export function Section({
    title,
    description,
    actions,
    children,
    plain = false,
    danger = false,
    className,
    bodyClassName,
    id,
}: {
    title?: ReactNode;
    description?: ReactNode;
    actions?: ReactNode;
    children?: ReactNode;
    plain?: boolean;
    danger?: boolean;
    className?: string;
    bodyClassName?: string;
    id?: string;
}) {
    const head = (title || actions) && (
        <div
            className={cn("flex items-start justify-between gap-4", plain ? "mb-4" : "px-5 py-4")}
            style={plain ? undefined : { borderBottom: children ? "1px solid var(--color-hairline)" : undefined }}
        >
            <div className="min-w-0">
                {title && (
                    <h2
                        className="text-sm"
                        style={{ fontWeight: 500, color: danger ? "var(--color-error-text)" : "var(--color-ink)" }}
                    >
                        {title}
                    </h2>
                )}
                {description && (
                    <p className="text-xs mt-1" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                        {description}
                    </p>
                )}
            </div>
            {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
    );

    if (plain) {
        return (
            <section id={id} className={className}>
                {head}
                {children}
            </section>
        );
    }

    return (
        <section
            id={id}
            className={cn("card overflow-hidden", className)}
            style={danger ? { borderColor: "var(--color-error-border)" } : undefined}
        >
            {head}
            {children !== undefined && <div className={cn("p-5", bodyClassName)}>{children}</div>}
        </section>
    );
}

/** A label / value row used inside sections for read-only details. */
export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
    return (
        <div
            className="grid grid-cols-1 sm:grid-cols-[200px_minmax(0,1fr)] gap-1 sm:gap-6 py-3"
            style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
        >
            <div>
                <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                    {label}
                </div>
                {hint && (
                    <div className="text-[11px] mt-0.5" style={{ color: "var(--color-muted-soft)" }}>
                        {hint}
                    </div>
                )}
            </div>
            <div className="text-sm min-w-0" style={{ color: "var(--color-ink)" }}>
                {children}
            </div>
        </div>
    );
}

export function StatCard({
    label,
    value,
    hint,
    icon: Icon,
    accent = false,
    children,
}: {
    label: ReactNode;
    value: ReactNode;
    hint?: ReactNode;
    icon?: LucideIcon;
    accent?: boolean;
    children?: ReactNode;
}) {
    return (
        <div className="card p-4 flex flex-col gap-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
                <span className="eyebrow">{label}</span>
                {Icon && <Icon size={14} style={{ color: accent ? "var(--accent)" : "var(--color-muted-soft)" }} />}
            </div>
            <div
                style={{
                    fontSize: 26,
                    fontWeight: 500,
                    letterSpacing: "-0.03em",
                    color: "var(--color-ink)",
                    lineHeight: 1.1,
                }}
            >
                {value}
            </div>
            {hint && (
                <div className="text-xs" style={{ color: "var(--color-muted)" }}>
                    {hint}
                </div>
            )}
            {children}
        </div>
    );
}

export function EmptyState({
    icon: Icon,
    title,
    description,
    action,
    compact = false,
}: {
    icon?: LucideIcon;
    title: ReactNode;
    description?: ReactNode;
    action?: ReactNode;
    compact?: boolean;
}) {
    return (
        <div className={cn("flex flex-col items-center text-center", compact ? "py-10 px-6" : "py-16 px-6")}>
            {Icon && (
                <div
                    className="flex items-center justify-center mb-4"
                    style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: "var(--brand-soft)",
                        border: "1px solid var(--brand-border)",
                        color: "var(--accent)",
                    }}
                >
                    <Icon size={18} />
                </div>
            )}
            <p className="text-sm" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                {title}
            </p>
            {description && (
                <p className="text-xs mt-1.5 max-w-sm" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                    {description}
                </p>
            )}
            {action && <div className="mt-5">{action}</div>}
        </div>
    );
}

/** Wraps a `.data-table` in a card with horizontal scroll for narrow screens. */
export function TableCard({
    children,
    toolbar,
    footer,
}: {
    children: ReactNode;
    toolbar?: ReactNode;
    footer?: ReactNode;
}) {
    return (
        <div className="card overflow-hidden">
            {toolbar && (
                <div
                    className="flex flex-wrap items-center gap-2 px-4 py-3"
                    style={{ borderBottom: "1px solid var(--color-hairline)" }}
                >
                    {toolbar}
                </div>
            )}
            <div className="overflow-x-auto">{children}</div>
            {footer && (
                <div
                    className="px-4 py-3 text-xs"
                    style={{ borderTop: "1px solid var(--color-hairline)", color: "var(--color-muted)" }}
                >
                    {footer}
                </div>
            )}
        </div>
    );
}

export function Tabs<T extends string>({
    tabs,
    value,
    onChange,
}: {
    tabs: { id: T; label: ReactNode; count?: number }[];
    value: T;
    onChange: (id: T) => void;
}) {
    return (
        <div
            className="flex gap-1 mb-5 overflow-x-auto"
            role="tablist"
            style={{ borderBottom: "1px solid var(--color-hairline)" }}
        >
            {tabs.map((t) => {
                const active = t.id === value;
                return (
                    <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => onChange(t.id)}
                        className="relative px-3 py-2.5 text-[13px] whitespace-nowrap transition-colors"
                        style={{
                            color: active ? "var(--color-ink)" : "var(--color-muted)",
                            fontWeight: active ? 500 : 400,
                        }}
                    >
                        {t.label}
                        {t.count !== undefined && (
                            <span className="ml-1.5 mono" style={{ fontSize: 10.5, color: "var(--color-muted-soft)" }}>
                                {t.count}
                            </span>
                        )}
                        {active && (
                            <span
                                className="absolute left-2 right-2 -bottom-px h-[2px] rounded-full"
                                style={{ background: "var(--brand)" }}
                            />
                        )}
                    </button>
                );
            })}
        </div>
    );
}

/** Small inline status: coloured dot + label. */
export function Status({ tone, children }: { tone: "green" | "amber" | "red" | "gray" | "lime"; children: ReactNode }) {
    const color = {
        green: "var(--color-success)",
        amber: "var(--color-warning)",
        red: "var(--color-error)",
        gray: "var(--color-muted-soft)",
        lime: "var(--brand)",
    }[tone];
    return (
        <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: "var(--color-body)" }}>
            <span
                className="status-dot"
                style={{ background: color, boxShadow: tone === "lime" ? `0 0 8px ${color}` : undefined }}
            />
            {children}
        </span>
    );
}

/** Labelled form control. */
export function FormField({
    label,
    hint,
    children,
    htmlFor,
}: {
    label: ReactNode;
    hint?: ReactNode;
    children: ReactNode;
    htmlFor?: string;
}) {
    return (
        <div>
            <label
                htmlFor={htmlFor}
                className="block text-xs mb-1.5"
                style={{ color: "var(--color-body)", fontWeight: 500 }}
            >
                {label}
            </label>
            {children}
            {hint && (
                <p className="text-[11.5px] mt-1.5" style={{ color: "var(--color-muted)", lineHeight: 1.5 }}>
                    {hint}
                </p>
            )}
        </div>
    );
}

/** Search box used in table toolbars. */
export function SearchInput({
    value,
    onChange,
    placeholder,
    className,
}: {
    value: string;
    onChange: (v: string) => void;
    placeholder: string;
    className?: string;
}) {
    return (
        <div className={cn("relative", className)}>
            <svg
                className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--color-muted)"
                strokeWidth="2"
                strokeLinecap="round"
            >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
            </svg>
            <input
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="input-base text-[13px]"
                style={{ paddingLeft: 32, minHeight: 34, paddingTop: 6, paddingBottom: 6 }}
            />
        </div>
    );
}

export function SkeletonList({ rows = 4, height = 44 }: { rows?: number; height?: number }) {
    return (
        <div className="flex flex-col gap-2">
            {Array.from({ length: rows }).map((_, i) => (
                <div
                    key={i}
                    className="rounded-lg animate-pulse"
                    style={{ height, background: "var(--color-surface-soft)" }}
                />
            ))}
        </div>
    );
}

/** Two-step destructive action inside a row: "Revoke" → "Revoke this key? [Confirm] [Cancel]". */
export function InlineConfirm({
    confirming,
    busy,
    label,
    prompt,
    busyLabel,
    icon,
    onAsk,
    onConfirm,
    onCancel,
}: {
    confirming: boolean;
    busy: boolean;
    label: string;
    prompt: string;
    busyLabel: string;
    icon?: ReactNode;
    onAsk: () => void;
    onConfirm: () => void;
    onCancel: () => void;
}) {
    if (!confirming) {
        return (
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onAsk();
                }}
                className="btn-secondary btn-sm shrink-0"
            >
                {icon}
                {label}
            </button>
        );
    }
    return (
        <div className="flex items-center justify-end gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
            <span className="text-xs whitespace-nowrap" style={{ color: "var(--color-body)" }}>
                {prompt}
            </span>
            <button type="button" onClick={onConfirm} disabled={busy} className="btn-danger btn-sm">
                {busy ? busyLabel : "Confirm"}
            </button>
            <button type="button" onClick={onCancel} className="btn-ghost btn-sm">
                Cancel
            </button>
        </div>
    );
}

/** On/off switch. */
export function Switch({
    checked,
    onChange,
    disabled,
    label,
}: {
    checked: boolean;
    onChange: () => void;
    disabled?: boolean;
    label: string;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            disabled={disabled}
            onClick={onChange}
            className="relative shrink-0 rounded-full transition-colors"
            style={{
                width: 36,
                height: 20,
                background: checked ? "var(--brand)" : "var(--color-surface-strong)",
                opacity: disabled ? 0.5 : 1,
                cursor: disabled ? "default" : "pointer",
            }}
        >
            <span
                className="absolute top-[2px] rounded-full transition-all"
                style={{
                    width: 16,
                    height: 16,
                    left: checked ? 18 : 2,
                    background: checked ? "var(--brand-ink)" : "var(--color-panel)",
                    boxShadow: "0 1px 2px rgba(0,0,0,0.25)",
                }}
            />
        </button>
    );
}

/** Small segmented control for 2–4 mutually exclusive options. */
export function Segmented<T extends string>({
    value,
    options,
    onChange,
    disabled,
}: {
    value: T;
    options: { value: T; label: ReactNode }[];
    onChange: (v: T) => void;
    disabled?: boolean;
}) {
    return (
        <div
            className="inline-flex p-0.5 rounded-lg"
            style={{
                background: "var(--color-surface-soft)",
                border: "1px solid var(--color-hairline)",
                opacity: disabled ? 0.5 : 1,
            }}
        >
            {options.map((o) => {
                const active = o.value === value;
                return (
                    <button
                        key={o.value}
                        type="button"
                        disabled={disabled}
                        aria-pressed={active}
                        onClick={() => onChange(o.value)}
                        className="px-3 py-1 rounded-md text-xs transition-colors"
                        style={{
                            background: active ? "var(--color-panel)" : "transparent",
                            color: active ? "var(--color-ink)" : "var(--color-muted)",
                            boxShadow: active ? "0 0 0 1px var(--color-hairline)" : undefined,
                            fontWeight: active ? 500 : 400,
                        }}
                    >
                        {o.label}
                    </button>
                );
            })}
        </div>
    );
}

/** Horizontal percentage bar. */
export function Meter({ pct }: { pct: number }) {
    return (
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "var(--color-surface-strong)" }}>
            <div
                className="h-full rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: "var(--brand)" }}
            />
        </div>
    );
}

/** A row in a compact list inside a Section (roles on a user, members of a group…). */
export function ListRow({
    children,
    onClick,
    trailing,
}: {
    children: ReactNode;
    onClick?: () => void;
    trailing?: ReactNode;
}) {
    return (
        <div
            className={cn(
                "group flex items-center justify-between gap-3 px-3 py-2 rounded-lg transition-colors",
                onClick && "cursor-pointer hover:bg-[var(--color-surface-soft)]"
            )}
            style={{ border: "1px solid var(--color-hairline)" }}
            onClick={onClick}
        >
            <div className="min-w-0 flex-1 text-[13px]" style={{ color: "var(--color-ink)" }}>
                {children}
            </div>
            {trailing && (
                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {trailing}
                </div>
            )}
        </div>
    );
}

/** Muted one-liner shown inside a Section when its list is empty. */
export function Hint({ children }: { children: ReactNode }) {
    return (
        <p className="text-xs py-1" style={{ color: "var(--color-muted)" }}>
            {children}
        </p>
    );
}

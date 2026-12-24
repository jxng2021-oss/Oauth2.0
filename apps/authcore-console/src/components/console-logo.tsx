// The AuthCore mark: a ring with a lime core, the same mark used on the landing page and docs.

export function ConsoleMark({ size = 20 }: { size?: number }) {
    return (
        <span
            aria-hidden
            style={{
                width: size,
                height: size,
                flex: "none",
                borderRadius: "50%",
                border: `${Math.max(1.5, size / 12)}px solid var(--color-ink)`,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <span
                style={{ width: size * 0.28, height: size * 0.28, borderRadius: "50%", background: "var(--brand)" }}
            />
        </span>
    );
}

export function ConsoleLogo({ size = "md", iconOnly = false }: { size?: "sm" | "md"; iconOnly?: boolean }) {
    const mark = size === "sm" ? 18 : 22;
    if (iconOnly) return <ConsoleMark size={mark} />;

    return (
        <span className="flex items-center gap-2.5">
            <ConsoleMark size={mark} />
            <span
                style={{
                    color: "var(--color-ink)",
                    fontSize: size === "sm" ? 14.5 : 16,
                    fontWeight: 500,
                    letterSpacing: "-0.02em",
                }}
            >
                authcore
            </span>
        </span>
    );
}

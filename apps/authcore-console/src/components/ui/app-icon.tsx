// Square icon for an application or workspace: its logo if it has one, otherwise its initial.

export function AppIcon({ name, logoUri, size = 32 }: { name: string; logoUri?: string | null; size?: number }) {
    return (
        <div
            className="shrink-0 flex items-center justify-center overflow-hidden"
            style={{
                width: size,
                height: size,
                borderRadius: Math.round(size * 0.27),
                background: "var(--color-surface-card)",
                border: "1px solid var(--color-hairline)",
                color: "var(--color-ink)",
                fontSize: Math.round(size * 0.42),
                fontWeight: 600,
            }}
        >
            {logoUri ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logoUri} alt="" className="w-full h-full object-cover" />
            ) : (
                (name[0]?.toUpperCase() ?? "?")
            )}
        </div>
    );
}

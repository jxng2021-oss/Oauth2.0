export function AuthCoreLogo({ size = "md", iconOnly = false }: { size?: "sm" | "md" | "lg"; iconOnly?: boolean }) {
    const sizes = {
        sm: { icon: 24, text: "text-base" },
        md: { icon: 32, text: "text-xl" },
        lg: { icon: 40, text: "text-2xl" },
    };

    const s = sizes[size];

    // Paste your full image address URL inside the src string below
    const mark = (
        <img
            src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10"
            alt="AuthCore Logo"
            width={s.icon}
            height={s.icon}
            style={{ objectFit: "contain" }}
        />
    );

    if (iconOnly) return mark;

    return (
        <div className="flex items-center gap-2.5">
            {mark}
            <span
                className={`font-semibold tracking-tight ${s.text}`}
                style={{ color: "var(--color-ink)", letterSpacing: "-0.02em" }}
            >
                AuthCore
            </span>
            <span
                className="ml-1.5 text-xs px-1.5 py-0.5 rounded"
                style={{
                    background: "var(--color-surface-card)",
                    color: "var(--color-muted)",
                    fontSize: "10px",
                }}
            >
                Accounts
            </span>
        </div>
    );
}

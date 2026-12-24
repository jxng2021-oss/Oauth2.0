const LOGO_SRC =
    "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10";

export function AdminLogo({ size = "md", iconOnly = false }: { size?: "sm" | "md"; iconOnly?: boolean }) {
    const s = size === "sm" ? { icon: 22, text: "text-sm" } : { icon: 28, text: "text-base" };

    const mark = (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={LOGO_SRC}
            alt="AuthCore"
            width={s.icon}
            height={s.icon}
            className="rounded-md object-cover"
            style={{ width: s.icon, height: s.icon }}
        />
    );

    if (iconOnly) return mark;

    return (
        <div className="flex items-center gap-2">
            {mark}
            <div>
                <span
                    className={`font-semibold tracking-tight ${s.text}`}
                    style={{ color: "var(--color-ink)", letterSpacing: "-0.02em" }}
                >
                    AuthCore
                </span>
                <span
                    className="ml-1.5 text-xs px-1.5 py-0.5 rounded"
                    style={{ background: "var(--color-surface-card)", color: "var(--color-muted)", fontSize: "10px" }}
                >
                    Admin
                </span>
            </div>
        </div>
    );
}

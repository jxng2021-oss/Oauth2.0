export function AuthCoreLogo({ size = "md"}: { size?: "sm" | "md" | "lg" }) {

    const sizes = {
        sm: { icon: 24, text: "text-base" },
        md: { icon: 32, text: "text-xl" },
        lg: { icon: 40, text: "text-2xl"},
    };

    const s = sizes[size];

    return (
        <div className="flex items-center gap-2.5">
            <svg
                width={s.icon}
                height={s.icon}
                viewBox="0 0 32 32"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
            >
                <rect width="32" height="32" rx="8" fill="#6366f1" />
                <path
                d="M16 7L9 11V16.5C9 20.09 12.03 23.45 16 24.5C19.97 23.45 23 20.09 23 16.5V11L16 7Z"
                fill="white"
                fillOpacity="0.15"
                stroke="white"
                strokeWidth="1.5"
                strokeLinejoin="round"
                />
                <path
                d="M13 16L15.5 18.5L20 13.5"
                stroke="white"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                />
            </svg>
            <span
                className={`font-semibold tracking-tight ${s.text}`}
                style={{ color: "var(--text-primary)" }}
            >
                Auth<span style={{ color: "var(--accent)" }}>Core</span>
            </span>
            <span
            className="ml-1.5 text-xs px-1.5 py-0.5 rounded"
            style={{
                background: "var(--accent-glow)",
                color: "var(--accent-hover)",
                border: "1px solid var(--accent-border)",
                fontSize: "10px",
            }}
            >
            Accounts
            </span>
        </div>
    );
}
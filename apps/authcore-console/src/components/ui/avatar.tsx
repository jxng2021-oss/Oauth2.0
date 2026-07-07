const FILLS = ["#fb923c", "#ec4899", "#8b5cf6", "#34d399"];

function hashToFill(seed: string) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = seed.charCodeAt(i) + ((hash << 5) - hash);
    return FILLS[Math.abs(hash) % FILLS.length];
}

export function Avatar({
    initials,
    seed,
    size = 36,
}: {
    initials: string;
    seed?: string;
    size?: number;
}) {
    return (
        <div
            className="rounded-full flex items-center justify-center font-semibold shrink-0"
            style={{
                width: size,
                height: size,
                background: hashToFill(seed ?? initials),
                color: "#ffffff",
                fontSize: 13,
            }}
        >
            {initials}
        </div>
    );
}

// Muted, brand-adjacent fills that read on both the dark and the light canvas.
const FILLS = ["#5b6b3a", "#6b4f7a", "#3f5f72", "#7a5a3a", "#3d6b5a"];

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
            className="rounded-full flex items-center justify-center shrink-0"
            style={{
                width: size,
                height: size,
                background: hashToFill(seed ?? initials),
                color: "#f4f4ef",
                fontSize: Math.round(size * 0.36),
                fontWeight: 500,
            }}
        >
            {initials}
        </div>
    );
}

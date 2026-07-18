"use client"

import { useState, useEffect, useMemo, useRef } from "react"
import { useParams } from "next/navigation"
import { BarChart3, KeyRound, AppWindow, ShieldCheck, Webhook as WebhookIcon } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface UsageSummary {
    tokensIssued30d: number;
    activeClients: number;
    consentsGranted30d: number;
    activeWebhooks: number;
    dailyTokenIssuance: { date: string; count: number }[];
}

function StatTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {

    return (
        <div className="card p-4">
            <div className="flex items-center gap-2 mb-2" style={{ color: "var(--text-tertiary)" }}>
                {icon}
                <p className="text-xs">{label}</p>
            </div>
            <p className="text-2xl font-semibold" style={{ color: "var(--text-primary)" }}>
                {value.toLocaleString()}
            </p>
        </div>
    );
}

const CHART_WIDTH = 720;
const CHART_HEIGHT = 220;
const PAD_LEFT = 32;
const PAD_BOTTOM = 24;
const PAD_TOP = 12;

function TokenChart({ data }: { data: { date: string; count: number }[] }) {

    const [hoverIndex, setHoverIndex] = useState<number | null>(null);
    const svgRef = useRef<SVGSVGElement>(null);

    const maxValue = Math.max(1, ...data.map((d) => d.count));
    const yMax = Math.ceil(maxValue / 5) * 5 || 5;

    const plotWidth = CHART_WIDTH - PAD_LEFT;
    const plotHeight = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

    const points = data.map((d, i) => {
        const x = PAD_LEFT + (data.length <= 1 ? plotWidth / 2 : (i / (data.length - 1)) * plotWidth);
        const y = PAD_TOP + plotHeight - (d.count / yMax) * plotHeight;
        return { x, y, ...d };
    });

    const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");

    const yTicks = [0, yMax / 2, yMax];

    const labelStep = Math.max(1, Math.ceil(data.length / 6));

    const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {

        if (!svgRef.current || points.length === 0) return;

        const rect = svgRef.current.getBoundingClientRect();
        const relX = ((e.clientX - rect.left) / rect.width) * CHART_WIDTH;

        let nearest = 0;
        let nearestDist = Infinity;

        points.forEach((p, i) => {
            const dist = Math.abs(p.x - relX);
            if (dist < nearestDist) {
                nearestDist = dist;
                nearest = i;
            }
        });

        setHoverIndex(nearest);
    };

    const hovered = hoverIndex !== null ? points[hoverIndex] : null;

    return (
        <div className="relative">
            <svg
                ref={svgRef}
                viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
                className="w-full"
                style={{ overflow: "visible" }}
                onMouseMove={handleMove}
                onMouseLeave={() => setHoverIndex(null)}
            >
                {yTicks.map((t) => {
                    const y = PAD_TOP + plotHeight - (t / yMax) * plotHeight;
                    return (
                        <g key={t}>
                            <line x1={PAD_LEFT} x2={CHART_WIDTH} y1={y} y2={y} stroke="var(--color-hairline-soft)" strokeWidth={1} />
                            <text x={0} y={y + 3} fontSize={10} fill="var(--text-tertiary)">{Math.round(t)}</text>
                        </g>
                    );
                })}

                {points.map((p, i) => (
                    i % labelStep === 0 ? (
                        <text key={p.date} x={p.x} y={CHART_HEIGHT - 6} fontSize={10} fill="var(--text-tertiary)" textAnchor="middle">
                            {p.date.slice(5)}
                        </text>
                    ) : null
                ))}

                {points.length > 0 && (
                    <path d={linePath} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                )}

                {points.length > 0 && (
                    <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r={4} fill="var(--accent)" stroke="var(--color-canvas)" strokeWidth={2} />
                )}

                {hovered && (
                    <g>
                        <line x1={hovered.x} x2={hovered.x} y1={PAD_TOP} y2={PAD_TOP + plotHeight} stroke="var(--border)" strokeWidth={1} />
                        <circle cx={hovered.x} cy={hovered.y} r={4} fill="var(--accent)" stroke="var(--color-canvas)" strokeWidth={2} />
                    </g>
                )}
            </svg>

            {hovered && (
                <div
                    className="absolute px-2.5 py-1.5 rounded-lg text-xs pointer-events-none"
                    style={{
                        left: `${(hovered.x / CHART_WIDTH) * 100}%`,
                        top: 0,
                        transform: "translate(-50%, -110%)",
                        background: "var(--color-surface-card)",
                        border: "1px solid var(--border)",
                        whiteSpace: "nowrap",
                    }}
                >
                    <span className="font-semibold" style={{ color: "var(--text-primary)" }}>{hovered.count}</span>
                    {" "}
                    <span style={{ color: "var(--text-tertiary)" }}>tokens on {hovered.date}</span>
                </div>
            )}
        </div>
    );
}

export default function ApplicationUsagePage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [summary, setSummary] = useState<UsageSummary | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {

        if (!user) return;

        api.get<UsageSummary>("/audit/usage-summary", { params: { applicationId } })
            .then((res) => setSummary(res.data))
            .finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    const hasActivity = useMemo(() => (summary?.dailyTokenIssuance.some((d) => d.count > 0) ?? false), [summary]);

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            <div className="mb-7">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Usage &amp; Analytics
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                A snapshot of this application&apos;s activity across every OAuth client, derived from its audit log.
                </p>
            </div>

            {loading || !summary ? (
                <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                        <div key={i} className="h-24 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                    ))}
                </div>
            ) : (
                <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
                    <StatTile icon={<KeyRound size={13} />} label="Tokens issued (30d)" value={summary.tokensIssued30d} />
                    <StatTile icon={<AppWindow size={13} />} label="Active" value={summary.activeClients} />
                    <StatTile icon={<ShieldCheck size={13} />} label="Consents granted (30d)" value={summary.consentsGranted30d} />
                    <StatTile icon={<WebhookIcon size={13} />} label="Active webhooks" value={summary.activeWebhooks} />
                </div>

                <div className="card p-5">
                    <h2 className="text-xs font-medium mb-4" style={{ color: "var(--text-secondary)" }}>
                    Token issuance - last 30 days
                    </h2>
                    {hasActivity ? (
                        <TokenChart data={summary.dailyTokenIssuance} />
                    ) : (
                        <div className="py-10 text-center">
                            <BarChart3 size={22} className="mx-auto mb-2" style={{ color: "var(--color-hairline)" }} />
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            No tokens issued in the last 30 days
                            </p>
                        </div>
                    )}
                </div>
                </>
            )}
        </div>
        </AuthGuard>
    );
}

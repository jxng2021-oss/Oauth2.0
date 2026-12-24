"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useParams } from "next/navigation";
import { BarChart3, KeyRound, AppWindow, ShieldCheck, Webhook as WebhookIcon } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Section, StatCard, EmptyState, SkeletonList } from "@/components/ui/page";
import { docs } from "@/lib/links";

interface UsageSummary {
    tokensIssued30d: number;
    activeClients: number;
    consentsGranted30d: number;
    activeWebhooks: number;
    dailyTokenIssuance: { date: string; count: number }[];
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
    const baseY = PAD_TOP + plotHeight;
    const areaPath = points.length
        ? `${linePath} L ${points[points.length - 1].x} ${baseY} L ${points[0].x} ${baseY} Z`
        : "";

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
                            <line
                                x1={PAD_LEFT}
                                x2={CHART_WIDTH}
                                y1={y}
                                y2={y}
                                stroke="var(--color-hairline-soft)"
                                strokeWidth={1}
                            />
                            <text x={0} y={y + 3} fontSize={10} fill="var(--color-muted-soft)">
                                {Math.round(t)}
                            </text>
                        </g>
                    );
                })}

                {points.map((p, i) =>
                    i % labelStep === 0 ? (
                        <text
                            key={p.date}
                            x={p.x}
                            y={CHART_HEIGHT - 6}
                            fontSize={10}
                            fill="var(--color-muted-soft)"
                            textAnchor="middle"
                        >
                            {p.date.slice(5)}
                        </text>
                    ) : null
                )}

                <defs>
                    <linearGradient id="usage-fill" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
                    </linearGradient>
                </defs>
                {points.length > 0 && <path d={areaPath} fill="url(#usage-fill)" />}

                {points.length > 0 && (
                    <path
                        d={linePath}
                        fill="none"
                        stroke="var(--brand)"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                    />
                )}

                {points.length > 0 && (
                    <circle
                        cx={points[points.length - 1].x}
                        cy={points[points.length - 1].y}
                        r={4}
                        fill="var(--brand)"
                        stroke="var(--color-canvas)"
                        strokeWidth={2}
                    />
                )}

                {hovered && (
                    <g>
                        <line
                            x1={hovered.x}
                            x2={hovered.x}
                            y1={PAD_TOP}
                            y2={PAD_TOP + plotHeight}
                            stroke="var(--color-surface-strong)"
                            strokeDasharray="3 3"
                            strokeWidth={1}
                        />
                        <circle
                            cx={hovered.x}
                            cy={hovered.y}
                            r={4}
                            fill="var(--brand)"
                            stroke="var(--color-canvas)"
                            strokeWidth={2}
                        />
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
                        background: "var(--color-panel)",
                        border: "1px solid var(--color-hairline)",
                        boxShadow: "var(--shadow-elevated)",
                        whiteSpace: "nowrap",
                    }}
                >
                    <span className="mono" style={{ color: "var(--color-ink)", fontWeight: 600 }}>
                        {hovered.count}
                    </span>{" "}
                    <span style={{ color: "var(--color-muted)" }}>tokens on {hovered.date}</span>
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

    const hasActivity = useMemo(() => summary?.dailyTokenIssuance.some((d) => d.count > 0) ?? false, [summary]);

    const total = summary?.dailyTokenIssuance.reduce((s, d) => s + d.count, 0) ?? 0;
    const peak = summary?.dailyTokenIssuance.reduce((m, d) => (d.count > m.count ? d : m), { date: "", count: 0 });

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="Usage"
                    description="This application's activity across every OAuth client, derived from its audit log."
                />

                {loading || !summary ? (
                    <SkeletonList rows={3} height={96} />
                ) : (
                    <>
                        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
                            <StatCard
                                icon={KeyRound}
                                accent
                                label="Tokens · 30d"
                                value={summary.tokensIssued30d.toLocaleString()}
                            />
                            <StatCard
                                icon={AppWindow}
                                label="Active clients"
                                value={summary.activeClients.toLocaleString()}
                            />
                            <StatCard
                                icon={ShieldCheck}
                                label="Consents · 30d"
                                value={summary.consentsGranted30d.toLocaleString()}
                            />
                            <StatCard
                                icon={WebhookIcon}
                                label="Active webhooks"
                                value={summary.activeWebhooks.toLocaleString()}
                            />
                        </div>

                        <Section
                            title="Token issuance"
                            description="Access tokens issued per day over the last 30 days"
                            actions={
                                hasActivity && peak ? (
                                    <div className="text-right">
                                        <div className="mono text-xs" style={{ color: "var(--color-ink)" }}>
                                            {total.toLocaleString()} total
                                        </div>
                                        <div className="text-[11px]" style={{ color: "var(--color-muted)" }}>
                                            peak {peak.count} on {peak.date.slice(5)}
                                        </div>
                                    </div>
                                ) : undefined
                            }
                            bodyClassName="px-5 pt-8 pb-4"
                        >
                            {hasActivity ? (
                                <TokenChart data={summary.dailyTokenIssuance} />
                            ) : (
                                <EmptyState
                                    compact
                                    icon={BarChart3}
                                    title="No tokens issued in the last 30 days"
                                    description="Once users sign in through this application's clients, daily issuance shows up here."
                                    action={
                                        <a
                                            href={docs("/quickstart")}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="btn-secondary btn-sm"
                                        >
                                            Read the quickstart ↗
                                        </a>
                                    }
                                />
                            )}
                        </Section>
                    </>
                )}
            </Page>
        </AuthGuard>
    );
}

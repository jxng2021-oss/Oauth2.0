"use client";

import { useEffect, useId, useState } from "react";
import { AreaChart, Area, ResponsiveContainer, Tooltip, CartesianGrid } from "recharts";

export interface SparklineProps {
    label: string;
    days: string[]; // ISO "YYYY-MM-DD", oldest first
    data: number[];
    colorKey: "blue" | "aqua";
}

// Validated categorical slots 1 (blue) and 2 (aqua) from the dataviz palette. Recharts renders
// these as raw SVG attributes, and attribute-form `stroke="var(--x)"` doesn't reliably resolve
// CSS custom properties (unlike the `style` prop) — so light/dark values are resolved to literal
// hex in JS via the theme watcher below, rather than referencing CSS vars here.
const SERIES_COLORS = {
    blue: { light: "#2a78d6", dark: "#3987e5" },
    aqua: { light: "#1baf7a", dark: "#199e70" },
};
const GRID_COLOR = { light: "#e1e0d9", dark: "#2c2c2a" };
const INK_COLOR = { light: "#0b0b0b", dark: "#ffffff" };

function useIsDarkTheme(): boolean {
    const [isDark, setIsDark] = useState(false);

    useEffect(() => {
        const root = document.documentElement;
        const check = () => setIsDark(root.getAttribute("data-theme") === "dark");
        check();

        const observer = new MutationObserver(check);
        observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
        return () => observer.disconnect();
    }, []);

    return isDark;
}

function formatDay(iso: string): string {
    return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function ChartTooltip(props: { active?: boolean; payload?: readonly unknown[]; label?: unknown; ink: string }) {
    const { active, payload, label, ink } = props;

    if (!active || !payload?.length || typeof label !== "string") return null;

    const value = (payload[0] as { value?: number })?.value;

    return (
        <div
            className="text-xs rounded-md px-2 py-1"
            style={{ background: ink, color: "var(--color-canvas)", whiteSpace: "nowrap" }}
        >
            {formatDay(label)}: {value}
        </div>
    );
}

// A single-series trend line — no legend (the title names the one series), a rounded end/active
// dot, and a hover crosshair + tooltip (Recharts' Tooltip + activeDot), animated on mount.
export function Sparkline({ label, days, data, colorKey }: SparklineProps) {
    const isDark = useIsDarkTheme();
    const gradientId = useId();

    const color = SERIES_COLORS[colorKey][isDark ? "dark" : "light"];
    const gridColor = GRID_COLOR[isDark ? "dark" : "light"];
    const ink = INK_COLOR[isDark ? "dark" : "light"];

    const total = data.reduce((a, b) => a + b, 0);
    const chartData = days.map((day, i) => ({ day, value: data[i] }));

    return (
        <div className="card p-4">
            <div className="flex items-baseline justify-between mb-1">
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                    {label}
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                    Last {data.length} days
                </p>
            </div>
            <p className="text-2xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>
                {total}
            </p>

            <div style={{ width: "100%", height: 140 }}>
                <ResponsiveContainer>
                    <AreaChart data={chartData} margin={{ top: 8, right: 6, bottom: 0, left: 6 }}>
                        <defs>
                            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={color} stopOpacity={0.3} />
                                <stop offset="100%" stopColor={color} stopOpacity={0} />
                            </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke={gridColor} />
                        <Tooltip
                            content={(props) => <ChartTooltip {...props} ink={ink} />}
                            cursor={{ stroke: gridColor, strokeDasharray: "2 2" }}
                        />
                        <Area
                            type="monotone"
                            dataKey="value"
                            stroke={color}
                            strokeWidth={2.5}
                            fill={`url(#${gradientId})`}
                            dot={false}
                            activeDot={{ r: 4.5, fill: color, stroke: "var(--color-canvas)", strokeWidth: 2 }}
                            isAnimationActive
                            animationDuration={900}
                            animationEasing="ease-out"
                        />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>
    );
}

import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type BadgeTone = "neutral" | "green" | "red" | "purple" | "amber" | "lime";

const toneClass: Record<BadgeTone, string> = {
    neutral: "badge-gray",
    green: "badge-green",
    red: "badge-red",
    purple: "badge-purple",
    amber: "badge-amber",
    lime: "badge-lime",
};

export function Badge({
    tone = "neutral",
    className,
    ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
    return <span className={cn("badge", toneClass[tone], className)} {...props} />;
}

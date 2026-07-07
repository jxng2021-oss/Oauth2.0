import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type BadgeTone = "neutral" | "green" | "red" | "purple";

const toneClass: Record<BadgeTone, string> = {
    neutral: "badge-gray",
    green: "badge-green",
    red: "badge-red",
    purple: "badge-purple",
};

export function Badge({
    tone = "neutral",
    className,
    ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
    return <span className={cn("badge-pill", toneClass[tone], className)} {...props} />;
}

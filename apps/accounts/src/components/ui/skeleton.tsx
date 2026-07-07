import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
    return (
        <div
            className={cn("animate-pulse rounded-lg", className)}
            style={{ background: "var(--color-hairline-soft)" }}
            {...props}
        />
    );
}

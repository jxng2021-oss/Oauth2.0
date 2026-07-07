import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type CardVariant = "soft" | "mockup" | "glass";

const variantClass: Record<CardVariant, string> = {
    soft: "card-soft",
    mockup: "card-mockup",
    glass: "glass-card",
};

export function Card({
    variant = "mockup",
    className,
    ...props
}: HTMLAttributes<HTMLDivElement> & { variant?: CardVariant }) {
    return <div className={cn(variantClass[variant], className)} {...props} />;
}

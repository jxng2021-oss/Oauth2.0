import { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

type CardVariant = "default" | "soft" | "glass";

const variantClass: Record<CardVariant, string> = {
    default: "card",
    soft: "card-soft",
    glass: "glass-card",
};

export function Card({
    variant = "default",
    className,
    ...props
}: HTMLAttributes<HTMLDivElement> & { variant?: CardVariant }) {
    return <div className={cn(variantClass[variant], className)} {...props} />;
}

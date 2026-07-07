import { ButtonHTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/cn";

type ButtonVariant = "primary" | "secondary" | "icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
}

const variantClass: Record<ButtonVariant, string> = {
    primary: "btn-primary",
    secondary: "btn-ghost",
    icon: "btn-icon-circular",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ variant = "primary", className, ...props }, ref) => (
        <button ref={ref} className={cn(variantClass[variant], className)} {...props} />
    )
);
Button.displayName = "Button";

import { ButtonHTMLAttributes, forwardRef } from "react";
import { cn } from "@/lib/cn";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: "md" | "sm";
}

const variantClass: Record<ButtonVariant, string> = {
    primary: "btn-primary",
    secondary: "btn-secondary",
    danger: "btn-danger",
    ghost: "btn-ghost",
    icon: "btn-icon-circular",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
    ({ variant = "primary", size = "md", className, type = "button", ...props }, ref) => (
        <button
            ref={ref}
            type={type}
            className={cn(variantClass[variant], size === "sm" && variant !== "icon" && "btn-sm", className)}
            {...props}
        />
    )
);
Button.displayName = "Button";

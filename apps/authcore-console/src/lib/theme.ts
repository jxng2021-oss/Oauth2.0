"use client";

// Console colour theme. Dark is the default; the choice is stored in localStorage and applied
// to <html data-theme> (layout.tsx applies it before first paint to avoid a flash).

export type Theme = "light" | "dark" | "system";

export const THEME_KEY = "authcore-theme";
export const DEFAULT_THEME: Theme = "dark";

export function readTheme(): Theme {
    if (typeof window === "undefined") return DEFAULT_THEME;
    return (localStorage.getItem(THEME_KEY) as Theme | null) ?? DEFAULT_THEME;
}

export function resolveTheme(theme: Theme): "light" | "dark" {
    if (theme !== "system") return theme;
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme: Theme) {
    document.documentElement.setAttribute("data-theme", resolveTheme(theme));
}

export function setTheme(theme: Theme) {
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    window.dispatchEvent(new CustomEvent("authcore-theme", { detail: theme }));
}

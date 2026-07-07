export const APPEARANCES = ["light", "dark", "blue", "green", "grey"] as const;
export type Appearance = (typeof APPEARANCES)[number];

/** Applies a client's chosen appearance (from the `appearance` query param) to the page. */
export function applyAppearance(value: string | null): void {

    const appearance: Appearance = (APPEARANCES as readonly string[]).includes(value ?? "")
        ? (value as Appearance)
        : "light";

    if (appearance === "light") {
        document.documentElement.removeAttribute("data-theme");
    } else {
        document.documentElement.setAttribute("data-theme", appearance);
    }
}

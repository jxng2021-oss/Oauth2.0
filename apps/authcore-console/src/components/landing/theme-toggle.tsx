"use client";

// Sun/moon theme switch in the navbar. The icon morphs purely in CSS from <html data-lp-theme>,
// so a switch re-renders nothing; the click hands the button's centre to the vein transition.

import { useSyncExternalStore } from "react";
import { getTheme, subscribeTheme, toggleTheme } from "./theme";
import s from "./landing.module.css";

export default function ThemeToggle() {
    const theme = useSyncExternalStore(subscribeTheme, getTheme, () => "light" as const);
    const dark = theme === "dark";
    return (
        <button
            type="button"
            className={s.themeBtn}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
            aria-pressed={dark}
            onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                toggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
            }}
        >
            <svg className={s.themeIcon} viewBox="0 0 24 24" aria-hidden>
                <mask id="lp-moon-cut">
                    <rect width="24" height="24" fill="#fff" />
                    <circle className={s.themeCut} cx="24" cy="4" r="6.5" fill="#000" />
                </mask>
                <circle className={s.themeCore} cx="12" cy="12" r="5" fill="currentColor" mask="url(#lp-moon-cut)" />
                <g className={s.themeRays} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                    <path d="M12 1.8v2.2M12 20v2.2M1.8 12h2.2M20 12h2.2M4.8 4.8l1.55 1.55M17.65 17.65l1.55 1.55M4.8 19.2l1.55-1.55M17.65 6.35l1.55-1.55" />
                </g>
            </svg>
        </button>
    );
}

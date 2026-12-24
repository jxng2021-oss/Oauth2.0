// Shared <head>-level pieces of the marketing look, used by the landing page and the console's
// sign-in / sign-up pages: the three typefaces and the
// theme tokens + theme-switch transition styles.

import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";

// Marketing typography only; the dashboard keeps its own fonts.
const serif = Instrument_Serif({
    subsets: ["latin"],
    weight: "400",
    style: ["normal", "italic"],
    variable: "--font-serif",
    display: "swap",
});
const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

/** Font variable classes (--font-serif, --font-sans, --font-mono) for a wrapper element. */
export const landingFonts = `${serif.variable} ${sans.variable} ${mono.variable}`;

// Theme tokens and the theme-switch transition styles (components/landing/theme.ts): the old
// theme stays as a still View Transition snapshot underneath while the live new theme is revealed
// through the animated SVG mask #lp-veins-mask; reduced motion gets a 280 ms crossfade.
const THEME_CSS =
    ':root{--lp-page-bg:#ffffff;}:root[data-lp-theme="dark"]{--lp-page-bg:#0b0b0b;}@keyframes lp-vt-hold{from{opacity:1;}to{opacity:1;}}html.lp-veins::view-transition-old(root),html.lp-veins::view-transition-new(root){animation:lp-vt-hold 1.7s linear both;mix-blend-mode:normal;}html.lp-veins::view-transition-new(root){mask:url(#lp-veins-mask);}@keyframes lp-vt-out{to{opacity:0;}}@keyframes lp-vt-in{from{opacity:0;}}html.lp-vt-fade::view-transition-old(root){animation:lp-vt-out 0.28s ease both;}html.lp-vt-fade::view-transition-new(root){animation:lp-vt-in 0.28s ease both;}html.lp-theme-fade,html.lp-theme-fade *{transition:background-color 0.28s ease,color 0.28s ease,border-color 0.28s ease !important;}';

// The pre-paint theme and motion scripts are in landing-scripts.ts (run from the root layout).
export function LandingHead() {
    return <style dangerouslySetInnerHTML={{ __html: THEME_CSS }} />;
}

// Pre-paint scripts for the marketing and sign-in pages, inlined in the root layout's <head>
// (app/layout.tsx). They live there, not in the nested layouts, because React never executes a
// <script> it renders on the client (e.g. after navigating from the landing page to /auth/login).
// Both are harmless on other pages: they only set data-lp-theme / data-lp-motion on <html>, which
// only the marketing styles read. Kept free of next/font so the dashboard loads no landing fonts.

// Runs before the page paints. Marks <html> so reveal start states apply (never under reduced
// motion), and removes the mark again if the page's JS has not started within 4s, so content
// can never stay hidden.
export const MOTION_INIT = `(function(){try{if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;var d=document.documentElement;d.setAttribute("data-lp-motion","");setTimeout(function(){if(!window.__lpMotionReady)d.removeAttribute("data-lp-motion")},4000)}catch(e){}})();`;

// Runs before first paint: applies the saved marketing theme so there is no flash. The landing
// page is light unless the visitor chose dark (the key is shared with the console's own setting).
export const THEME_INIT = `(function(){try{var t=localStorage.getItem("authcore-theme");if(t==="system")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.setAttribute("data-lp-theme",t==="dark"?"dark":"light")}catch(e){document.documentElement.setAttribute("data-lp-theme","light")}})();`;

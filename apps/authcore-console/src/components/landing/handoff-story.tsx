"use client";

// "How it works": one user signing in to Northwind, page by page, in ONE stationary browser
// window. Only the window's contents change (old page out 150ms, new page in 250ms), along with
// the URL, the stage heading and the description.
//
// Desktop with motion: the section is a short sticky stretch; scrolling advances the pages and
// the stage list jumps to any stage. Elsewhere (mobile, reduced motion): normal flow, stage tabs
// plus previous / next.
//
// Sequence (pre-overhaul walkthrough, pages from apps/oauth):
//   1 Your app sends them to us.   northwind.app/login
//   2 We check who they are.       auth.authcore.dev/login  ->  /security/verify (two-factor on)
//   3 They choose. We sign.        auth.authcore.dev/consent
//   4 Your app lets them in.       northwind.app/dashboard

import { Lock } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppDashboardPage, AppSignInPage, HostedConsentPage, HostedLoginPage, HostedVerifyPage } from "./auth-pages";
import h from "./handoff-story.module.css";

const STAGES = [
    { n: "01", title: "Your app sends them to us." },
    { n: "02", title: "We check who they are." },
    { n: "03", title: "They choose. We sign." },
    { n: "04", title: "Your app lets them in." },
] as const;

type Page = { stage: number; url: string; host: string; path: string; Screen: () => ReactNode; body: ReactNode };

const PAGES: Page[] = [
    {
        stage: 0,
        url: "northwind.app/login",
        host: "northwind.app",
        path: "/login",
        Screen: AppSignInPage,
        body: (
            <>
                Alex clicks <b>Continue with AuthCore</b>. Northwind redirects to AuthCore&apos;s hosted page with a
                PKCE challenge, so passwords never touch your code.
            </>
        ),
    },
    {
        stage: 1,
        url: "auth.authcore.dev/login",
        host: "auth.authcore.dev",
        path: "/login",
        Screen: HostedLoginPage,
        body: <>AuthCore shows the sign-in methods your app allows. Alex enters their email and password.</>,
    },
    {
        stage: 1,
        url: "auth.authcore.dev/security/verify",
        host: "auth.authcore.dev",
        path: "/security/verify",
        Screen: HostedVerifyPage,
        body: (
            <>
                Two-factor is on for Alex&apos;s account, so AuthCore asks for the code from their authenticator app. A
                passkey or a backup code works too.
            </>
        ),
    },
    {
        stage: 2,
        url: "auth.authcore.dev/consent",
        host: "auth.authcore.dev",
        path: "/consent",
        Screen: HostedConsentPage,
        body: (
            <>
                Alex sees exactly what Northwind is asking for and allows it. AuthCore signs short-lived tokens with
                Northwind&apos;s own RS256 key.
            </>
        ),
    },
    {
        stage: 3,
        url: "northwind.app/dashboard",
        host: "northwind.app",
        path: "/dashboard",
        Screen: AppDashboardPage,
        body: (
            <>
                AuthCore sends Alex back with a one-time code. Northwind exchanges it for tokens, checks them with{" "}
                <code>authcore.verifyAccessToken(token)</code>, and Alex is in.
            </>
        ),
    },
];

const N = PAGES.length;
const firstPageOf = (stage: number) => PAGES.findIndex((p) => p.stage === stage);

const SCROLL_QUERY = "(min-width: 960px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)";
const subscribe = (cb: () => void) => {
    const mq = window.matchMedia(SCROLL_QUERY);
    mq.addEventListener("change", cb);
    return () => mq.removeEventListener("change", cb);
};
const getScrollMode = () => window.matchMedia(SCROLL_QUERY).matches;
const getScrollModeServer = () => false;

export default function HandoffStory() {
    const scrollMode = useSyncExternalStore(subscribe, getScrollMode, getScrollModeServer);
    const trackRef = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState(0);
    const [selected, setSelected] = useState(0);
    const [phase, setPhase] = useState<"in" | "out">("in");
    const target = useRef(0);
    const timer = useRef<number | undefined>(undefined);

    /** Old page fades out (150ms), then the next page is mounted and fades in (250ms). */
    const go = useCallback((i: number) => {
        const next = Math.max(0, Math.min(N - 1, i));
        if (next === target.current) return;
        target.current = next;
        setSelected(next);
        if (timer.current !== undefined) return; // already fading out: the latest target wins
        setPhase("out");
        timer.current = window.setTimeout(() => {
            timer.current = undefined;
            setShown(target.current);
            setPhase("in");
        }, 150);
    }, []);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    // Scroll mode: map scroll progress through the track to a page.
    useEffect(() => {
        if (!scrollMode) return;
        let raf = 0;
        const update = () => {
            raf = 0;
            const el = trackRef.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            const span = r.height - window.innerHeight;
            const p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
            go(Math.min(N - 1, Math.floor(p * N)));
        };
        const onScroll = () => {
            if (!raf) raf = requestAnimationFrame(update);
        };
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onScroll);
        };
    }, [scrollMode, go]);

    const selectStage = (stage: number) => {
        const i = firstPageOf(stage);
        const el = trackRef.current;
        if (scrollMode && el) {
            const top = el.getBoundingClientRect().top + window.scrollY;
            const span = el.offsetHeight - window.innerHeight;
            // Land in the middle of that page's scroll band.
            window.scrollTo({ top: top + span * ((i + 0.5) / N), behavior: "smooth" });
        } else {
            go(i);
        }
    };

    const page = PAGES[shown];
    const activeStage = PAGES[selected].stage;
    const { Screen } = page;

    return (
        <section className={h.story} aria-labelledby="how-title" data-mode={scrollMode ? "scroll" : "flow"}>
            <div
                ref={trackRef}
                className={h.track}
                style={scrollMode ? { height: `calc(100vh + ${(N - 1) * 52}vh)` } : undefined}
            >
                <div className={h.stick}>
                    <div className={h.grid}>
                        <div className={h.text}>
                            <p className={h.eyebrow}>How it works</p>
                            <h2 id="how-title" className={h.title}>
                                One sign-in, start&nbsp;to&nbsp;finish.
                            </h2>

                            <ol className={h.stages} aria-label="Stages">
                                {STAGES.map((st, k) => {
                                    const on = k === activeStage;
                                    const pagesInStage = PAGES.map((p, i) => ({ p, i })).filter((x) => x.p.stage === k);
                                    return (
                                        <li key={st.n}>
                                            <button
                                                type="button"
                                                className={h.stage}
                                                aria-current={on ? "step" : undefined}
                                                onClick={() => selectStage(k)}
                                            >
                                                <span className={h.stageNum}>{st.n}</span>
                                                <span className={h.stageTitle}>{st.title}</span>
                                                {pagesInStage.length > 1 && (
                                                    <span className={h.dots} aria-hidden>
                                                        {pagesInStage.map(({ i }) => (
                                                            <i key={i} data-on={i === selected ? "" : undefined} />
                                                        ))}
                                                    </span>
                                                )}
                                            </button>
                                        </li>
                                    );
                                })}
                            </ol>

                            <div className={h.caption} aria-live="polite">
                                <p key={`t${shown}`} className={h.capTitle} data-phase={phase}>
                                    {STAGES[page.stage].title}
                                </p>
                                <p key={`b${shown}`} className={h.capBody} data-phase={phase}>
                                    {page.body}
                                </p>
                            </div>

                            {!scrollMode && (
                                <div className={h.pager}>
                                    <button
                                        type="button"
                                        onClick={() => go(target.current - 1)}
                                        disabled={selected === 0}
                                    >
                                        Previous
                                    </button>
                                    <span className={h.pagerCount}>
                                        {selected + 1} / {N}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => go(target.current + 1)}
                                        disabled={selected === N - 1}
                                    >
                                        Next page
                                    </button>
                                </div>
                            )}
                        </div>

                        <div className={h.browserWrap}>
                            <div className={h.browser} role="img" aria-label={`Browser showing ${page.url}`}>
                                <div className={h.chrome}>
                                    <span className={h.lights}>
                                        <i />
                                        <i />
                                        <i />
                                    </span>
                                    <span className={h.url}>
                                        <Lock size={11} aria-hidden />
                                        <span key={`u${shown}`} data-phase={phase} className={h.urlText}>
                                            <b>{page.host}</b>
                                            {page.path}
                                        </span>
                                    </span>
                                    <span className={h.chromeSpacer} />
                                </div>
                                <div className={h.viewport} aria-hidden>
                                    <div key={shown} className={h.screen} data-phase={phase}>
                                        <Screen />
                                    </div>
                                </div>
                            </div>
                            <p className={h.note}>
                                Northwind is an example app. The screens replicate AuthCore&apos;s hosted sign-in pages.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

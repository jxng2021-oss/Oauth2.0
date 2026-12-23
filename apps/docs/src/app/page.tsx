"use client";

// Docs home. The particle cloud behind the page morphs through one shape per chapter as you
// scroll: identity sphere → sign-in ring → token slabs → workspace clusters → event helix → bloom.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import SiteHeader from "@/components/site-header";
import { NAV, CONSOLE_URL } from "@/lib/nav";
import s from "./home.module.css";

// WebGL only exists in the browser — never render the scene on the server.
const ParticleField = dynamic(() => import("@/components/particle-field"), { ssr: false });

const CHAPTERS = ["Docs", "Sign-in", "Tokens", "Workspaces", "Events", "Build"] as const;

function useChapterProgress(count: number) {
    const progressRef = useRef(0);
    const [active, setActive] = useState(0);

    useEffect(() => {
        let frame = 0;
        const update = () => {
            frame = 0;
            const sections = Array.from(document.querySelectorAll<HTMLElement>("[data-chapter]"));
            if (!sections.length) return;
            const y = window.scrollY;
            const tops = sections.map((el) => el.offsetTop);
            let i = 0;
            while (i < tops.length - 1 && y >= tops[i + 1]) i++;
            // Linear: the cloud reaches chapter i's shape exactly as that chapter reaches the top.
            let progress = i;
            if (i < tops.length - 1) progress = i + (y - tops[i]) / Math.max(1, tops[i + 1] - tops[i]);
            progressRef.current = Math.min(progress, count - 1);
            setActive(Math.min(Math.round(progress), count - 1));
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        return () => {
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, [count]);

    return { progressRef, active };
}

function usePointer() {
    const pointerRef = useRef({ x: 0, y: 0 });
    useEffect(() => {
        const onMove = (e: PointerEvent) => {
            pointerRef.current = {
                x: (e.clientX / window.innerWidth) * 2 - 1,
                y: (e.clientY / window.innerHeight) * 2 - 1,
            };
        };
        window.addEventListener("pointermove", onMove, { passive: true });
        return () => window.removeEventListener("pointermove", onMove);
    }, []);
    return pointerRef;
}

function useReveal() {
    useEffect(() => {
        const els = document.querySelectorAll<HTMLElement>("[data-reveal]");
        const io = new IntersectionObserver(
            (entries) => {
                for (const e of entries) if (e.isIntersecting) e.target.classList.add(s.visible);
            },
            { threshold: 0.2 }
        );
        els.forEach((el) => io.observe(el));
        return () => io.disconnect();
    }, []);
}

type Topic = { href: string; title: string; body: string };

function Chapter({ index, label, title, body, topics, side }: {
    index: number;
    label: string;
    title: React.ReactNode;
    body: string;
    topics: Topic[];
    side: "left" | "right";
}) {
    return (
        <section data-chapter={index} className={`${s.chapter} ${side === "left" ? s.left : s.right}`}>
            <div data-reveal className={s.block}>
                <div className={s.eyebrow}><span className={s.index}>{String(index).padStart(2, "0")}</span>—<span>{label}</span></div>
                <h2 className={s.title}>{title}</h2>
                <p className={s.body}>{body}</p>
                <ul className={s.topics}>
                    {topics.map((t) => (
                        <li key={t.href}>
                            <Link href={t.href} className={s.topic}>
                                <span className={s.topicTitle}>{t.title}<span aria-hidden className={s.topicArrow}>→</span></span>
                                <span className={s.topicBody}>{t.body}</span>
                            </Link>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

export default function DocsHome() {
    const { progressRef, active } = useChapterProgress(CHAPTERS.length);
    const pointerRef = usePointer();
    useReveal();

    const goTo = (i: number) => {
        document.querySelector(`[data-chapter="${i}"]`)?.scrollIntoView({ behavior: "smooth" });
    };

    const openSearch = () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }));
    };

    return (
        <div className={s.page}>
            <div className={s.stage} aria-hidden>
                <ParticleField progressRef={progressRef} pointerRef={pointerRef} />
            </div>
            <div className={s.vignette} aria-hidden />

            <SiteHeader transparent />

            <nav className={s.rail} aria-label="Sections of this page">
                {CHAPTERS.map((label, i) => (
                    <button
                        key={label}
                        type="button"
                        onClick={() => goTo(i)}
                        className={`${s.railItem} ${active === i ? s.railActive : ""}`}
                        aria-current={active === i ? "step" : undefined}
                    >
                        <span className={s.railLabel}>{label}</span>
                        <span className={s.railTick} />
                    </button>
                ))}
            </nav>

            <main className={s.content}>
                {/* 00 — Hero */}
                <section data-chapter={0} className={`${s.chapter} ${s.left}`}>
                    <div data-reveal className={`${s.block} ${s.hero}`}>
                        <div className={s.eyebrow}><span className={s.dot} />AuthCore documentation</div>
                        <h1 className={s.heroTitle}>Everything you need<br /><em>to ship sign-in.</em></h1>
                        <p className={s.heroSub}>
                            Guides, concepts and a complete reference for adding AuthCore to your app,
                            from the first redirect to verifying tokens on every request.
                        </p>
                        <button type="button" className={s.bigSearch} onClick={openSearch}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                            <span>Search the docs</span>
                            <kbd>Ctrl K</kbd>
                        </button>
                        <div className={s.actions}>
                            <Link href="/quickstart" className={s.btnPrimary}>Quickstart <span aria-hidden>→</span></Link>
                            <Link href="/introduction" className={s.btnGhost}>Introduction</Link>
                        </div>
                    </div>
                    <div className={s.hint} aria-hidden>
                        <span>Scroll</span>
                        <span className={s.hintLine} />
                    </div>
                </section>

                <Chapter
                    index={1}
                    side="left"
                    label="Sign-in"
                    title={<>One door<br />for every user.</>}
                    body="Your app redirects to AuthCore, AuthCore checks who the user is, and sends them back with a code. Start here."
                    topics={[
                        { href: "/quickstart", title: "Quickstart: Express", body: "Sign-in, sessions and protected routes in four steps." },
                        { href: "/concepts/sign-in-flow", title: "The sign-in flow", body: "Authorization Code + PKCE, step by step." },
                        { href: "/applications", title: "Register an application", body: "Client ID, secret and redirect URIs." },
                    ]}
                />

                <Chapter
                    index={2}
                    side="right"
                    label="Tokens"
                    title={<>Header. Payload.<br />Signature.</>}
                    body="What your app gets back: short-lived JWTs signed with your application's own key, and how to trust them."
                    topics={[
                        { href: "/concepts/tokens", title: "Tokens", body: "Access, ID and refresh tokens, claims and rotation." },
                        { href: "/concepts/signing-keys", title: "Signing keys & JWKS", body: "Per-app RS256 keys and how verification finds them." },
                        { href: "/sdk/client", title: "AuthCore client", body: "verifyAccessToken, refreshTokens and friends." },
                    ]}
                />

                <Chapter
                    index={3}
                    side="left"
                    label="Workspaces"
                    title={<>Separate apps,<br />separate worlds.</>}
                    body="Workspaces group your applications. Each app has its own keys, settings, roles and users' consents."
                    topics={[
                        { href: "/concepts/workspaces", title: "Workspaces & applications", body: "What belongs where, and why it's isolated." },
                        { href: "/guides/roles-permissions", title: "Roles & permissions", body: "Gate routes on roles you define in the console." },
                        { href: "/sdk/middleware", title: "Express middleware", body: "requireAuth, requireScope, requireRole." },
                    ]}
                />

                <Chapter
                    index={4}
                    side="right"
                    label="Events"
                    title={<>Every sign-in,<br />as it happens.</>}
                    body="Sessions refresh silently, logouts revoke for real, and every event can reach your backend as a signed webhook."
                    topics={[
                        { href: "/guides/webhooks", title: "Webhooks", body: "Signed events for sign-ins, consents and users." },
                        { href: "/sdk/sessions", title: "Sessions", body: "Encrypted cookies, silent refresh, logout." },
                        { href: "/reference/endpoints", title: "OAuth endpoints", body: "Every public endpoint the server exposes." },
                    ]}
                />

                {/* 05 — Build */}
                <section data-chapter={5} className={`${s.chapter} ${s.center}`}>
                    <div data-reveal className={`${s.block} ${s.finalBlock}`}>
                        <div className={s.eyebrow}><span className={s.index}>05</span>—<span>Build</span></div>
                        <h2 className={s.title} style={{ fontSize: "clamp(40px, 6vw, 80px)" }}>Pick a starting point.</h2>
                        <div className={s.grid}>
                            {NAV.map((sec) => (
                                <div key={sec.title} className={s.gridCol}>
                                    <div className={s.gridTitle}>{sec.title}</div>
                                    <ul>
                                        {sec.links.map((l) => (
                                            <li key={l.href}><Link href={l.href}>{l.title}</Link></li>
                                        ))}
                                    </ul>
                                </div>
                            ))}
                        </div>
                        <div className={s.actions} style={{ justifyContent: "center", marginTop: 40 }}>
                            <Link href="/quickstart" className={s.btnPrimary}>Start the quickstart <span aria-hidden>→</span></Link>
                            <a href={CONSOLE_URL} className={s.btnGhost}>Open the console</a>
                        </div>
                    </div>
                </section>
            </main>

            <footer className={s.footer}>
                <span>© {new Date().getFullYear()} AuthCore</span>
                <div className={s.footerLinks}>
                    <Link href="/introduction">Introduction</Link>
                    <Link href="/quickstart">Quickstart</Link>
                    <Link href="/reference/endpoints">API reference</Link>
                    <a href={CONSOLE_URL}>Console</a>
                </div>
            </footer>
        </div>
    );
}

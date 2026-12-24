"use client";

// Hero product shot: two real HTML panels (a hosted sign-in window and the decoded access token it
// produces, both with fictional values) on a quiet light stage. Entrances are pure CSS; this adds a
// small fine-pointer parallax. No loop under reduced motion or on touch / narrow screens.

import { useEffect, useRef } from "react";
import { Mark } from "./primitives";
import s from "./landing.module.css";

export default function HeroVisual() {
    const root = useRef<HTMLDivElement>(null);
    const login = useRef<HTMLDivElement>(null);
    const token = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = root.current;
        if (!el) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const fine = window.matchMedia("(pointer: fine) and (min-width: 960px)");
        if (reduced.matches || !fine.matches) return;

        let raf = 0;
        let inView = true;
        const target = { x: 0, y: 0 };
        const cur = { x: 0, y: 0 };

        const apply = (node: HTMLDivElement | null, v: string) => {
            if (node) node.style.transform = v;
        };

        const frame = () => {
            raf = 0;
            // Ease toward the pointer target; settles back to rest on leave.
            cur.x += (target.x - cur.x) * 0.06;
            cur.y += (target.y - cur.y) * 0.06;
            // Opposite to the camera move, like near objects against a far scene.
            apply(login.current, `translate3d(${cur.x * -7}px, ${cur.y * -5}px, 0)`);
            apply(token.current, `translate3d(${cur.x * -11}px, ${cur.y * -7}px, 0)`);
            const moving = Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) > 0.002;
            if (moving && inView && !document.hidden) raf = requestAnimationFrame(frame);
        };
        const kick = () => {
            if (!raf && inView && !document.hidden) raf = requestAnimationFrame(frame);
        };

        const onMove = (e: PointerEvent) => {
            if (e.pointerType !== "mouse") return;
            const r = el.getBoundingClientRect();
            target.x = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
            target.y = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
            kick();
        };
        const onLeave = () => {
            target.x = 0;
            target.y = 0;
            kick();
        };
        const io = new IntersectionObserver(([e]) => {
            inView = e.isIntersecting;
            kick();
        });
        const onVis = () => kick();

        io.observe(el);
        el.addEventListener("pointermove", onMove);
        el.addEventListener("pointerleave", onLeave);
        document.addEventListener("visibilitychange", onVis);
        kick();

        return () => {
            cancelAnimationFrame(raf);
            io.disconnect();
            el.removeEventListener("pointermove", onMove);
            el.removeEventListener("pointerleave", onLeave);
            document.removeEventListener("visibilitychange", onVis);
            [login, token].forEach((r) => {
                if (r.current) r.current.style.transform = "";
            });
        };
    }, []);

    return (
        <div ref={root} className={s.heroVisual}>
            <div className={s.heroCam}>
                {/* Illustrative product UI: real text, but not interactive (no focusable faux form). */}
                <div ref={login} className={s.heroLoginLayer} aria-hidden>
                    <div className={`${s.heroLogin} ${s.heroLoginEnter}`}>
                        <div className={s.winBar}>
                            <span className={s.lights}>
                                <i />
                                <i />
                                <i />
                            </span>
                            <span className={s.winUrl}>auth.authcore.dev/login</span>
                        </div>
                        <div className={s.heroLoginBody}>
                            <div className={s.wordmarkSm}>
                                <Mark />
                                authcore
                            </div>
                            <p className={s.heroLoginTitle}>Sign in to continue to Northwind</p>
                            <div className={s.fakeInput}>alex@northwind.app</div>
                            <div className={s.fakeBtn}>Continue</div>
                            <div className={s.fakeGhost}>Use a passkey</div>
                        </div>
                    </div>
                </div>

                <div ref={token} className={s.heroTokenLayer} aria-hidden>
                    <div className={`${s.heroToken} ${s.heroTokenEnter}`}>
                        <div className={s.heroTokenHead}>
                            <span>access_token</span>
                            <span className={s.verified}>
                                <svg
                                    width="11"
                                    height="11"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="3"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                >
                                    <path d="M5 12l5 5 9-10" />
                                </svg>
                                signature verified
                            </span>
                        </div>
                        <pre className={s.claims}>
                            {"{\n"}
                            {"  "}
                            <span className={s.k}>&quot;iss&quot;</span>:{" "}
                            <span className={s.v}>&quot;https://auth.authcore.dev&quot;</span>,{"\n"}
                            {"  "}
                            <span className={s.k}>&quot;aud&quot;</span>:{" "}
                            <span className={s.v}>&quot;northwind&quot;</span>,{"\n"}
                            {"  "}
                            <span className={s.k}>&quot;sub&quot;</span>:{" "}
                            <span className={s.v}>&quot;usr_8d18…&quot;</span>,{"\n"}
                            {"  "}
                            <span className={s.k}>&quot;scope&quot;</span>:{" "}
                            <span className={s.v}>&quot;openid profile email&quot;</span>,{"\n"}
                            {"  "}
                            <span className={s.k}>&quot;exp&quot;</span>: <span className={s.v}>1796400000</span>
                            {"\n"}
                            {"}"}
                        </pre>
                        <div className={s.heroTokenFoot}>
                            <span>alg RS256</span>
                            <span>kid 9c1e</span>
                            <span>example</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

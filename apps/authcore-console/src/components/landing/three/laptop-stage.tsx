"use client";

// Console section stage: the 3D laptop (laptop-scene.tsx) plus the live console DOM that the scene
// maps onto its display. Scroll drives the lid: it starts opening as the stage enters the viewport
// and is fully open once the stage is well into view, then simply holds; scrolling back up
// reverses it. Scrolling itself is never intercepted. Phones and reduced motion get it open.

import { useCallback, useEffect, useRef } from "react";
import ConsolePreview from "../console-preview";
import { laptopBus, SCREEN_PX, SCREEN_SCALE } from "./laptop-bus";
import SceneHost from "./scene-host";
import s from "./three.module.css";

const STILL = "(max-width: 767px), (pointer: coarse), (prefers-reduced-motion: reduce)";

export default function LaptopStage() {
    const stage = useRef<HTMLDivElement>(null);

    const screen = useCallback((el: HTMLDivElement | null) => {
        laptopBus.screen = el;
        return () => {
            if (laptopBus.screen === el) laptopBus.screen = null;
        };
    }, []);

    useEffect(() => {
        const el = stage.current;
        if (!el) return;
        const mq = window.matchMedia(STILL);
        let raf = 0;
        const measure = () => {
            raf = 0;
            laptopBus.still = mq.matches;
            const r = el.getBoundingClientRect();
            const vh = window.innerHeight;
            // 0 when the stage's top reaches the bottom of the viewport, 1 when it is ~15% from the top.
            laptopBus.progress = Math.min(1, Math.max(0, (vh - r.top) / (vh * 0.85)));
        };
        const onScroll = () => {
            if (!raf) raf = requestAnimationFrame(measure);
        };
        measure();
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("resize", onScroll);
        mq.addEventListener("change", onScroll);
        return () => {
            cancelAnimationFrame(raf);
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("resize", onScroll);
            mq.removeEventListener("change", onScroll);
        };
    }, []);

    return (
        <div ref={stage} className={s.laptopStage}>
            <SceneHost scene="laptop" className={s.laptopCanvas} />
            {/* Same box as the canvas, so projected pixel coordinates line up. */}
            <div className={`${s.laptopCanvas} ${s.laptopOverlay}`}>
                <div
                    ref={screen}
                    className={s.laptopScreen}
                    style={{ width: SCREEN_PX.w * SCREEN_SCALE, height: SCREEN_PX.h * SCREEN_SCALE }}
                >
                    <div
                        className={s.laptopZoom}
                        style={{ width: SCREEN_PX.w, height: SCREEN_PX.h, zoom: SCREEN_SCALE }}
                    >
                        <ConsolePreview />
                    </div>
                    <span className={s.screenGlare} aria-hidden />
                </div>
            </div>
        </div>
    );
}

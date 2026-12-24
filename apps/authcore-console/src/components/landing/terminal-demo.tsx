"use client";

// Purely visual replay of the real setup commands: each command appears in order (~0.35s apart)
// with its output 0.2s later, once, when the terminal scrolls into view. Nothing is executed.
// All text is in the DOM from the start (selectable, readable by assistive tech); only its
// opacity is staged, and under reduced motion it is simply shown.

import { useEffect, useRef, type CSSProperties } from "react";
import { TERMINAL } from "./content";
import s from "./landing.module.css";

export default function TerminalDemo() {
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const io = new IntersectionObserver(
            ([e]) => {
                if (e.isIntersecting) {
                    el.dataset.play = "";
                    io.disconnect();
                }
            },
            { rootMargin: "0px 0px -15% 0px" }
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    return (
        <div ref={ref} className={s.terminal} role="group" aria-label="Commands to run AuthCore locally">
            <div className={s.termBar} aria-hidden>
                <span className={s.lights}>
                    <i />
                    <i />
                    <i />
                </span>
            </div>
            <div className={s.termBody}>
                {TERMINAL.map((x, i) => {
                    const at = 0.25 + i * 0.7;
                    return (
                        <div key={x.cmd} className={s.termGroup}>
                            <div className={s.termLine} style={{ "--d": `${at}s` } as CSSProperties}>
                                <span className={s.prompt} aria-hidden>
                                    $
                                </span>{" "}
                                {x.cmd}
                            </div>
                            <div className={s.termOut} style={{ "--d": `${at + 0.2}s` } as CSSProperties}>
                                {x.out}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

"use client";

// The four real SDK snippets as selectable, highlighted DOM text. ARIA tabs with arrow-key
// navigation; no auto-switching. On change the old code fades out (0.14s), swaps atomically,
// and the new lines fade in by groups. The editor height is fixed to the longest snippet.

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { CODE } from "./content";
import s from "./landing.module.css";

const KEYWORDS = new Set(["import", "from", "export", "const", "new", "async", "await", "return", "if"]);
const TOKEN = /(\/\/.*$)|(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b([A-Za-z_$][\w$]*)\b|(\d+)/gm;

function highlight(line: string): ReactNode[] {
    const out: ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(line))) {
        if (m.index > last) out.push(line.slice(last, m.index));
        const [text, comment, str, word] = m;
        const cls = comment
            ? s.tkComment
            : str
              ? s.tkString
              : word && KEYWORDS.has(word)
                ? s.tkKeyword
                : word && /^[A-Z]/.test(word)
                  ? s.tkType
                  : null;
        out.push(
            cls ? (
                <span key={m.index} className={cls}>
                    {text}
                </span>
            ) : (
                text
            )
        );
        last = m.index + text.length;
    }
    if (last < line.length) out.push(line.slice(last));
    return out;
}

const MAX_LINES = Math.max(...CODE.map((c) => c.code.split("\n").length));

export default function CodeTabs() {
    const [tab, setTab] = useState(0);
    const [shown, setShown] = useState(0);
    const [phase, setPhase] = useState<"in" | "out">("in");
    const tabs = useRef<(HTMLButtonElement | null)[]>([]);
    const timer = useRef(0);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const choose = (i: number) => {
        setTab(i);
        window.clearTimeout(timer.current); // rapid changes cancel the pending swap
        if (i === shown) {
            setPhase("in");
            return;
        }
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setShown(i);
            return;
        }
        setPhase("out");
        timer.current = window.setTimeout(() => {
            setShown(i);
            setPhase("in");
        }, 140);
    };

    const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
        const k = e.key;
        if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(k)) return;
        e.preventDefault();
        const n = CODE.length;
        const next = k === "Home" ? 0 : k === "End" ? n - 1 : (tab + (k === "ArrowRight" ? 1 : -1) + n) % n;
        choose(next);
        tabs.current[next]?.focus();
    };

    const active = CODE[shown];
    const lines = active.code.split("\n");

    return (
        <div className={s.codeWin} style={{ "--lines": MAX_LINES } as CSSProperties}>
            <div className={s.termBar} aria-hidden>
                <span className={s.lights}>
                    <i />
                    <i />
                    <i />
                </span>
            </div>
            <div className={s.codeTabs} role="tablist" aria-label="Express integration steps" onKeyDown={onKey}>
                {CODE.map((c, i) => (
                    <button
                        key={c.label}
                        ref={(el) => {
                            tabs.current[i] = el;
                        }}
                        id={`code-tab-${i}`}
                        type="button"
                        role="tab"
                        aria-selected={tab === i}
                        aria-controls="code-panel"
                        tabIndex={tab === i ? 0 : -1}
                        className={s.codeTab}
                        onClick={() => choose(i)}
                    >
                        <span className={s.codeTabNum}>{i + 1}</span>
                        {c.label}
                    </button>
                ))}
                <span className={s.codeTabBar} style={{ transform: `translateX(${tab * 100}%)` }} aria-hidden />
            </div>
            <div className={s.codeFile}>{active.file}</div>
            <pre
                id="code-panel"
                className={s.code}
                role="tabpanel"
                aria-labelledby={`code-tab-${tab}`}
                tabIndex={0}
                data-phase={phase}
            >
                <code key={shown}>
                    {lines.map((line, i) => (
                        <span
                            key={i}
                            className={s.codeLine}
                            style={{ "--d": `${Math.floor(i / 3) * 0.05}s` } as CSSProperties}
                        >
                            {highlight(line)}
                            {"\n"}
                        </span>
                    ))}
                </code>
            </pre>
        </div>
    );
}

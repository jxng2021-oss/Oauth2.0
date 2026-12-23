// Building blocks for docs pages: headings with anchors, code blocks, callouts, tables, steps.

import type { ReactNode } from "react";
import CopyButton from "./copy-button";
import s from "./content.module.css";

export function slug(text: string): string {
    return text
        .toLowerCase()
        .replace(/[`'"’]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
}

export function H2({ children, id }: { children: string; id?: string }) {
    const anchor = id ?? slug(children);
    return (
        <h2 id={anchor} className={s.heading}>
            <a href={`#${anchor}`} className={s.anchor} aria-hidden tabIndex={-1}>#</a>
            {children}
        </h2>
    );
}

export function H3({ children, id }: { children: string; id?: string }) {
    const anchor = id ?? slug(children);
    return (
        <h3 id={anchor} className={s.heading}>
            <a href={`#${anchor}`} className={s.anchor} aria-hidden tabIndex={-1}>#</a>
            {children}
        </h3>
    );
}

// ---- Minimal syntax highlighting (ts / js / bash / json / http) — no runtime dependency. ----

const KEYWORDS = new Set([
    "import", "from", "export", "const", "let", "var", "async", "await", "function", "return",
    "if", "else", "new", "class", "extends", "interface", "type", "default", "true", "false",
    "null", "undefined", "throw", "try", "catch", "of", "in", "for", "delete", "typeof",
]);

const TOKEN = /(\/\/[^\n]*|#[^\n]*)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)\b/g;

function highlight(code: string, lang: string): ReactNode[] {
    const out: ReactNode[] = [];
    let last = 0;
    let key = 0;
    const isShell = lang === "bash" || lang === "sh";
    for (const m of code.matchAll(TOKEN)) {
        const i = m.index ?? 0;
        if (i > last) out.push(code.slice(last, i));
        const [text, comment, str, num, word] = m;
        if (comment && (isShell || comment.startsWith("//"))) {
            out.push(<span key={key++} className="tok-c">{text}</span>);
        } else if (comment) {
            // A '#' that isn't a shell comment (e.g. inside a URL) — leave it as plain text.
            out.push(text);
        } else if (str) {
            out.push(<span key={key++} className="tok-s">{text}</span>);
        } else if (num && lang !== "bash") {
            out.push(<span key={key++} className="tok-n">{text}</span>);
        } else if (word && !isShell && KEYWORDS.has(word)) {
            out.push(<span key={key++} className="tok-k">{text}</span>);
        } else if (word && isShell && i === code.lastIndexOf("\n", i) + 1) {
            out.push(<span key={key++} className="tok-k">{text}</span>);
        } else {
            out.push(text);
        }
        last = i + text.length;
    }
    if (last < code.length) out.push(code.slice(last));
    return out;
}

export function Code({ children, lang = "ts", title }: { children: string; lang?: string; title?: string }) {
    const code = children.replace(/^\n+|\s+$/g, "");
    return (
        <figure className={s.code}>
            <figcaption className={s.codeBar}>
                <span className={s.codeTitle}>{title ?? lang}</span>
                <CopyButton text={code} />
            </figcaption>
            <pre className={s.pre}><code>{highlight(code, lang)}</code></pre>
        </figure>
    );
}

export function Callout({ kind = "note", title, children }: { kind?: "note" | "tip" | "warning"; title?: string; children: ReactNode }) {
    const label = title ?? { note: "Note", tip: "Tip", warning: "Careful" }[kind];
    return (
        <aside className={`${s.callout} ${s[kind]}`}>
            <div className={s.calloutTitle}>{label}</div>
            <div className={s.calloutBody}>{children}</div>
        </aside>
    );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
    return (
        <div className="table-wrap">
            <table>
                <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                    {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}
                </tbody>
            </table>
        </div>
    );
}

export function Steps({ children }: { children: ReactNode }) {
    return <ol className={s.steps}>{children}</ol>;
}

export function Step({ title, children }: { title: string; children: ReactNode }) {
    return (
        <li className={s.step}>
            <h3 id={slug(title)} className={s.stepTitle}>{title}</h3>
            <div className={s.stepBody}>{children}</div>
        </li>
    );
}

export function Cards({ children }: { children: ReactNode }) {
    return <div className={s.cards}>{children}</div>;
}

export function Card({ href, title, children }: { href: string; title: string; children: ReactNode }) {
    return (
        <a href={href} className={s.card}>
            <span className={s.cardTitle}>{title} <span aria-hidden>→</span></span>
            <span className={s.cardBody}>{children}</span>
        </a>
    );
}

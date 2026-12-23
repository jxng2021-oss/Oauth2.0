"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ALL_LINKS, sectionOf, type DocLink } from "@/lib/nav";
import s from "./shell.module.css";

function score(link: DocLink, q: string): number {
    const title = link.title.toLowerCase();
    const hay = `${title} ${link.description.toLowerCase()} ${link.keywords?.toLowerCase() ?? ""}`;
    let total = 0;
    for (const word of q.split(/\s+/).filter(Boolean)) {
        if (title.startsWith(word)) total += 6;
        else if (title.includes(word)) total += 4;
        else if (hay.includes(word)) total += 1;
        else return 0; // every word must match somewhere
    }
    return total;
}

export function SearchButton({ onOpen }: { onOpen: () => void }) {
    return (
        <button type="button" className={s.searchBtn} onClick={onOpen} aria-label="Search the docs">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <span className={s.searchLabel}>Search docs</span>
            <kbd className={s.kbd}>Ctrl K</kbd>
        </button>
    );
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const router = useRouter();
    const input = useRef<HTMLInputElement>(null);
    const [q, setQ] = useState("");
    const [active, setActive] = useState(0);

    const results = useMemo(() => {
        const query = q.trim().toLowerCase();
        if (!query) return ALL_LINKS;
        return ALL_LINKS.map((l) => ({ l, n: score(l, query) }))
            .filter((x) => x.n > 0)
            .sort((a, b) => b.n - a.n)
            .map((x) => x.l);
    }, [q]);

    useEffect(() => {
        if (!open) return;
        const t = setTimeout(() => input.current?.focus(), 10);
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            clearTimeout(t);
            document.body.style.overflow = prev;
        };
    }, [open]);

    if (!open) return null;

    const go = (href: string) => {
        onClose();
        setQ("");
        setActive(0);
        router.push(href);
    };

    const onKey = (e: React.KeyboardEvent) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
        } else if (e.key === "Enter" && results[active]) {
            go(results[active].href);
        }
    };

    return (
        <div className={s.overlay} onMouseDown={onClose}>
            <div
                className={s.dialog}
                role="dialog"
                aria-modal="true"
                aria-label="Search the docs"
                onMouseDown={(e) => e.stopPropagation()}
                onKeyDown={onKey}
            >
                <div className={s.dialogInput}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                    <input
                        ref={input}
                        value={q}
                        onChange={(e) => { setQ(e.target.value); setActive(0); }}
                        placeholder="Search: tokens, requireAuth, webhooks…"
                        aria-label="Search query"
                        aria-controls="search-results"
                        aria-activedescendant={results[active] ? `result-${active}` : undefined}
                    />
                    <kbd className={s.kbd}>Esc</kbd>
                </div>
                <ul id="search-results" className={s.results} role="listbox">
                    {results.length === 0 && <li className={s.empty}>No pages match “{q}”.</li>}
                    {results.map((r, i) => (
                        <li
                            key={r.href}
                            id={`result-${i}`}
                            role="option"
                            aria-selected={i === active}
                            className={`${s.result} ${i === active ? s.resultActive : ""}`}
                            onMouseEnter={() => setActive(i)}
                            onClick={() => go(r.href)}
                        >
                            <span className={s.resultSection}>{sectionOf(r.href)}</span>
                            <span className={s.resultTitle}>{r.title}</span>
                            <span className={s.resultDesc}>{r.description}</span>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}

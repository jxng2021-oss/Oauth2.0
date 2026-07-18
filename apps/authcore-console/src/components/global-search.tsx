"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter, useParams, usePathname } from "next/navigation"
import { Search, ArrowRight } from "lucide-react"
import { SEARCH_INDEX, type SearchItem } from "@/lib/search-index"

interface Match {
    item: SearchItem;
    path: string;
    score: number;
}

// Splits on anything that isn't a letter/number, so "sign-in methods" -> ["sign","in","methods"].
function words(text: string): string[] {
    return text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

// Word-boundary matching only — a query must match the START of some word in the label,
// keyword, or description. Plain "does this string appear anywhere" would match "pa" against
// "workspace" or "appearance" via mid-word substrings like "workspace" and "pages", which reads
// as a false positive since neither is actually about "pa" as a concept.
function scoreMatch(item: SearchItem, q: string): number {
    const label = item.label.toLowerCase();
    const labelWords = words(item.label);

    if (label === q) return 100;
    if (label.startsWith(q)) return 90;
    if (labelWords.some((w) => w.startsWith(q))) return 70;
    if (item.keywords.some((k) => words(k).some((w) => w.startsWith(q)))) return 50;
    if (words(item.description).some((w) => w.startsWith(q))) return 20;
    return 0;
}

const CATEGORY_ORDER: SearchItem["category"][] = ["Navigation", "Application settings", "Application data"];

export function GlobalSearch() {

    const router = useRouter();
    const pathname = usePathname();
    const params = useParams();

    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    // -1 = nothing hovered/selected yet — only set once the mouse actually enters a row or an
    // arrow key is pressed, and cleared again the moment the mouse leaves a row.
    const [highlighted, setHighlighted] = useState(-1);
    const rootRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    // Only real when the current route actually has an application id segment (i.e. we're inside
    // /applications/[id]/...) — application-scoped results are hidden otherwise, since there'd be
    // nowhere valid for them to link to.
    const currentClientId = pathname.startsWith("/applications/") && pathname !== "/applications/new"
        ? (params.id as string | undefined)
        : undefined;

    useEffect(() => {
        const onClickOutside = (e: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", onClickOutside);
        return () => document.removeEventListener("mousedown", onClickOutside);
    }, []);

    const matches = useMemo<Match[]>(() => {

        const q = query.trim().toLowerCase();
        // A 1-character query matches almost anything via word-prefix checks — require at
        // least 2 characters.
        if (q.length < 2) return [];

        return SEARCH_INDEX
            .filter((item) => item.scope === "global" || currentClientId)
            .map((item) => ({
                item,
                path: typeof item.path === "function" ? item.path(currentClientId!) : item.path,
                score: scoreMatch(item, q),
            }))
            .filter((m) => m.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 8);
    }, [query, currentClientId]);

    // Grouped for display (AWS-console-style sectioned results), score order preserved within
    // each group, groups shown in a fixed, predictable order.
    const groups = useMemo(() => {
        return CATEGORY_ORDER
            .map((category) => ({ category, items: matches.filter((m) => m.item.category === category) }))
            .filter((g) => g.items.length > 0);
    }, [matches]);

    useEffect(() => {
        setHighlighted(-1);
    }, [query]);

    const goTo = (path: string) => {
        router.push(path);
        setQuery("");
        setOpen(false);
        inputRef.current?.blur();
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        if (!open || matches.length === 0) return;

        if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlighted((h) => Math.min(h + 1, matches.length - 1));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlighted((h) => Math.max(h - 1, 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (highlighted >= 0) goTo(matches[highlighted].path);
        } else if (e.key === "Escape") {
            setOpen(false);
            inputRef.current?.blur();
        }
    };

    // Flat index of a match within `matches` so keyboard highlighting lines up across group
    // boundaries in the rendered (grouped) list.
    let rowIndex = -1;

    return (
        <div ref={rootRef} className="relative">
            <div className="relative">
                <Search size={13} className="absolute top-1/2 -translate-y-1/2 left-2.5 pointer-events-none" style={{ color: "var(--text-tertiary)" }} />
                <input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={onKeyDown}
                    placeholder="Search pages & features"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    className="text-xs pl-7 pr-3 py-1.5 rounded-lg outline-none transition-colors w-[120px] sm:w-[180px] md:w-[220px]"
                    style={{ background: "var(--color-surface-soft)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
                />
            </div>

            {open && query.trim().length >= 2 && (
                <div
                    className="absolute right-0 top-full mt-1.5 rounded-xl overflow-hidden"
                    style={{
                        width: "min(480px, calc(100vw - 24px))",
                        maxHeight: 420,
                        overflowY: "auto",
                        background: "var(--color-canvas)",
                        border: "1px solid var(--color-hairline)",
                        boxShadow: "var(--shadow-elevated)",
                        zIndex: 100,
                    }}
                >
                    {groups.length === 0 ? (
                        <p className="text-xs px-3 py-3" style={{ color: "var(--text-tertiary)" }}>
                            No pages or features match &quot;{query}&quot;.
                        </p>
                    ) : (
                        <div className="py-1.5">
                            {groups.map((group) => (
                                <div key={group.category}>
                                    <p
                                        className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wide"
                                        style={{ color: "var(--text-tertiary)" }}
                                    >
                                        {group.category}
                                    </p>
                                    {group.items.map((m) => {
                                        rowIndex += 1;
                                        // Keyboard arrow-nav selection — deliberately a separate concept from mouse
                                        // hover below (a left accent bar, not an underline), so the two can never be
                                        // confused with each other or get stuck in the wrong state.
                                        const isKeyboardSelected = highlighted === rowIndex;
                                        return (
                                            <button
                                                key={m.item.label}
                                                type="button"
                                                onClick={() => goTo(m.path)}
                                                className="group w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-[var(--color-surface-soft)]"
                                                style={{
                                                    borderLeft: isKeyboardSelected ? "2px solid var(--accent)" : "2px solid transparent",
                                                }}
                                            >
                                                <div
                                                    className="shrink-0 rounded-md flex items-center justify-center font-semibold"
                                                    style={{ width: 22, height: 22, fontSize: 10, background: "var(--color-surface-card)", color: "var(--accent)" }}
                                                >
                                                    {m.item.label[0]}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-xs font-medium inline group-hover:underline" style={{ color: "var(--text-primary)" }}>
                                                        {m.item.label}
                                                    </p>
                                                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                        {m.item.description}
                                                    </p>
                                                </div>
                                                <ArrowRight
                                                    size={12}
                                                    className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                                                    style={{ color: "var(--text-tertiary)" }}
                                                />
                                            </button>
                                        );
                                    })}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

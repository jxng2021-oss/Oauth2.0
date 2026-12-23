"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import s from "./shell.module.css";

type Item = { id: string; text: string; level: 2 | 3 };

// "On this page": built from the article's h2/h3 headings, highlighting the one being read.
export default function Toc() {
    const path = usePathname();
    const [items, setItems] = useState<Item[]>([]);
    const [active, setActive] = useState<string>("");

    useEffect(() => {
        const article = document.querySelector("[data-article]");
        if (!article) return;
        const heads = Array.from(article.querySelectorAll<HTMLHeadingElement>("h2[id], h3[id]"));
        const found = heads.map((h) => ({
            id: h.id,
            text: (h.textContent ?? "").replace(/^#/, "").trim(),
            level: (h.tagName === "H2" ? 2 : 3) as 2 | 3,
        }));

        const io = new IntersectionObserver(
            (entries) => {
                const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                if (visible[0]) setActive(visible[0].target.id);
            },
            { rootMargin: "-80px 0px -70% 0px" }
        );
        heads.forEach((h) => io.observe(h));

        // Headings are only known once the page is in the DOM, so sync them from here.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setItems(found);
        setActive(found[0]?.id ?? "");
        return () => io.disconnect();
    }, [path]);

    if (items.length < 2) return null;

    return (
        <nav className={s.toc} aria-label="On this page">
            <div className={s.tocTitle}>On this page</div>
            <ul>
                {items.map((it) => (
                    <li key={it.id} className={it.level === 3 ? s.tocSub : undefined}>
                        <a href={`#${it.id}`} className={`${s.tocLink} ${active === it.id ? s.tocActive : ""}`}>{it.text}</a>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { neighbours, sectionOf } from "@/lib/nav";
import s from "./shell.module.css";

// Frame for every docs page: section eyebrow, title, lead, the article, then previous/next.
export default function DocPage({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
    const path = usePathname();
    const { prev, next } = neighbours(path);
    const section = sectionOf(path);

    return (
        <article data-article className={s.article}>
            {section && <div className={s.eyebrow}>{section}</div>}
            <h1 className={s.title}>{title}</h1>
            {lead && <p className={s.lead}>{lead}</p>}
            <div className="prose">{children}</div>

            <nav className={s.pager} aria-label="Previous and next pages">
                {prev ? (
                    <Link href={prev.href} className={s.pagerLink}>
                        <span className={s.pagerLabel}>← Previous</span>
                        <span className={s.pagerTitle}>{prev.title}</span>
                    </Link>
                ) : <span />}
                {next ? (
                    <Link href={next.href} className={`${s.pagerLink} ${s.pagerNext}`}>
                        <span className={s.pagerLabel}>Next →</span>
                        <span className={s.pagerTitle}>{next.title}</span>
                    </Link>
                ) : <span />}
            </nav>
        </article>
    );
}

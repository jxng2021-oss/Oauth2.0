"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CONSOLE_URL } from "@/lib/nav";
import { SearchButton, SearchDialog } from "./search";
import s from "./shell.module.css";

type Props = {
    // On the docs home the header floats over the 3D scene; elsewhere it's a solid bar.
    transparent?: boolean;
    onMenu?: () => void;
};

export default function SiteHeader({ transparent = false, onMenu }: Props) {
    const [open, setOpen] = useState(false);
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setOpen((o) => !o);
            } else if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
                e.preventDefault();
                setOpen(true);
            }
        };
        const onScroll = () => setScrolled(window.scrollY > 12);
        onScroll();
        window.addEventListener("keydown", onKey);
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("scroll", onScroll);
        };
    }, []);

    return (
        <>
            <header className={`${s.header} ${transparent && !scrolled ? s.headerClear : ""}`}>
                <div className={s.headerLeft}>
                    {onMenu && (
                        <button type="button" className={s.menuBtn} onClick={onMenu} aria-label="Open navigation">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg>
                        </button>
                    )}
                    <Link href="/" className={s.brand} aria-label="AuthCore docs home">
                        <span className={s.mark} aria-hidden />
                        authcore
                        <span className={s.brandTag}>docs</span>
                    </Link>
                </div>
                <div className={s.headerCenter}>
                    <SearchButton onOpen={() => setOpen(true)} />
                </div>
                <nav className={s.headerRight} aria-label="Site">
                    <Link href="/quickstart" className={`${s.headerLink} ${s.hideSm}`}>Quickstart</Link>
                    <Link href="/reference/endpoints" className={`${s.headerLink} ${s.hideSm}`}>API</Link>
                    <a href={CONSOLE_URL} className={s.headerCta}>Console</a>
                </nav>
            </header>
            <SearchDialog open={open} onClose={() => setOpen(false)} />
        </>
    );
}

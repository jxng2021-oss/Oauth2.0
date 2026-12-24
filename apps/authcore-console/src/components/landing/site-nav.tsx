"use client";

// Sticky header (white, or near-black in the dark theme): wordmark far left, every link far right. Visible immediately (no entrance).
// Under 760px the secondary links collapse into an accessible menu; the primary CTA stays visible.

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PrimaryCta, SignInLink } from "./auth-cta";
import { Mark } from "./primitives";
import ThemeToggle from "./theme-toggle";
import s from "./landing.module.css";

export default function SiteNav() {
    const [scrolled, setScrolled] = useState(false);
    const [open, setOpen] = useState(false);
    const btnRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 8);
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    useEffect(() => {
        if (!open) return;
        menuRef.current?.querySelector<HTMLElement>("a")?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setOpen(false);
                btnRef.current?.focus();
            }
        };
        const onResize = () => {
            if (window.innerWidth > 760) setOpen(false);
        };
        window.addEventListener("keydown", onKey);
        window.addEventListener("resize", onResize);
        return () => {
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("resize", onResize);
        };
    }, [open]);

    const close = () => setOpen(false);

    return (
        <header className={`${s.nav} ${scrolled ? s.navScrolled : ""}`}>
            <div className={s.navInner}>
                <Link href="/" className={s.wordmark} aria-label="AuthCore home">
                    <Mark />
                    authcore
                </Link>

                <nav className={s.navLinks} aria-label="Primary">
                    <a href="#how" className={`${s.navLink} ${s.navCollapse}`}>
                        How it works
                    </a>
                    <a href="#features" className={`${s.navLink} ${s.navCollapse}`}>
                        Features
                    </a>
                    <Link href="/docs" className={`${s.navLink} ${s.navCollapse}`}>
                        Docs
                    </Link>
                    <SignInLink className={`${s.navLink} ${s.navCollapse}`} />
                    <ThemeToggle />
                    <PrimaryCta short className={s.navCta} />
                    <button
                        ref={btnRef}
                        type="button"
                        className={s.menuBtn}
                        aria-expanded={open}
                        aria-controls="lp-menu"
                        aria-label={open ? "Close menu" : "Open menu"}
                        onClick={() => setOpen((v) => !v)}
                    >
                        <span className={s.menuIcon} data-open={open || undefined} aria-hidden>
                            <i />
                            <i />
                        </span>
                    </button>
                </nav>
            </div>

            <div id="lp-menu" ref={menuRef} className={s.menu} data-open={open || undefined} hidden={!open}>
                <a href="#how" className={s.menuLink} onClick={close}>
                    How it works
                </a>
                <a href="#features" className={s.menuLink} onClick={close}>
                    Features
                </a>
                <Link href="/docs" className={s.menuLink} onClick={close}>
                    Docs
                </Link>
                <SignInLink className={s.menuLink} />
            </div>
        </header>
    );
}

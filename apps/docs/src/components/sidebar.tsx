"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV } from "@/lib/nav";
import s from "./shell.module.css";

export default function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
    const path = usePathname();
    return (
        <nav className={s.sideNav} aria-label="Documentation">
            {NAV.map((section) => (
                <div key={section.title} className={s.sideSection}>
                    <div className={s.sideTitle}>{section.title}</div>
                    <ul>
                        {section.links.map((l) => {
                            const active = path === l.href;
                            return (
                                <li key={l.href}>
                                    <Link
                                        href={l.href}
                                        onClick={onNavigate}
                                        className={`${s.sideLink} ${active ? s.sideActive : ""}`}
                                        aria-current={active ? "page" : undefined}
                                    >
                                        {l.title}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </nav>
    );
}

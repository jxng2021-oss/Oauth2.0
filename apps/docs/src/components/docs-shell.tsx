"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import SiteHeader from "./site-header";
import Sidebar from "./sidebar";
import Toc from "./toc";
import s from "./shell.module.css";

export default function DocsShell({ children }: { children: ReactNode }) {
    const [menu, setMenu] = useState(false);
    const path = usePathname();

    // Close the mobile drawer whenever the page changes (back/forward included).
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMenu(false);
    }, [path]);

    return (
        <div className={s.shell}>
            <SiteHeader onMenu={() => setMenu(true)} />
            <div className={s.body}>
                <aside className={`${s.sidebar} ${menu ? s.sidebarOpen : ""}`}>
                    <Sidebar onNavigate={() => setMenu(false)} />
                </aside>
                {menu && <div className={s.scrim} onClick={() => setMenu(false)} aria-hidden />}
                <main className={s.main}>{children}</main>
                <aside className={s.tocCol}>
                    <Toc />
                </aside>
            </div>
            <footer className={s.footer}>
                <span>© {new Date().getFullYear()} AuthCore</span>
                <span className={s.footerNote}>Docs reflect the current source of <code>@authcore/sdk</code> and the AuthCore server.</span>
            </footer>
        </div>
    );
}

"use client";

// Split layout for the console's sign-in and sign-up pages, in the landing page's language:
// left, the hero's kinetic tile relief behind an editorial serif headline; right, the form on a
// plain page with the wordmark, a way back home and the theme toggle.
// The pages themselves (app/auth/*) keep all of their logic; this only frames them, and
// auth-shell.module.css maps the console's form classes and colour tokens onto the landing palette.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Mark } from "./primitives";
import ThemeToggle from "./theme-toggle";
import SceneHost from "./three/scene-host";
import s from "./landing.module.css";
import a from "./auth-shell.module.css";

const COPY = {
    login: {
        eyebrow: "AuthCore console",
        lead: "Welcome",
        accent: "back.",
        body: "Sign in to manage your applications, users, sessions and signing keys.",
    },
    signup: {
        eyebrow: "AuthCore console",
        lead: "Start",
        accent: "building.",
        body: "Create an account, register your first application, and let AuthCore handle sign-in on its hosted pages.",
    },
} as const;

export default function AuthShell({ children }: { children: ReactNode }) {
    const pathname = usePathname() ?? "";
    const copy = pathname.includes("signup") ? COPY.signup : COPY.login;

    return (
        <div className={`${s.page} ${a.shell}`}>
            <aside className={a.art}>
                <SceneHost scene="relief" priority className={a.relief} />
                <div className={a.artShade} aria-hidden />
                <div className={a.artText}>
                    <p className={a.eyebrow}>{copy.eyebrow}</p>
                    <h2 className={a.artTitle}>
                        <span>{copy.lead}</span>
                        <em>{copy.accent}</em>
                    </h2>
                    <p className={a.artBody}>{copy.body}</p>
                </div>
                <p className={a.artFoot}>OAuth 2.0 · OpenID Connect · Self-hosted</p>
            </aside>

            <main className={a.panel}>
                <header className={a.top}>
                    <Link href="/" className={s.wordmark} aria-label="AuthCore home">
                        <Mark />
                        authcore
                    </Link>
                    <div className={a.topRight}>
                        <Link href="/" className={a.back}>
                            <span aria-hidden>←</span> Back to home
                        </Link>
                        <ThemeToggle />
                    </div>
                </header>

                <div className={a.formWrap}>
                    <div className={a.form}>{children}</div>
                </div>

                <footer className={a.foot}>© {new Date().getFullYear()} AuthCore</footer>
            </main>
        </div>
    );
}

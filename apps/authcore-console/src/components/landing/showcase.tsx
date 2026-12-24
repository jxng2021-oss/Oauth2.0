// Developers, console, self-hosted, closing CTA and footer. Server-rendered; the interactive
// pieces (code tabs, terminal replay, auth-aware CTAs) are small client islands.

import Link from "next/link";
import { API_BASE_URL, stripTrailingSlash } from "@/lib/api-url";
import { PrimaryCta, SignInLink } from "./auth-cta";
import CodeTabs from "./code-tabs";
import { Reveal } from "./motion";
import { Eyebrow, Lines, Mark, d } from "./primitives";
import TerminalDemo from "./terminal-demo";
import LaptopStage from "./three/laptop-stage";
import SceneHost from "./three/scene-host";
import s from "./landing.module.css";

/* ---------- 06 For developers ---------- */

export function DevelopersSection() {
    return (
        <section className={s.devBand} aria-labelledby="dev-title">
            <div className={`${s.section} ${s.split}`}>
                <Reveal className={s.splitText}>
                    <Eyebrow className={s.rvFade}>For developers</Eyebrow>
                    <h2 id="dev-title" className={s.title}>
                        <Lines
                            lines={[
                                "Four steps",
                                <em key="e" className={s.dimEm}>
                                    into Express.
                                </em>,
                            ]}
                        />
                    </h2>
                    <p className={`${s.body} ${s.rv}`} style={d(0.2, 0.5)}>
                        <code className={s.inline}>@authcore/sdk</code> finds every endpoint through OpenID discovery,
                        caches your public keys, and stores tokens in an encrypted, httpOnly session cookie. You give it
                        an issuer, a client ID and a secret.
                    </p>
                    <ul className={`${s.ticks} ${s.rv}`} style={d(0.3, 0.5)}>
                        <li>PKCE, state and nonce handled for you</li>
                        <li>One middleware for cookies and bearer tokens</li>
                        <li>Expired sessions refresh themselves</li>
                    </ul>
                    <div className={s.rv} style={d(0.4, 0.5)}>
                        <Link href="/docs/express" className={s.textLink}>
                            Express quickstart{" "}
                            <span className={s.arrow} aria-hidden>
                                →
                            </span>
                        </Link>
                    </div>
                </Reveal>
                <Reveal className={s.devStage} margin="0px 0px -10% 0px">
                    <div className={s.devEditor}>
                        <CodeTabs />
                    </div>
                </Reveal>
            </div>
        </section>
    );
}

/* ---------- 07 The console ---------- */

export function ConsoleSection() {
    return (
        <section className={s.consoleSection} aria-labelledby="console-title">
            <div className={`${s.section} ${s.consoleHeadWrap}`}>
                <Reveal className={s.sectionHead}>
                    <Eyebrow className={s.rvFade}>The console</Eyebrow>
                    <h2 id="console-title" className={s.title}>
                        <Lines lines={["Every app, one place."]} />
                    </h2>
                    <p className={`${s.body} ${s.rv}`} style={d(0.15, 0.55)}>
                        Register an application, paste its redirect URIs, choose how people sign in, and copy your
                        client ID. Rotate secrets and keys, manage webhooks and API keys, and review consents without
                        touching code.
                    </p>
                </Reveal>
            </div>
            <Reveal className={s.consoleStudio}>
                <div className={s.consoleStage}>
                    <LaptopStage />
                    <p className={s.illustrative}>Illustrative preview with sample data</p>
                </div>
            </Reveal>
        </section>
    );
}

/* ---------- 09 Self-hosted ---------- */

export function SelfHostedSection() {
    return (
        <Reveal as="section" className={s.selfHosted} aria-labelledby="self-title" margin="0px 0px -20% 0px">
            <div className={s.selfBg} aria-hidden>
                <SceneHost scene="facade" />
            </div>
            <div className={s.selfShade} aria-hidden />
            <div className={s.selfText}>
                <Eyebrow className={s.selfEyebrow}>Self-hosted</Eyebrow>
                <h2 id="self-title" className={s.selfTitle}>
                    <Lines lines={["Your users stay", <em key="e">in your database.</em>]} step={0.12} />
                </h2>
                <p className={s.selfBody}>
                    AuthCore runs on Postgres and Redis on infrastructure you control. No third party holds your
                    customer list.
                </p>
            </div>
            <div className={s.selfTerm}>
                <TerminalDemo />
            </div>
        </Reveal>
    );
}

/* ---------- 10 Closing CTA + footer ---------- */

export function FinalCta() {
    return (
        <section className={s.final} aria-labelledby="final-title">
            <Reveal className={s.finalInner}>
                <div className={s.finalText}>
                    <h2 id="final-title" className={s.finalTitle}>
                        <Lines
                            lines={[
                                "One gate for",
                                "every app",
                                <em key="e" className={s.dimEmDark}>
                                    you ship.
                                </em>,
                            ]}
                        />
                    </h2>
                    <p className={`${s.lead} ${s.rv}`} style={d(0.4, 0.55)}>
                        Workspaces, applications, sessions and an audit trail of every sign-in, managed from one
                        console.
                    </p>
                    <div className={`${s.actions} ${s.rv}`} style={d(0.5, 0.55)}>
                        <PrimaryCta className={s.btnInverse}>
                            <span className={s.arrow} aria-hidden>
                                →
                            </span>
                        </PrimaryCta>
                        <Link href="/docs" className={s.btnGhostDark}>
                            Read the docs
                        </Link>
                    </div>
                </div>
                <div className={s.finalArt} aria-hidden>
                    <SceneHost scene="ring" />
                </div>
            </Reveal>
        </section>
    );
}

export function SiteFooter() {
    const accountsUrl = stripTrailingSlash(process.env.NEXT_PUBLIC_ACCOUNTS_URL ?? "http://localhost:3000");
    return (
        <footer className={s.footer}>
            <div className={s.footerInner}>
                <div className={s.footerBrand}>
                    <Link href="/" className={s.wordmarkDark} aria-label="AuthCore home">
                        <Mark />
                        authcore
                    </Link>
                    <span>© {new Date().getFullYear()} AuthCore</span>
                </div>
                <nav className={s.footerLinks} aria-label="Footer">
                    <Link href="/docs">Docs</Link>
                    <Link href="/upgrade">Pricing</Link>
                    <a href={`${API_BASE_URL}/health`}>API status</a>
                    <a href={accountsUrl}>Accounts</a>
                    <SignInLink />
                </nav>
            </div>
        </footer>
    );
}

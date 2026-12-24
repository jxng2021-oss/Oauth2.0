// Static replicas of the pages a user sees during an AuthCore sign-in, for the "How it works"
// walkthrough. Not interactive (no inputs, no buttons: nothing focusable).
//
// Sources of truth:
// - Northwind's own pages (app sign-in, signed-in dashboard): the pre-overhaul walkthrough
//   (components/landing/handoff-story.tsx before the redesign). Northwind is the fictional app.
// - AuthCore's hosted pages: apps/oauth/src/app/login/page.tsx, security/verify/page.tsx and
//   consent/page.tsx. Copy, field order, buttons, scope labels and footers match those files,
//   for an app named "Northwind" requesting "openid profile email" with Google enabled.
// Each page has a short scripted "user action" (typing, a code being entered, a button press)
// that plays when it appears; under reduced motion the finished state is shown immediately.

import { Check, Eye, ShieldAlert, ShieldCheck } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import a from "./auth-pages.module.css";

const at = (seconds: number) => ({ "--at": `${seconds}s` }) as CSSProperties;

function Secured({ text = "Secured by AuthCore" }: { text?: string }) {
    return (
        <p className={a.secured}>
            <span className={a.acMark} />
            {text}
        </p>
    );
}

/** Typed text: the full value is in the DOM; a mask reveals it like typing. */
function Typed({ children, start, chars }: { children: ReactNode; start: number; chars: number }) {
    return (
        <span className={a.typed} style={{ ...at(start), "--chars": chars } as CSSProperties}>
            {children}
        </span>
    );
}

/** A button whose label switches to its real loading text after the press. */
function Pressed({
    idle,
    busy,
    start,
    className = a.btnPrimary,
}: {
    idle: string;
    busy: string;
    start: number;
    className?: string;
}) {
    return (
        <div className={`${className} ${a.press}`} style={at(start)}>
            <span className={a.idle}>{idle}</span>
            <span className={a.busy}>
                <span className={a.spin} />
                {busy}
            </span>
        </div>
    );
}

function GoogleMark() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
            <path
                fill="currentColor"
                d="M21.35 11.1h-9.17v2.98h5.3c-.23 1.4-1.66 4.1-5.3 4.1-3.19 0-5.8-2.64-5.8-5.9s2.61-5.9 5.8-5.9c1.82 0 3.04.78 3.73 1.44l2.54-2.45C16.86 3.9 14.73 3 12.18 3 7.1 3 3 7.03 3 12.28S7.1 21.56 12.18 21.56c5.3 0 8.8-3.72 8.8-8.96 0-.6-.07-1.06-.15-1.5z"
            />
        </svg>
    );
}

function GitHubMark() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
            <path
                fill="currentColor"
                d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z"
            />
        </svg>
    );
}

/* ---------- Northwind: its own sign-in page ---------- */

export function AppSignInPage() {
    return (
        <div className={`${a.page} ${a.appPage}`}>
            <div className={a.appTop}>
                <div className={a.appBrand}>
                    <span className={a.brandSquare} />
                    Northwind
                </div>
                <span className={a.appNav}>Product · Pricing · Sign in</span>
            </div>
            <div className={a.appCenter}>
                <p className={a.appTitle}>Welcome back</p>
                <p className={a.appSub}>Sign in to pick up where you left off.</p>
                <Pressed idle="Continue with AuthCore" busy="Redirecting…" start={0.9} className={a.btnAppDark} />
                <p className={a.small}>You&apos;ll sign in on AuthCore&apos;s secure page.</p>
            </div>
        </div>
    );
}

/* ---------- AuthCore: hosted sign-in (apps/oauth/src/app/login/page.tsx) ---------- */

export function HostedLoginPage() {
    return (
        <div className={`${a.page} ${a.hosted}`}>
            <div className={a.col}>
                <div className={a.card}>
                    <div className={a.cardBody}>
                        <div className={a.head}>
                            <p className={a.h1}>Sign in to Northwind</p>
                            <p className={a.sub}>Welcome back! Please sign in to continue.</p>
                        </div>
                        <div className={a.scopes}>
                            {[
                                "Verify your identity",
                                "Access your name and profile picture",
                                "Access your email address",
                            ].map((x) => (
                                <p key={x}>
                                    <i />
                                    {x}
                                </p>
                            ))}
                        </div>
                        <div className={a.btnGhost}>
                            <GoogleMark /> Continue with Google
                        </div>
                        <div className={a.btnGhost}>
                            <GitHubMark /> Continue with GitHub
                        </div>
                        <p className={a.divider}>or</p>
                        <div className={a.field}>
                            <span className={a.label}>Email</span>
                            <div className={a.input}>
                                <Typed start={0.35} chars={18}>
                                    alex@northwind.app
                                </Typed>
                            </div>
                        </div>
                        <div className={a.field}>
                            <span className={a.labelRow}>
                                <span className={a.label}>Password</span>
                                <span className={a.link}>Forgot password?</span>
                            </span>
                            <div className={a.input}>
                                <Typed start={1.05} chars={12}>
                                    ••••••••••••
                                </Typed>
                                <Eye size={13} className={a.eye} />
                            </div>
                        </div>
                        <Pressed idle="Continue" busy="Signing in..." start={1.75} />
                    </div>
                    <p className={a.cardFoot}>
                        Don&apos;t have an account? <b>Sign up</b>
                    </p>
                </div>
                <Secured text="Secured by AuthCore · Your credentials are never shared" />
            </div>
        </div>
    );
}

/* ---------- AuthCore: two-factor (apps/oauth/src/app/security/verify/page.tsx, TOTP mode) ---------- */

export function HostedVerifyPage() {
    const code = ["4", "8", "2", "9", "1", "3"];
    return (
        <div className={`${a.page} ${a.hosted}`}>
            <div className={a.col}>
                <div className={a.card}>
                    <div className={a.cardBody}>
                        <div className={a.iconBox}>
                            <ShieldCheck size={20} />
                        </div>
                        <div className={a.head}>
                            <p className={a.h1}>Two-factor authentication</p>
                            <p className={a.sub}>
                                Enter the 6-digit code from your authenticator app to continue to <b>Northwind</b>
                            </p>
                        </div>
                        <div className={a.digits}>
                            {code.map((n, i) => (
                                <span key={i} className={a.digit} style={at(0.35 + i * 0.17)}>
                                    <b>{n}</b>
                                </span>
                            ))}
                        </div>
                        <Pressed idle="Verify" busy="Verifying..." start={1.6} />
                        <p className={a.altLinks}>
                            <span>Use passkey instead</span>
                            <span>Use a backup code</span>
                        </p>
                    </div>
                </div>
                <Secured />
            </div>
        </div>
    );
}

/* ---------- AuthCore: consent (apps/oauth/src/app/consent/page.tsx) ---------- */

export function HostedConsentPage() {
    const scopes = [
        { label: "Identity verification", desc: "Confirm who you are", required: true },
        { label: "Profile information", desc: "Your name and profile picture" },
        { label: "Email address", desc: "Your verified email address" },
    ];
    return (
        <div className={`${a.page} ${a.hosted}`}>
            <div className={a.col}>
                <div className={a.card}>
                    <div className={a.cardBody}>
                        <div className={a.head}>
                            <span className={a.permPill}>
                                <ShieldAlert size={11} />
                                Permission request
                            </span>
                            <p className={a.h1}>Northwind wants access</p>
                            <p className={a.sub}>Review and approve the permissions below</p>
                        </div>
                        <div className={a.scopeList}>
                            {scopes.map((s) => (
                                <div key={s.label} className={a.scopeRow}>
                                    <span className={a.box}>
                                        <Check size={10} strokeWidth={3} />
                                    </span>
                                    <span className={a.scopeText}>
                                        <b>
                                            {s.label}
                                            {s.required && <em> required</em>}
                                        </b>
                                        <span>{s.desc}</span>
                                    </span>
                                </div>
                            ))}
                        </div>
                        <Pressed idle="Allow Northwind" busy="Authorizing..." start={1.3} />
                        <div className={a.btnGhost}>Deny access</div>
                    </div>
                </div>
                <p className={a.revoke}>You can revoke access at any time from your AuthCore account</p>
                <Secured />
            </div>
        </div>
    );
}

/* ---------- Northwind: signed in ---------- */

export function AppDashboardPage() {
    return (
        <div className={`${a.page} ${a.appPage}`}>
            <div className={a.appTop}>
                <div className={a.appBrand}>
                    <span className={a.brandSquare} />
                    Northwind
                </div>
                <span className={a.avatar}>AC</span>
            </div>
            <div className={a.dash}>
                <p className={a.appTitle}>Welcome back, Alex</p>
                <span className={a.pill}>
                    <Check size={11} strokeWidth={3} />
                    Signed in with AuthCore
                </span>
                <div className={a.cards}>
                    <div className={a.cardSm} style={at(0.25)}>
                        Your notes<b>24</b>
                    </div>
                    <div className={a.cardSm} style={at(0.35)}>
                        Shared with you<b>7</b>
                    </div>
                </div>
            </div>
        </div>
    );
}

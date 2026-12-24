"use client";

// Illustrative light-UI preview of the AuthCore console with sample data. The sidebar is live:
// each item switches the main panel (and the URL in the window bar). Rendered on the 3D laptop
// screen in the console section and as the flat fallback where 3D is unavailable.

import { useState, type ReactNode } from "react";
import { APPS } from "./content";
import { Mark, d } from "./primitives";
import s from "./landing.module.css";

const VIEWS = ["Overview", "Applications", "Users", "Webhooks", "Audit log", "Settings"] as const;
type View = (typeof VIEWS)[number];

const SLUG: Record<View, string> = {
    Overview: "overview",
    Applications: "applications",
    Users: "users",
    Webhooks: "webhooks",
    "Audit log": "audit-logs",
    Settings: "settings",
};

function Head({ title, sub, action }: { title: string; sub: string; action?: string }) {
    return (
        <div className={s.consoleHead}>
            <div>
                <div className={s.consoleTitle}>{title}</div>
                <div className={s.consoleSub}>{sub}</div>
            </div>
            {action && <div className={s.fakeBtnSm}>{action}</div>}
        </div>
    );
}

function Table({ cols, head, rows }: { cols: string; head: string[]; rows: ReactNode[][] }) {
    return (
        <div className={s.table}>
            <div className={`${s.tr} ${s.th}`} style={{ gridTemplateColumns: cols }}>
                {head.map((h) => (
                    <span key={h}>{h}</span>
                ))}
            </div>
            {rows.map((r, i) => (
                <div
                    key={i}
                    className={`${s.tr} ${s.trRow}`}
                    style={{ gridTemplateColumns: cols, ...d(0.45 + i * 0.07, 0.45) }}
                >
                    {r.map((c, j) => (
                        <span key={j}>{c}</span>
                    ))}
                </div>
            ))}
        </div>
    );
}

const Spark = () => (
    <svg viewBox="0 0 120 30" preserveAspectRatio="none">
        <path
            className={s.spark}
            pathLength={1}
            d="M0 24 L15 20 L30 22 L45 14 L60 16 L75 9 L90 11 L105 5 L120 7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
        />
    </svg>
);

function Applications() {
    return (
        <>
            <Head title="Applications" sub="3 applications in Acme workspace" action="+ Create application" />
            <Table
                cols="minmax(0,1.3fr) minmax(0,1fr) minmax(0,1.8fr) minmax(0,0.7fr)"
                head={["Name", "Type", "Sign-in methods", "Users"]}
                rows={APPS.map((a) => [
                    <span key="n" className={s.appName}>
                        <i style={{ background: a.shade }} />
                        {a.name}
                    </span>,
                    <em key="t" className={s.badge}>
                        {a.type}
                    </em>,
                    <span key="m" className={s.dimText}>
                        {a.methods}
                    </span>,
                    <span key="u" className={s.mono}>
                        {a.users}
                    </span>,
                ])}
            />
            <div className={s.consoleCards}>
                <div className={`${s.miniCard} ${s.cardIn}`} style={d(0.7, 0.4)}>
                    <span>Sign-ins · 7 days</span>
                    <b>48,213</b>
                    <Spark />
                </div>
                <div className={`${s.miniCard} ${s.cardIn}`} style={d(0.78, 0.4)}>
                    <span>Signing key</span>
                    <b className={s.mono}>kid 9c1e · active</b>
                    <em className={s.dimText}>rotates in 6 days</em>
                </div>
            </div>
        </>
    );
}

function Overview() {
    return (
        <>
            <Head title="Overview" sub="Acme workspace · last 7 days" />
            <div className={s.consoleCards3}>
                <div className={`${s.miniCard} ${s.cardIn}`}>
                    <span>Applications</span>
                    <b>3</b>
                    <em className={s.dimText}>2 confidential · 1 public</em>
                </div>
                <div className={`${s.miniCard} ${s.cardIn}`}>
                    <span>Users</span>
                    <b>16,481</b>
                    <em className={s.dimText}>across all applications</em>
                </div>
                <div className={`${s.miniCard} ${s.cardIn}`}>
                    <span>Sign-ins · 7 days</span>
                    <b>48,213</b>
                    <Spark />
                </div>
            </div>
            <Table
                cols="minmax(0,1.4fr) minmax(0,1.2fr) minmax(0,0.6fr)"
                head={["Recent activity", "Application", "When"]}
                rows={[
                    ["Signed in with passkey", "Northwind", "2m ago"],
                    ["Rotated client secret", "Acme Billing", "1h ago"],
                    ["Added redirect URI", "Field app", "3h ago"],
                ].map(([a, b, c]) => [
                    a,
                    <span key="b" className={s.dimText}>
                        {b}
                    </span>,
                    <span key="c" className={s.mono}>
                        {c}
                    </span>,
                ])}
            />
        </>
    );
}

function Users() {
    return (
        <>
            <Head title="Users" sub="16,481 users in Acme workspace" action="+ Invite user" />
            <Table
                cols="minmax(0,1fr) minmax(0,1.5fr) minmax(0,1fr) minmax(0,0.8fr)"
                head={["Name", "Email", "Application", "Last sign-in"]}
                rows={[
                    ["Alex Morgan", "alex@northwind.app", "Northwind", "2m ago"],
                    ["Sam Rivera", "sam@northwind.app", "Northwind", "18m ago"],
                    ["Jordan Lee", "jordan@acme.co", "Acme Billing", "1h ago"],
                    ["Priya Shah", "priya@acme.co", "Acme Billing", "4h ago"],
                    ["Chris Park", "chris@field.app", "Field app", "1d ago"],
                ].map(([n, e, a, t]) => [
                    <b key="n" className={s.cellStrong}>
                        {n}
                    </b>,
                    <span key="e" className={s.dimText}>
                        {e}
                    </span>,
                    a,
                    <span key="t" className={s.mono}>
                        {t}
                    </span>,
                ])}
            />
        </>
    );
}

function Webhooks() {
    return (
        <>
            <Head title="Webhooks" sub="Signed event deliveries to your endpoints" action="+ Add endpoint" />
            <Table
                cols="minmax(0,1.7fr) minmax(0,1.5fr) minmax(0,0.6fr)"
                head={["Endpoint", "Events", "Status"]}
                rows={[
                    ["https://northwind.app/hooks/auth", "user.created · session.revoked", "Active"],
                    ["https://billing.acme.co/webhooks", "user.updated", "Active"],
                    ["https://field.app/api/events", "user.deleted", "Paused"],
                ].map(([u, e, st]) => [
                    <span key="u" className={s.mono}>
                        {u}
                    </span>,
                    <span key="e" className={s.dimText}>
                        {e}
                    </span>,
                    <em key="s" className={s.badge}>
                        {st}
                    </em>,
                ])}
            />
        </>
    );
}

function AuditLog() {
    return (
        <>
            <Head title="Audit log" sub="Every sign-in and change, in order" />
            <Table
                cols="minmax(0,1.4fr) minmax(0,1.3fr) minmax(0,1fr) minmax(0,0.6fr)"
                head={["Event", "Actor", "Application", "When"]}
                rows={[
                    ["sign_in.success", "alex@northwind.app", "Northwind", "2m ago"],
                    ["client_secret.rotated", "jordan@acme.co", "Acme Billing", "1h ago"],
                    ["consent.granted", "sam@northwind.app", "Northwind", "2h ago"],
                    ["redirect_uri.added", "chris@field.app", "Field app", "3h ago"],
                    ["sign_in.failed", "unknown", "Northwind", "5h ago"],
                ].map(([e, a, app, t]) => [
                    <span key="e" className={s.mono}>
                        {e}
                    </span>,
                    <span key="a" className={s.dimText}>
                        {a}
                    </span>,
                    app,
                    <span key="t" className={s.mono}>
                        {t}
                    </span>,
                ])}
            />
        </>
    );
}

function Settings() {
    return (
        <>
            <Head title="Settings" sub="Acme workspace" />
            <Table
                cols="minmax(0,1fr) minmax(0,2fr)"
                head={["Setting", "Value"]}
                rows={[
                    ["Workspace name", "Acme"],
                    ["Signing key", "kid 9c1e · rotates in 6 days"],
                    ["API keys", "2 active"],
                    ["Members", "4"],
                ].map(([k, v]) => [
                    <b key="k" className={s.cellStrong}>
                        {k}
                    </b>,
                    <span key="v" className={s.dimText}>
                        {v}
                    </span>,
                ])}
            />
        </>
    );
}

const PANELS: Record<View, () => ReactNode> = {
    Overview,
    Applications,
    Users,
    Webhooks,
    "Audit log": AuditLog,
    Settings,
};

export default function ConsolePreview() {
    const [view, setView] = useState<View>("Applications");
    const Panel = PANELS[view];
    return (
        <div className={s.console} role="group" aria-label="Console preview with sample data">
            <div className={s.winBar} aria-hidden>
                <span className={s.lights}>
                    <i />
                    <i />
                    <i />
                </span>
                <span className={s.winUrl}>console.authcore.dev/{SLUG[view]}</span>
            </div>
            <div className={s.consoleBody}>
                <nav className={s.consoleSide} aria-label="Console sections (preview)">
                    <div className={s.wordmarkSm}>
                        <Mark />
                        authcore
                    </div>
                    {VIEWS.map((x) => (
                        <button
                            key={x}
                            type="button"
                            className={`${s.sideItem} ${x === view ? s.sideActive : ""}`}
                            aria-current={x === view ? "page" : undefined}
                            onClick={() => setView(x)}
                        >
                            {x}
                        </button>
                    ))}
                </nav>
                <div key={view} className={`${s.consoleMain} ${s.consoleSwap}`}>
                    <Panel />
                </div>
            </div>
        </div>
    );
}

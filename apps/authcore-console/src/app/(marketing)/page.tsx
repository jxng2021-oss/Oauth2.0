"use client"

import { useState } from "react";
import Link from "next/link";
import { useAuth } from "@/hooks/use-auth";
import { AppWindow, Key, ScrollText, ShieldCheck, RefreshCcw, Radar, Copy, ChevronDown, ChevronRight, ArrowRight, Webhook, User, Handshake, Newspaper, Briefcase, MessageCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const PRODUCT_MENU = [
  { icon: AppWindow, title: "OAuth Clients", desc: "Register and manage public and confidential apps", href: "#clients" },
  { icon: Key, title: "Signing Keys", desc: "RS256 keys, rotated on a schedule and published via JWKS", href: "#keys" },
  { icon: ScrollText, title: "Audit Logs", desc: "Every client change and token event, searchable", href: "#audit" },
];

const PLATFORM_MENU_ITEM = {
  icon: Webhook, title: "API Keys & Webhooks", desc: "For server-to-server integrations and event delivery", href: "/docs",
};

const DOCS_FRAMEWORKS = [
  { icon: "▲", name: "Next.js" },
  { icon: "⚛️", name: "React" },
  { icon: "🚂", name: "Express" },
  { icon: "🐍", name: "FastAPI" },
  { icon: "💚", name: "Nuxt" },
  { icon: "🎯", name: "SvelteKit" },
];

const DOCS_FEATURED = [
  "Quickstarts & Tutorials",
  "Authentication flows",
  "OAuth Clients",
  "Webhooks & API Keys",
  "Customizing AuthCore",
];

const COMPANY_MENU = [
  { icon: User, label: "About", href: "/docs" },
  { icon: Handshake, label: "Partnership Program", href: "/docs" },
  { icon: Newspaper, label: "Blog", href: "/docs" },
  { icon: Briefcase, label: "Careers", href: "/docs" },
  { icon: MessageCircle, label: "Contact", href: "/docs" },
];

const FEATURE_STRIP = [
  { icon: ShieldCheck, label: "RS256 + JWKS", desc: "Asymmetric signing, keys distributed via a public JWKS endpoint." },
  { icon: RefreshCcw, label: "Secret rotation", desc: "Rotate a client secret in one click — old secret invalidated immediately." },
  { icon: Radar, label: "PKCE enforced", desc: "S256 code challenge required for every public client." },
  { icon: ScrollText, label: "Full audit trail", desc: "Every client change and token issuance is logged and searchable." },
];

const OVERVIEW_STATS = [
  { label: "OAuth clients", value: "12", sub: "9 active" },
  { label: "Client type", value: "7/12", sub: "confidential/total" },
  { label: "Recent events", value: "50", sub: "last 50 entries" },
];

const CONSOLE_FEATURES = [
  { icon: AppWindow, title: "Register clients in seconds", desc: "Public or confidential — set redirect URIs, allowed scopes, and grant types from a single form." },
  { icon: Key, title: "Manage credentials safely", desc: "client_secret is shown once at creation. Rotate it any time without touching your client_id." },
  { icon: ScrollText, title: "Search every audit event", desc: "Filter by action, status, or client to trace exactly what happened and when." },
];

export default function ConsoleLandingPage() {

  const { user, loading } = useAuth();
  const accountsUrl = "http://localhost:3000";
  const [productsOpen, setProductsOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [companyOpen, setCompanyOpen] = useState(false);

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: "var(--color-canvas)" }}>
        <div style={{ borderBottom: "1px solid var(--color-hairline)" }}>
          <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px", height: 64, display: "flex", alignItems: "center" }}>
            <Skeleton className="h-6 w-40" />
          </div>
        </div>
        <div style={{ maxWidth: 780, margin: "96px auto 0", padding: "0 24px", textAlign: "center" }}>
          <Skeleton className="h-6 w-56 mx-auto mb-6" />
          <Skeleton className="h-12 w-full mb-3" />
          <Skeleton className="h-10 w-2/3 mx-auto mb-8" />
          <Skeleton className="h-10 w-40 mx-auto" />
        </div>
      </div>
    );
  }

  return (
    <main style={{ minHeight: "100vh", background: "var(--color-canvas)" }}>

      {/* ── top-nav ─────────────────────────────────────────────────── */}
      <nav style={{ position: "sticky", top: 0, zIndex: 50, background: "var(--color-canvas)", borderBottom: "1px solid var(--color-hairline)" }}>
        <div style={{
          maxWidth: 1200, margin: "0 auto", padding: "0 24px", height: 64,
          display: "flex", alignItems: "center", justifyContent: "space-between",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10"
                alt="AuthCore"
                width={28}
                height={28}
                className="rounded-md object-cover"
                style={{ width: 28, height: 28 }}
              />
              <span style={{ fontWeight: 600, fontSize: 16, color: "var(--color-ink)", letterSpacing: "-0.02em" }}>AuthCore</span>
              <span className="badge badge-gray">Console</span>
            </div>

            {/* nav links */}
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <div
                style={{ position: "relative" }}
                onMouseEnter={() => setProductsOpen(true)}
                onMouseLeave={() => setProductsOpen(false)}
              >
                <button
                  className="text-sm"
                  style={{
                    display: "flex", alignItems: "center", gap: 4, padding: "8px 10px",
                    background: "transparent", border: "none", cursor: "pointer",
                    color: "var(--color-ink)", fontWeight: 500,
                  }}
                >
                  Products
                  <ChevronDown size={13} style={{ transform: productsOpen ? "rotate(180deg)" : undefined, transition: "transform 0.15s ease" }} />
                </button>

                {productsOpen && (
                  <div
                    className="card"
                    style={{
                      position: "absolute", top: "calc(100% + 8px)", left: 0, width: 320,
                      padding: 10, boxShadow: "0 12px 32px rgba(0,0,0,0.12)", zIndex: 60,
                    }}
                  >
                    <p style={{
                      fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase",
                      color: "var(--color-muted-soft)", padding: "6px 10px 8px",
                    }}>
                      Products
                    </p>
                    {PRODUCT_MENU.map(({ icon: Icon, title, desc, href }) => (
                      <a
                        key={title}
                        href={href}
                        onClick={() => setProductsOpen(false)}
                        style={{
                          display: "flex", alignItems: "flex-start", gap: 12, padding: "8px 10px",
                          borderRadius: "var(--radius-md)", textDecoration: "none",
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                      >
                        <div style={{
                          width: 32, height: 32, borderRadius: "var(--radius-md)", flexShrink: 0,
                          background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
                          display: "flex", alignItems: "center", justifyContent: "center",
                        }}>
                          <Icon size={15} style={{ color: "var(--color-ink)" }} />
                        </div>
                        <div>
                          <p style={{ fontSize: 13, fontWeight: 600, color: "var(--color-ink)", marginBottom: 2 }}>{title}</p>
                          <p style={{ fontSize: 12, lineHeight: 1.4, color: "var(--color-muted)" }}>{desc}</p>
                        </div>
                      </a>
                    ))}

                    <div style={{ height: 1, background: "var(--color-hairline-soft)", margin: "6px 10px" }} />

                    <a
                      href={PLATFORM_MENU_ITEM.href}
                      onClick={() => setProductsOpen(false)}
                      style={{
                        display: "flex", alignItems: "flex-start", gap: 12, padding: "8px 10px",
                        borderRadius: "var(--radius-md)", textDecoration: "none",
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                    >
                      <div style={{
                        width: 32, height: 32, borderRadius: "var(--radius-md)", flexShrink: 0,
                        background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
                        display: "flex", alignItems: "center", justifyContent: "center",
                      }}>
                        <PLATFORM_MENU_ITEM.icon size={15} style={{ color: "var(--color-ink)" }} />
                      </div>
                      <div>
                        <p style={{ fontSize: 13, fontWeight: 600, color: "var(--color-ink)", marginBottom: 2 }}>{PLATFORM_MENU_ITEM.title}</p>
                        <p style={{ fontSize: 12, lineHeight: 1.4, color: "var(--color-muted)" }}>{PLATFORM_MENU_ITEM.desc}</p>
                      </div>
                    </a>
                  </div>
                )}
              </div>

              <div
                style={{ position: "relative" }}
                onMouseEnter={() => setDocsOpen(true)}
                onMouseLeave={() => setDocsOpen(false)}
              >
                <button
                  className="text-sm"
                  style={{
                    display: "flex", alignItems: "center", gap: 4, padding: "8px 10px",
                    background: "transparent", border: "none", cursor: "pointer",
                    color: "var(--color-ink)", fontWeight: 500,
                  }}
                >
                  Docs
                  <ChevronDown size={13} style={{ transform: docsOpen ? "rotate(180deg)" : undefined, transition: "transform 0.15s ease" }} />
                </button>

                {docsOpen && (
                  <div
                    className="card"
                    style={{
                      position: "absolute", top: "calc(100% + 8px)", left: 0, width: 480,
                      padding: 10, boxShadow: "0 12px 32px rgba(0,0,0,0.12)", zIndex: 60,
                      display: "flex", gap: 4,
                    }}
                  >
                    <div style={{ flex: "0 0 56%", padding: "0 6px" }}>
                      <p style={{
                        fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase",
                        color: "var(--color-muted-soft)", padding: "6px 4px 8px",
                      }}>
                        Integration guides
                      </p>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2 }}>
                        {DOCS_FRAMEWORKS.map(({ icon, name }) => (
                          <a
                            key={name}
                            href="/docs"
                            onClick={() => setDocsOpen(false)}
                            style={{
                              display: "flex", alignItems: "center", gap: 8, padding: "8px 6px",
                              borderRadius: "var(--radius-md)", textDecoration: "none",
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                          >
                            <span style={{ fontSize: 15 }}>{icon}</span>
                            <span style={{ fontSize: 13, fontWeight: 500, color: "var(--color-ink)" }}>{name}</span>
                          </a>
                        ))}
                      </div>

                      <a
                        href="/docs"
                        onClick={() => setDocsOpen(false)}
                        className="btn-secondary"
                        style={{
                          marginTop: 10, textDecoration: "none",
                          display: "flex", alignItems: "center", justifyContent: "space-between",
                        }}
                      >
                        Go to AuthCore Docs
                        <ChevronRight size={13} />
                      </a>
                    </div>

                    <div style={{ width: 1, background: "var(--color-hairline-soft)", margin: "4px 0" }} />

                    <div style={{ flex: 1, padding: "0 6px" }}>
                      <p style={{
                        fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase",
                        color: "var(--color-muted-soft)", padding: "6px 4px 8px",
                      }}>
                        Featured docs
                      </p>
                      {DOCS_FEATURED.map((item) => (
                        <a
                          key={item}
                          href="/docs"
                          onClick={() => setDocsOpen(false)}
                          style={{
                            display: "block", padding: "8px 6px", borderRadius: "var(--radius-md)",
                            fontSize: 13, fontWeight: 500, color: "var(--color-ink)", textDecoration: "none",
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                        >
                          {item}
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div
                style={{ position: "relative" }}
                onMouseEnter={() => setCompanyOpen(true)}
                onMouseLeave={() => setCompanyOpen(false)}
              >
                <button
                  className="text-sm"
                  style={{
                    display: "flex", alignItems: "center", gap: 4, padding: "8px 10px",
                    background: "transparent", border: "none", cursor: "pointer",
                    color: "var(--color-ink)", fontWeight: 500,
                  }}
                >
                  Company
                  <ChevronDown size={13} style={{ transform: companyOpen ? "rotate(180deg)" : undefined, transition: "transform 0.15s ease" }} />
                </button>

                {companyOpen && (
                  <div
                    className="card"
                    style={{
                      position: "absolute", top: "calc(100% + 8px)", left: 0, width: 240,
                      padding: 10, boxShadow: "0 12px 32px rgba(0,0,0,0.12)", zIndex: 60,
                    }}
                  >
                    <p style={{
                      fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase",
                      color: "var(--color-muted-soft)", padding: "6px 10px 8px",
                    }}>
                      Resources
                    </p>
                    {COMPANY_MENU.map(({ icon: Icon, label, href }) => (
                      <a
                        key={label}
                        href={href}
                        onClick={() => setCompanyOpen(false)}
                        style={{
                          display: "flex", alignItems: "center", gap: 10, padding: "8px 10px",
                          borderRadius: "var(--radius-md)", textDecoration: "none",
                        }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                      >
                        <Icon size={15} style={{ color: "var(--color-ink)" }} />
                        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--color-ink)" }}>{label}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <Link href="/upgrade" className="text-sm" style={{ padding: "8px 10px", color: "var(--color-ink)", fontWeight: 500, textDecoration: "none" }}>
                Pricing
              </Link>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {user ? (
              <Link href="/overview" className="btn-primary" style={{ textDecoration: "none" }}>
                Go to Console
              </Link>
            ) : (
              <>
                <Link href="/auth/login" className="text-sm" style={{ color: "var(--color-body)", textDecoration: "none", padding: "8px 14px", fontWeight: 500 }}>
                  Sign in
                </Link>
                <a
                  href={`${accountsUrl}/auth/signup`}
                  className="btn-primary"
                  style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: 6 }}
                >
                  Start building
                  <ArrowRight size={13} />
                </a>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* ── hero ────────────────────────────────────────────────────── */}
      <section style={{ maxWidth: 1200, margin: "0 auto", padding: "96px 24px 80px", textAlign: "center" }}>
        <span className="badge badge-gray" style={{ marginBottom: 24, fontFamily: "monospace" }}>
          OAuth 2.0 · Client Registry · JWKS
        </span>
        <h1 className="display-xl" style={{ maxWidth: 780, margin: "24px auto 24px" }}>
          The developer console for your OAuth server.
        </h1>
        <p style={{ fontSize: 18, lineHeight: 1.7, color: "var(--color-body)", maxWidth: 560, margin: "0 auto 40px" }}>
          Register OAuth clients, manage signing keys, rotate secrets, and audit every
          request. All from one console backed by the same AuthCore server your users sign in to.
        </p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", marginBottom: 64 }}>
          <Link href={user ? "/overview" : "/auth/login"} className="btn-primary" style={{ textDecoration: "none" }}>
            {user ? "Go to Console" : "Sign in to Console"}
          </Link>
          <a href={accountsUrl} className="btn-secondary" style={{ textDecoration: "none" }}>
            Open Accounts
          </a>
        </div>

        {/* quickstart mockup card */}
        <div className="glass-card" style={{ maxWidth: 640, margin: "0 auto", padding: 0, textAlign: "left", overflow: "hidden" }}>
          <div style={{ display: "flex", gap: 16, padding: "12px 20px", borderBottom: "1px solid var(--color-hairline-soft)" }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--color-ink)" }}>Register a client</span>
            <span style={{ fontSize: 13, color: "var(--color-muted)" }}>cURL</span>
          </div>
          <div style={{ padding: 20, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <code className="mono" style={{ color: "var(--color-ink)", fontSize: 13, whiteSpace: "nowrap", overflowX: "auto" }}>
              curl -X POST localhost:4000/applications -d {"'"}{"{"}"name":"My App"{"}"}{"'"}
            </code>
            <Copy size={14} style={{ color: "var(--color-muted)", flexShrink: 0 }} />
          </div>
        </div>
      </section>

      {/* ── feature strip ───────────────────────────────────────────── */}
      <section style={{ borderTop: "1px solid var(--color-hairline)", borderBottom: "1px solid var(--color-hairline)" }}>
        <div style={{
          maxWidth: 1200, margin: "0 auto", padding: "40px 24px",
          display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 24,
        }}>
          {FEATURE_STRIP.map(({ icon: Icon, label, desc }) => (
            <div key={label}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                <Icon size={15} style={{ color: "var(--color-ink)" }} />
                <span style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)" }}>{label}</span>
              </div>
              <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-muted)" }}>{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── two-col: pixel-perfect client management ───────────────── */}
      <section id="clients" style={{ maxWidth: 1200, margin: "0 auto", padding: "96px 24px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 48, alignItems: "center" }}>
        <div>
          <p style={{ fontSize: 11, fontFamily: "monospace", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--color-muted)", marginBottom: 12 }}>
            Client management
          </p>
          <h2 className="display-md" style={{ marginBottom: 24 }}>Register clients, not paperwork.</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            {CONSOLE_FEATURES.map(({ icon: Icon, title, desc }) => (
              <div key={title} style={{ display: "flex", gap: 12 }}>
                <div className="badge-pill" style={{
                  width: 32, height: 32, borderRadius: "var(--radius-full)", padding: 0,
                  background: "var(--color-surface-card)", display: "flex",
                  alignItems: "center", justifyContent: "center", flexShrink: 0,
                }}>
                  <Icon size={15} style={{ color: "var(--color-ink)" }} />
                </div>
                <div>
                  <p style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)", marginBottom: 4 }}>{title}</p>
                  <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-muted)" }}>{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* client-form mockup */}
        <div className="card" style={{ padding: 24 }}>
          <p style={{ fontSize: 15, fontWeight: 600, color: "var(--color-ink)", marginBottom: 16 }}>New OAuth client</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div>
              <p style={{ fontSize: 12, color: "var(--color-muted)", marginBottom: 4 }}>Client name</p>
              <div className="input-base" style={{ color: "var(--color-ink)" }}>My App</div>
            </div>
            <div>
              <p style={{ fontSize: 12, color: "var(--color-muted)", marginBottom: 4 }}>Redirect URI</p>
              <div className="input-base mono" style={{ color: "var(--color-ink)" }}>https://myapp.com/callback</div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <span className="badge badge-purple">Confidential</span>
              <span className="badge badge-gray">Public</span>
            </div>
            <div className="btn-primary" style={{ marginTop: 8, justifyContent: "center" }}>Create client</div>
          </div>
        </div>
      </section>

      {/* ── dashboard mockup ────────────────────────────────────────── */}
      <section id="audit" style={{ background: "var(--color-surface-soft)", padding: "96px 0" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px", display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 48, alignItems: "center" }}>
          <div>
            <p style={{ fontSize: 11, fontFamily: "monospace", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--color-muted)", marginBottom: 12 }}>
              Overview
            </p>
            <h2 className="display-md" style={{ marginBottom: 12 }}>Do more with your console.</h2>
            <p style={{ fontSize: 16, lineHeight: 1.7, color: "var(--color-body)", maxWidth: 400 }}>
              Track client activity, monitor recent events, and jump straight into the
              detail you need — all from a single overview page.
            </p>
          </div>

          <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", gap: 6, padding: "10px 16px", borderBottom: "1px solid var(--color-hairline-soft)" }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--color-hairline)" }} />
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--color-hairline)" }} />
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--color-hairline)" }} />
            </div>
            <div style={{ padding: 24 }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: "var(--color-ink)", marginBottom: 16 }}>Overview</p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
                {OVERVIEW_STATS.map((s) => (
                  <div key={s.label} className="card-soft" style={{ padding: 16 }}>
                    <p style={{ fontSize: 12, color: "var(--color-muted)", marginBottom: 8 }}>{s.label}</p>
                    <p style={{ fontSize: 22, fontWeight: 600, color: "var(--color-ink)", marginBottom: 2 }}>{s.value}</p>
                    <p style={{ fontSize: 11, color: "var(--color-muted-soft)" }}>{s.sub}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── dark: built for production OAuth ────────────────────────── */}
      <section id="keys" style={{ background: "var(--color-surface-dark)", padding: "96px 0" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px" }}>
          <h2 className="display-md" style={{ color: "var(--color-on-dark)", marginBottom: 12 }}>
            Built for production OAuth.
          </h2>
          <p style={{ fontSize: 16, color: "var(--color-on-dark-soft)", maxWidth: 480, marginBottom: 40 }}>
            Enterprise-grade token and key lifecycle management, without the enterprise overhead.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24 }}>
            {[
              { title: "Key rotation", desc: "RSA signing keys rotate on a schedule. Old keys stay published in JWKS until every issued token expires." },
              { title: "Token lifecycle", desc: "Access, refresh, and ID tokens are tracked end-to-end — issuance, rotation, and revocation, all logged." },
              { title: "Rate limiting", desc: "Redis-backed rate limiting protects the token and authorize endpoints from brute-force and abuse." },
            ].map(({ title, desc }) => (
              <div key={title} style={{
                padding: 24, borderRadius: "var(--radius-lg)",
                background: "var(--color-surface-dark-elevated)",
                border: "1px solid rgba(255,255,255,0.08)",
              }}>
                <p style={{ fontSize: 15, fontWeight: 600, color: "var(--color-on-dark)", marginBottom: 8 }}>{title}</p>
                <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-on-dark-soft)" }}>{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── dark footer ─────────────────────────────────────────────── */}
      <footer style={{ background: "var(--color-surface-dark)", padding: "64px 24px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto" }}>
          <div style={{
            display: "grid", gridTemplateColumns: "1.4fr repeat(3, 1fr)", gap: 32,
            paddingBottom: 32, marginBottom: 32, borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10"
                  alt="AuthCore"
                  width={20}
                  height={20}
                  className="rounded-md object-cover"
                  style={{ width: 20, height: 20 }}
                />
                <span style={{ fontSize: 14, color: "var(--color-on-dark)", fontWeight: 600 }}>AuthCore Console</span>
              </div>
              <p style={{ fontSize: 13, color: "var(--color-on-dark-soft)", maxWidth: 260 }}>
                The developer console for the AuthCore OAuth 2.0 / OIDC authorization server.
              </p>
            </div>
            <div>
              <p style={{ fontSize: 12, color: "var(--color-on-dark-soft)", marginBottom: 12, opacity: 0.6 }}>Product</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <a href="#clients" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>OAuth Clients</a>
                <a href="#keys" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>Signing Keys</a>
                <a href="#audit" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>Audit Logs</a>
              </div>
            </div>
            <div>
              <p style={{ fontSize: 12, color: "var(--color-on-dark-soft)", marginBottom: 12, opacity: 0.6 }}>Resources</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <a href="http://localhost:4000/health" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>API status</a>
              </div>
            </div>
            <div>
              <p style={{ fontSize: 12, color: "var(--color-on-dark-soft)", marginBottom: 12, opacity: 0.6 }}>Company</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <a href={accountsUrl} style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>AuthCore Accounts</a>
                <Link href="/auth/login" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>Sign in</Link>
              </div>
            </div>
          </div>
          <p style={{ fontSize: 13, color: "var(--color-on-dark-soft)" }}>
            AuthCore Console · OAuth 2.0 / OIDC Authorization Server
          </p>
        </div>
      </footer>
    </main>
  );
}

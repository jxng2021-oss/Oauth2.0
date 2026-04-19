"use client"

import Link from "next/link";
import { useAuth } from "@/context/auth-context";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut, User as UserIcon } from "lucide-react";

const OAUTH_FLOW_STEPS = [
  { step: "01", title: "Client registers", desc: "Developer registers an OAuth client in the Console, receives a client_id and client_secret." },
  { step: "02", title: "Redirect to AuthCore", desc: "Client app redirects the user to /oauth/authorize with PKCE code_challenge, state, nonce, and requested scopes." },
  { step: "03", title: "User authenticates", desc: "User logs in on the AuthCore-hosted login page. Credentials never leave AuthCore." },
  { step: "04", title: "Consent screen", desc: "User reviews and approves the exact scopes the application is requesting. Individual scopes can be deselected." },
  { step: "05", title: "Authorization code", desc: "AuthCore redirects back with a one-time authorization code. Only a SHA-256 hash is stored server-side." },
  { step: "06", title: "Token exchange", desc: "Client exchanges the code + code_verifier for access token, ID token, and refresh token via POST /oauth/token." },
  { step: "07", title: "Verify & use", desc: "Client verifies the ID token using AuthCore's JWKS public key, checks nonce, and authenticates the user." },
];

const SECURITY_FEATURES = [
  { tag: "RFC 7636", title: "PKCE S256", desc: "Authorization code interception prevention. code_verifier never transmitted." },
  { tag: "RFC 7517", title: "RS256 + JWKS", desc: "Asymmetric signing. Private key never leaves AuthCore. Public keys distributed via JWKS endpoint." },
  { tag: "OIDC", title: "ID tokens + nonce", desc: "Replay attack prevention. Every ID token is tied to a specific login attempt via nonce." },
  { tag: "Security", title: "HttpOnly cookies", desc: "Tokens stored in HttpOnly cookies. JavaScript cannot read them — XSS cannot steal sessions." },
  { tag: "Security", title: "Token rotation", desc: "Refresh tokens rotate on every use. Reuse of a revoked token triggers full family revocation." },
  { tag: "RFC 6238", title: "TOTP MFA", desc: "Time-based one-time passwords. Compatible with Google Authenticator and any RFC 6238 app." },
  { tag: "Security", title: "Code hashing", desc: "Authorization codes and tokens stored as SHA-256 hashes. Database breach yields nothing usable." },
  { tag: "Security", title: "Rate limiting", desc: "Redis-backed rate limiting by IP and user ID. Three tiers: auth, sensitive, api." },
];

const ENDPOINTS = [
  { method: "GET",  path: "/oauth/authorize",            desc: "Initiate authorization code flow" },
  { method: "POST", path: "/oauth/token",                desc: "Exchange code or rotate refresh token" },
  { method: "GET",  path: "/oauth/userinfo",             desc: "Fetch user claims (Bearer)" },
  { method: "POST", path: "/oauth/revoke",               desc: "Revoke a token (RFC 7009)" },
  { method: "GET",  path: "/.well-known/jwks.json",      desc: "Public RSA keys in JWK format" },
  { method: "POST", path: "/users/login",                desc: "Authenticate, set HttpOnly cookies" },
  { method: "POST", path: "/users/refresh-token",        desc: "Silent token rotation" },
  { method: "POST", path: "/clients",                    desc: "Register an OAuth client" },
  { method: "POST", path: "/clients/:id/rotate-secret",  desc: "Rotate client secret" },
];

const METHOD_COLORS: Record<string, string> = {
  GET:  "rgba(52, 211, 153, 0.12)",
  POST: "rgba(99, 102, 241, 0.12)",
  PUT:  "rgba(251, 191, 36, 0.12)",
  DELETE: "rgba(248, 113, 113, 0.12)",
};

const METHOD_TEXT: Record<string, string> = {
  GET:  "#34d399",
  POST: "#818cf8",
  PUT:  "#fbbf24",
  DELETE: "#f87171",
};

export default function LandingPage() {

    const { user, loading, logoutOnLanding } = useAuth();
    const router = useRouter();
    const [isLoggingOut, setIsLoggingOut] = useState(false);

    const handleLogout = async () => {
        setIsLoggingOut(true);
        await logoutOnLanding();
        setIsLoggingOut(false);
    };

    if (loading) {
        return (
        <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500"></div>
        </div>
        );
    }


  return (
    <main
      style={{
        minHeight: "100vh",
        background: "var(--bg-base)",
        position: "relative",
        zIndex: 1,
        overflowX: "hidden",
      }}
    >

      {/* ── Nav ─────────────────────────────────────────────────────── */}
      <nav
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          background: "rgba(8,8,16,0.85)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
        }}
      >
        <div
          style={{
            maxWidth: 1100,
            margin: "0 auto",
            padding: "0 24px",
            height: 56,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {/* Logo */}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
              <rect width="32" height="32" rx="7" fill="#6366f1" />
              <path
                d="M16 7L9 11V16.5C9 20.09 12.03 23.45 16 24.5C19.97 23.45 23 20.09 23 16.5V11L16 7Z"
                fill="white" fillOpacity="0.15"
                stroke="white" strokeWidth="1.5" strokeLinejoin="round"
              />
              <path d="M13 16L15.5 18.5L20 13.5" stroke="white" strokeWidth="1.5"
                strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span style={{ fontWeight: 600, fontSize: 15, color: "rgba(255,255,255,0.92)", letterSpacing: "-0.01em" }}>
              Auth<span style={{ color: "#6366f1" }}>Core</span>
            </span>
            <span style={{
              fontSize: 10, padding: "2px 7px", borderRadius: 4, marginLeft: 4,
              background: "rgba(99,102,241,0.12)", color: "#818cf8",
              border: "1px solid rgba(99,102,241,0.2)", fontFamily: "monospace",
            }}>
              v2.0
            </span>
          </div>

          {/* Links - Conditional based on auth status */}
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {user ? (
              // Logged in user - show profile and logout
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <Link
                  href="/dashboard"
                  style={{
                    fontSize: 13,
                    color: "rgba(255,255,255,0.7)",
                    textDecoration: "none",
                    padding: "7px 14px",
                    borderRadius: 8,
                    transition: "all 0.15s",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "rgba(255,255,255,0.05)";
                    e.currentTarget.style.color = "white";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "transparent";
                    e.currentTarget.style.color = "rgba(255,255,255,0.7)";
                  }}
                >
                  <UserIcon size={14} />
                  {user.givenName || user.username?.split('@')[0] || "Account"}
                </Link>
                <button
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  style={{
                    fontSize: 13,
                    color: "rgba(255,255,255,0.45)",
                    textDecoration: "none",
                    padding: "7px 14px",
                    borderRadius: 8,
                    transition: "all 0.15s",
                    cursor: "pointer",
                    background: "transparent",
                    border: "none",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = "rgba(248,113,113,0.1)";
                    e.currentTarget.style.color = "#f87171";
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = "transparent";
                    e.currentTarget.style.color = "rgba(255,255,255,0.45)";
                  }}
                >
                  <LogOut size={14} />
                  {isLoggingOut ? "Signing out..." : "Sign out"}
                </button>
              </div>
            ) : (
              // Logged out user - show sign in and get started
              <>
                <Link
                  href="/auth/login"
                  style={{
                    fontSize: 13, color: "rgba(255,255,255,0.45)", textDecoration: "none",
                    padding: "7px 14px", borderRadius: 8, transition: "color 0.15s",
                  }}
                >
                  Sign in
                </Link>
                <Link
                  href="/auth/signup"
                  style={{
                    fontSize: 13, color: "white", textDecoration: "none",
                    padding: "7px 14px", borderRadius: 8,
                    background: "#6366f1", fontWeight: 500,
                  }}
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* ── Hero ────────────────────────────────────────────────────── */}
      <section style={{ maxWidth: 1100, margin: "0 auto", padding: "96px 24px 80px" }}>

        {/* Badge */}
        <div style={{ marginBottom: 28 }}>
          <span style={{
            display: "inline-flex", alignItems: "center", gap: 7,
            fontSize: 12, padding: "5px 12px", borderRadius: 20,
            background: "rgba(99,102,241,0.08)", color: "#818cf8",
            border: "1px solid rgba(99,102,241,0.18)", fontFamily: "monospace",
          }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#6366f1", display: "inline-block" }} />
            OAuth 2.0 · OIDC · RS256 · PKCE · TOTP MFA
          </span>
        </div>

        {/* Headline */}
        <h1 style={{
          fontSize: "clamp(36px, 6vw, 64px)",
          fontWeight: 700,
          lineHeight: 1.08,
          letterSpacing: "-0.03em",
          color: "rgba(255,255,255,0.95)",
          maxWidth: 720,
          marginBottom: 24,
        }}>
          The authorization server{" "}
          <span style={{
            color: "transparent",
            backgroundImage: "linear-gradient(135deg, #6366f1 0%, #818cf8 50%, #a5b4fc 100%)",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
          }}>
            you build yourself
          </span>
          {" "}to understand it.
        </h1>

        {/* Subheading */}
        <p style={{
          fontSize: 18, lineHeight: 1.7, color: "rgba(255,255,255,0.45)",
          maxWidth: 580, marginBottom: 40,
        }}>
          AuthCore implements the full OAuth 2.0 authorization code flow from scratch —
          not a wrapper around Auth0 or Firebase. Every token, every security decision,
          every RFC. Built independently during Year 1 of a Diploma in IT.
        </p>

        {/* CTAs */}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 72 }}>
        {user ? (
            <Link
            href="/dashboard"
            style={{
                display: "inline-flex", alignItems: "center", gap: 8,
                padding: "11px 22px", borderRadius: 10, textDecoration: "none",
                background: "#6366f1", color: "white", fontSize: 14, fontWeight: 500,
            }}
            >
            View your account
            <span style={{ opacity: 0.7 }}>→</span>
            </Link>
        ) : (
            <Link
            href="/auth/signup"
            style={{
                display: "inline-flex", alignItems: "center", gap: 8,
                padding: "11px 22px", borderRadius: 10, textDecoration: "none",
                background: "#6366f1", color: "white", fontSize: 14, fontWeight: 500,
            }}
            >
            Open Accounts
            <span style={{ opacity: 0.7 }}>→</span>
            </Link>
        )}
        {user ? (
            <a
            href="http://localhost:3001"
            style={{
            display: "inline-flex", alignItems: "center", gap: 8,
            padding: "11px 22px", borderRadius: 10, textDecoration: "none",
            background: "rgba(255,255,255,0.04)", color: "rgba(255,255,255,0.7)",
            fontSize: 14, fontWeight: 500,
            border: "1px solid rgba(255,255,255,0.08)",
            }}
        >
            View your Developer Console
            <span style={{ opacity: 0.5 }}>→</span>
        </a> 
        ) : (
            <a
            href="http://localhost:3001"
            style={{
            display: "inline-flex", alignItems: "center", gap: 8,
            padding: "11px 22px", borderRadius: 10, textDecoration: "none",
            background: "rgba(255,255,255,0.04)", color: "rgba(255,255,255,0.7)",
            fontSize: 14, fontWeight: 500,
            border: "1px solid rgba(255,255,255,0.08)",
            }}
        >
            Open Console
            <span style={{ opacity: 0.5 }}>→</span>
        </a>
        )}
        </div>

        {/* Stat strip */}
        <div style={{
          display: "grid", gridTemplateColumns: "repeat(4, 1fr)",
          gap: 1, background: "rgba(255,255,255,0.06)",
          borderRadius: 12, overflow: "hidden",
          border: "1px solid rgba(255,255,255,0.06)",
        }}>
          {[
            { value: "RS256", label: "JWT signing algorithm" },
            { value: "PKCE", label: "S256 code challenge" },
            { value: "HttpOnly", label: "Cookie token storage" },
            { value: "TOTP", label: "RFC 6238 two-factor auth" },
          ].map(({ value, label }) => (
            <div key={label} style={{
              padding: "20px 24px",
              background: "rgba(8,8,16,1)",
            }}>
              <p style={{ fontSize: 18, fontWeight: 700, color: "rgba(255,255,255,0.9)", marginBottom: 4, fontFamily: "monospace" }}>
                {value}
              </p>
              <p style={{ fontSize: 12, color: "rgba(255,255,255,0.3)" }}>{label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Two apps section ────────────────────────────────────────── */}
      <section style={{
        maxWidth: 1100, margin: "0 auto", padding: "0 24px 80px",
      }}>
        <SectionLabel>Two applications</SectionLabel>
        <h2 style={h2Style}>One server. Two interfaces.</h2>
        <p style={subStyle}>
          AuthCore ships with two separate Next.js frontends. They share the same backend but serve completely different audiences.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 40 }}>
          {/* Accounts card */}
          <AppCard
            href="/auth/signup"
            label="localhost:3000"
            title="AuthCore Accounts"
            subtitle="For end users"
            description="A Google Account-style dashboard where users manage their identity, security settings, MFA, connected apps, and data privacy. The OAuth consent and login UI also lives here — this is what users see when any application requests access via AuthCore."
            features={[
              "Home with activity feed and security status",
              "Personal info with inline field editing",
              "MFA setup: QR code, TOTP verification, backup codes",
              "Sign-in & password management",
              "Third-party apps — view and revoke consents",
              "Data & privacy controls",
              "OAuth login, signup, consent, and MFA pages",
            ]}
            accent="#6366f1"
            tag="User-facing"
          />

          {/* Console card */}
          <AppCard
            href="http://localhost:3001"
            label="localhost:3001"
            title="AuthCore Console"
            subtitle="For developers"
            description="A developer console for registering and managing OAuth client applications. Similar in concept to Google Cloud Console or the Auth0 dashboard. Any user can become a developer by creating OAuth clients through the Console."
            features={[
              "Overview with client count and recent activity",
              "Register new OAuth clients (Public or Confidential)",
              "View client_id, manage client_secret (shown once)",
              "Rotate client secrets with one click",
              "Configure allowed scopes and redirect URIs",
              "JWKS endpoint info and key rotation (admin)",
              "Full audit log with search and status filters",
            ]}
            accent="#818cf8"
            tag="Developer-facing"
          />
        </div>
      </section>

      {/* ── OAuth Flow ──────────────────────────────────────────────── */}
      <section style={{
        borderTop: "1px solid rgba(255,255,255,0.05)",
        borderBottom: "1px solid rgba(255,255,255,0.05)",
        padding: "80px 0",
      }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 24px" }}>
          <SectionLabel>Authorization flow</SectionLabel>
          <h2 style={h2Style}>How the OAuth 2.0 flow works</h2>
          <p style={subStyle}>
            The authorization code flow with PKCE — from client redirect to verified identity.
            Every step is implemented from scratch following RFC 6749 and RFC 7636.
          </p>

          <div style={{ marginTop: 48, display: "flex", flexDirection: "column", gap: 0 }}>
            {OAUTH_FLOW_STEPS.map(({ step, title, desc }, i) => (
              <div
                key={step}
                style={{
                  display: "grid",
                  gridTemplateColumns: "64px 1fr",
                  gap: "0 24px",
                  position: "relative",
                }}
              >
                {/* Step number + line */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: "50%",
                    background: "rgba(99,102,241,0.1)",
                    border: "1px solid rgba(99,102,241,0.25)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    flexShrink: 0,
                  }}>
                    <span style={{ fontSize: 11, fontFamily: "monospace", color: "#818cf8", fontWeight: 600 }}>
                      {step}
                    </span>
                  </div>
                  {i < OAUTH_FLOW_STEPS.length - 1 && (
                    <div style={{
                      width: 1, flex: 1, minHeight: 32,
                      background: "linear-gradient(to bottom, rgba(99,102,241,0.25), rgba(99,102,241,0.05))",
                      margin: "4px 0",
                    }} />
                  )}
                </div>

                {/* Content */}
                <div style={{ paddingBottom: i < OAUTH_FLOW_STEPS.length - 1 ? 28 : 0 }}>
                  <p style={{ fontSize: 14, fontWeight: 600, color: "rgba(255,255,255,0.88)", marginBottom: 6 }}>
                    {title}
                  </p>
                  <p style={{ fontSize: 13, lineHeight: 1.65, color: "rgba(255,255,255,0.4)" }}>
                    {desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Security Features ────────────────────────────────────────── */}
      <section style={{ maxWidth: 1100, margin: "0 auto", padding: "80px 24px" }}>
        <SectionLabel>Security</SectionLabel>
        <h2 style={h2Style}>Built around attack prevention</h2>
        <p style={subStyle}>
          Every security feature was designed by first asking: what attack does this prevent?
          Not added for complexity — each one stops a specific, documented attack vector.
        </p>

        <div style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 12,
          marginTop: 40,
        }}>
          {SECURITY_FEATURES.map(({ tag, title, desc }) => (
            <div
              key={title}
              style={{
                padding: "20px",
                borderRadius: 10,
                background: "rgba(255,255,255,0.02)",
                border: "1px solid rgba(255,255,255,0.06)",
              }}
            >
              <div style={{ marginBottom: 10 }}>
                <span style={{
                  fontSize: 10, fontFamily: "monospace", padding: "2px 7px",
                  borderRadius: 4, background: "rgba(99,102,241,0.1)",
                  color: "#818cf8", border: "1px solid rgba(99,102,241,0.15)",
                }}>
                  {tag}
                </span>
              </div>
              <p style={{ fontSize: 13, fontWeight: 600, color: "rgba(255,255,255,0.88)", marginBottom: 6 }}>
                {title}
              </p>
              <p style={{ fontSize: 12, lineHeight: 1.65, color: "rgba(255,255,255,0.38)" }}>
                {desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* ── API Endpoints ───────────────────────────────────────────── */}
      <section style={{
        borderTop: "1px solid rgba(255,255,255,0.05)",
        padding: "80px 0",
      }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", padding: "0 24px" }}>
          <SectionLabel>API</SectionLabel>
          <h2 style={h2Style}>Key endpoints</h2>
          <p style={subStyle}>
            All requests to the AuthCore backend at{" "}
            <code style={{ fontFamily: "monospace", fontSize: 13, color: "#818cf8" }}>
                localhost:4000
            </code>
            . Tokens are passed via HttpOnly cookies for browser clients or{" "}
            <code style={{ fontFamily: "monospace", fontSize: 13, color: "#818cf8" }}>
              Authorization: Bearer
            </code>{" "}
            for API clients.
          </p>

          <div style={{
            marginTop: 40,
            borderRadius: 10,
            overflow: "hidden",
            border: "1px solid rgba(255,255,255,0.07)",
          }}>
            {ENDPOINTS.map(({ method, path, desc }, i) => (
              <div
                key={path}
                style={{
                  display: "grid",
                  gridTemplateColumns: "72px 280px 1fr",
                  gap: "0 20px",
                  alignItems: "center",
                  padding: "12px 20px",
                  background: i % 2 === 0 ? "rgba(255,255,255,0.01)" : "transparent",
                  borderBottom: i < ENDPOINTS.length - 1 ? "1px solid rgba(255,255,255,0.05)" : "none",
                }}
              >
                <span style={{
                  fontSize: 11, fontFamily: "monospace", fontWeight: 700,
                  padding: "3px 8px", borderRadius: 4, textAlign: "center",
                  background: METHOD_COLORS[method] ?? "rgba(255,255,255,0.05)",
                  color: METHOD_TEXT[method] ?? "rgba(255,255,255,0.5)",
                }}>
                  {method}
                </span>
                <code style={{ fontSize: 12, fontFamily: "monospace", color: "rgba(255,255,255,0.7)" }}>
                  {path}
                </code>
                <span style={{ fontSize: 12, color: "rgba(255,255,255,0.35)" }}>
                  {desc}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Tech stack ──────────────────────────────────────────────── */}
      <section style={{ maxWidth: 1100, margin: "0 auto", padding: "0 24px 80px" }}>
        <SectionLabel>Stack</SectionLabel>
        <h2 style={h2Style}>Built with</h2>

        <div style={{
          display: "flex", flexWrap: "wrap", gap: 8, marginTop: 32,
        }}>
          {[
            "TypeScript", "Node.js", "Express 5", "PostgreSQL",
            "Prisma 7", "Redis", "Next.js 16", "Tailwind CSS 4",
            "jsonwebtoken", "bcrypt", "speakeasy", "Zod 4",
            "rate-limiter-flexible", "Axios", "npm workspaces",
          ].map(tech => (
            <span
              key={tech}
              style={{
                fontSize: 12, padding: "5px 12px", borderRadius: 6,
                background: "rgba(255,255,255,0.04)",
                border: "1px solid rgba(255,255,255,0.08)",
                color: "rgba(255,255,255,0.55)",
                fontFamily: "monospace",
              }}
            >
              {tech}
            </span>
          ))}
        </div>
      </section>

      {/* ── Footer ──────────────────────────────────────────────────── */}
      <footer style={{
        borderTop: "1px solid rgba(255,255,255,0.05)",
        padding: "32px 24px",
      }}>
        <div style={{
          maxWidth: 1100, margin: "0 auto",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          flexWrap: "wrap", gap: 16,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <svg width="18" height="18" viewBox="0 0 32 32" fill="none">
              <rect width="32" height="32" rx="7" fill="#6366f1" />
              <path d="M16 7L9 11V16.5C9 20.09 12.03 23.45 16 24.5C19.97 23.45 23 20.09 23 16.5V11L16 7Z"
                fill="white" fillOpacity="0.15" stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="M13 16L15.5 18.5L20 13.5" stroke="white" strokeWidth="1.5"
                strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span style={{ fontSize: 13, color: "rgba(255,255,255,0.3)" }}>
              AuthCore · OAuth 2.0 / OIDC Authorization Server
            </span>
          </div>
          <div style={{ display: "flex", gap: 24 }}>
            {[
              { label: "Accounts", href: "/auth/login" },
              { label: "Console", href: process.env.NEXT_PUBLIC_AUTHCORE_CONSOLE || "http://localhost:3001" },
              { label: "API", href: "http://localhost:4000/health" },
              { label: "JWKS", href: "http://localhost:4000/keys/.well-known/jwks.json" },
            ].map(({ label, href }) => (
              <a
                key={label}
                href={href}
                style={{ fontSize: 12, color: "rgba(255,255,255,0.25)", textDecoration: "none" }}
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      </footer>
    </main>
  );
}

// ── Shared sub-components ────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p style={{
      fontSize: 11, fontFamily: "monospace", letterSpacing: "0.1em",
      textTransform: "uppercase", color: "#6366f1", marginBottom: 12,
    }}>
      {children}
    </p>
  );
}

const h2Style: React.CSSProperties = {
  fontSize: "clamp(24px, 4vw, 36px)",
  fontWeight: 700,
  letterSpacing: "-0.02em",
  color: "rgba(255,255,255,0.92)",
  marginBottom: 12,
};

const subStyle: React.CSSProperties = {
  fontSize: 15,
  lineHeight: 1.7,
  color: "rgba(255,255,255,0.4)",
  maxWidth: 560,
};

function AppCard({
  href, label, title, subtitle, description, features, accent, tag,
}: {
  href: string;
  label: string;
  title: string;
  subtitle: string;
  description: string;
  features: string[];
  accent: string;
  tag: string;
}) {
  return (
    <div style={{
      borderRadius: 12,
      border: "1px solid rgba(255,255,255,0.07)",
      background: "rgba(255,255,255,0.02)",
      overflow: "hidden",
      display: "flex",
      flexDirection: "column",
    }}>
      {/* Card header */}
      <div style={{
        padding: "24px 24px 20px",
        borderBottom: "1px solid rgba(255,255,255,0.05)",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <code style={{
            fontSize: 11, fontFamily: "monospace",
            color: "rgba(255,255,255,0.25)",
          }}>
            {label}
          </code>
          <span style={{
            fontSize: 10, padding: "2px 8px", borderRadius: 4,
            background: `${accent}18`, color: accent,
            border: `1px solid ${accent}30`,
          }}>
            {tag}
          </span>
        </div>
        <h3 style={{
          fontSize: 18, fontWeight: 700, color: "rgba(255,255,255,0.92)",
          letterSpacing: "-0.01em", marginBottom: 4,
        }}>
          {title}
        </h3>
        <p style={{ fontSize: 13, color: accent, fontWeight: 500, marginBottom: 12 }}>
          {subtitle}
        </p>
        <p style={{ fontSize: 13, lineHeight: 1.7, color: "rgba(255,255,255,0.4)" }}>
          {description}
        </p>
      </div>

      {/* Features list */}
      <div style={{ padding: "20px 24px", flex: 1 }}>
        <p style={{
          fontSize: 11, fontFamily: "monospace", color: "rgba(255,255,255,0.2)",
          textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12,
        }}>
          Includes
        </p>
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {features.map(f => (
            <li key={f} style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
              <span style={{
                marginTop: 3, width: 14, height: 14, borderRadius: "50%", flexShrink: 0,
                background: `${accent}15`, border: `1px solid ${accent}30`,
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                  <path d="M1.5 4L3 5.5L6.5 2" stroke={accent} strokeWidth="1.2"
                    strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span style={{ fontSize: 12, lineHeight: 1.6, color: "rgba(255,255,255,0.45)" }}>
                {f}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* CTA */}
      <div style={{ padding: "0 24px 24px" }}>
        <a
          href={href}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center", gap: 6,
            padding: "9px 0", borderRadius: 8, textDecoration: "none",
            background: `${accent}14`, color: accent,
            border: `1px solid ${accent}25`,
            fontSize: 13, fontWeight: 500,
          }}
        >
          Open {title.replace("AuthCore ", "")}
          <span style={{ opacity: 0.6 }}>→</span>
        </a>
      </div>
    </div>
  );
}
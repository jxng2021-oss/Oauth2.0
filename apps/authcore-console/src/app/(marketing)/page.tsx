"use client"

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/hooks/use-auth";
import { AppWindow, Key, ScrollText, ShieldCheck, RefreshCcw, Users2, Fingerprint, Copy, Check, ChevronDown, ChevronRight, ArrowRight, Webhook, User, Handshake, Newspaper, Briefcase, MessageCircle, Menu, X, MousePointer2, Link2, Mail, KeySquare } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { GoogleIcon } from "@/components/google-icon";
import { GitHubIcon } from "@/components/github-icon";
import { API_BASE_URL, stripTrailingSlash } from "@/lib/api-url";

const PRODUCT_MENU = [
  { icon: Users2, title: "Users, Roles & Groups", desc: "Per-application user directories with fine-grained RBAC", href: "#clients" },
  { icon: Fingerprint, title: "MFA & Passkeys", desc: "Enforce two-factor and passwordless login per application", href: "#keys" },
  { icon: Link2, title: "Social Sign-in", desc: "Google and GitHub sign-in, with automatic account linking", href: "#audit" },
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
  "Users, Roles & Permissions",
  "MFA & Passkeys",
  "Webhooks & API Keys",
];

const COMPANY_MENU = [
  { icon: User, label: "About", href: "/docs" },
  { icon: Handshake, label: "Partnership Program", href: "/docs" },
  { icon: Newspaper, label: "Blog", href: "/docs" },
  { icon: Briefcase, label: "Careers", href: "/docs" },
  { icon: MessageCircle, label: "Contact", href: "/docs" },
];

const FEATURE_STRIP = [
  { icon: ShieldCheck, label: "MFA & Passkeys", desc: "Enforce two-factor auth or passwordless sign-in per application." },
  { icon: Users2, label: "Roles & permissions", desc: "Fine-grained RBAC scoped per application, per user." },
  { icon: RefreshCcw, label: "Secret rotation", desc: "Rotate a client secret in one click — old secret invalidated immediately." },
  { icon: ScrollText, label: "Full audit trail", desc: "Every identity event and token issuance is logged and searchable." },
];

const CONSOLE_FEATURES = [
  { icon: Users2, title: "Manage users and roles", desc: "Per-application user directories, groups, and fine-grained role-based permissions." },
  { icon: Fingerprint, title: "Enforce MFA and passkeys", desc: "Require two-factor or passwordless sign-in per application, with a self-serve setup flow for your users." },
  { icon: AppWindow, title: "Register OAuth clients in seconds", desc: "Public or confidential — set redirect URIs, allowed scopes, and grant types from a single form." },
];

// Real features only — see google-auth.service.ts / github-auth.service.ts for the account
// linking (byEmail lookup) and email_not_verified checks these actually describe.
const SOCIAL_SIGNIN_FEATURES = [
  { icon: RefreshCcw, title: "One-click integration", desc: "Turn on Google or GitHub sign-in for any application from a single toggle — no OAuth app of your own required." },
  { icon: Key, title: "Bring your own credentials", desc: "Or connect your own Google/GitHub OAuth app per application for a custom consent screen and branding." },
  { icon: Link2, title: "Automatic account linking", desc: "If a user signs in with Google after already creating a password account with the same email, their accounts are linked automatically." },
  { icon: ShieldCheck, title: "Verified email required", desc: "Social accounts with an unverified email are rejected, keeping your user directory clean." },
];

const ACCOUNT_SECURITY_FEATURES = [
  { icon: Fingerprint, label: "Authenticator apps (TOTP)", desc: "Verify identity with time-based one-time passwords from any authenticator app." },
  { icon: KeySquare, label: "Passkeys", desc: "Let users verify with their device's built-in biometrics instead of a code." },
  { icon: Key, label: "Hardware security keys", desc: "Passkeys support roaming FIDO2/WebAuthn keys like a YubiKey, not just built-in biometrics." },
];

const FRICTIONLESS_SIGNIN_FEATURES = [
  { icon: Users2, label: "Social SSO", desc: "Enable sign-in with an existing Google or GitHub account." },
  { icon: KeySquare, label: "Passkeys", desc: "Enable passwordless sign-in with built-in device biometrics." },
  { icon: Mail, label: "Email verification codes", desc: "Confirm signups and sensitive account changes with a 6-digit code sent to their inbox." },
];

// Matches the "Secured by AuthCore" footer every real hosted /login and /consent page has,
// sitting below the card itself (apps/oauth/src/components/authcore-logo.tsx + both pages'
// own footer markup) — same logo image, same copy.
function DemoSecuredFooter({ text }: { text: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 16 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQWwSM5nh0DHghs0h8dF1rsxLP77MTvKsjCtjMMcP4oCx2ZfK3NVDanGKY&s=10"
        alt="AuthCore Logo"
        width={16}
        height={16}
        style={{ objectFit: "contain" }}
      />
      <p style={{ fontSize: 11, color: "var(--color-muted)" }}>{text}</p>
    </div>
  );
}

// Reproduces the real hosted OAuth login screen (apps/oauth/src/app/login/page.tsx) using
// the same design-token values (colors/padding/radius are pulled from this app's own
// globals.css, which mirrors apps/oauth's exactly for light mode) — this is a static replica
// for the landing page demo below, not the real interactive page.
function DemoLoginScreen() {
  return (
    <div style={{ padding: "36px 32px" }}>
      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <h3 style={{ fontSize: 18, fontWeight: 600, color: "var(--color-ink)", marginBottom: 4 }}>
          Sign in to Acme Inc
        </h3>
        <p style={{ fontSize: 13, color: "var(--color-body)" }}>
          Welcome back! Please sign in to continue.
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
        <button
          type="button"
          style={{
            width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
            color: "var(--color-ink)", borderRadius: "var(--radius-md)", padding: "11px 18px",
            fontSize: 13, fontWeight: 600,
          }}
        >
          <GoogleIcon size={14} /> Continue with Google
        </button>
        <button
          type="button"
          style={{
            width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
            color: "var(--color-ink)", borderRadius: "var(--radius-md)", padding: "11px 18px",
            fontSize: 13, fontWeight: 600,
          }}
        >
          <GitHubIcon size={14} /> Continue with GitHub
        </button>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12, color: "var(--color-muted-soft)", fontSize: 11, marginBottom: 20 }}>
        <div style={{ flex: 1, height: 1, background: "var(--color-hairline)" }} />
        or
        <div style={{ flex: 1, height: 1, background: "var(--color-hairline)" }} />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <p style={{ fontSize: 12, fontWeight: 500, color: "var(--color-body)", marginBottom: 6 }}>Email</p>
          <div style={{
            width: "100%", background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
            borderRadius: "var(--radius-md)", padding: "10px 14px", fontSize: 14, color: "var(--color-ink)",
          }}>
            jane@acme.com
          </div>
        </div>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
            <p style={{ fontSize: 12, fontWeight: 500, color: "var(--color-body)" }}>Password</p>
            <span style={{ fontSize: 12, color: "var(--color-primary)" }}>Forgot password?</span>
          </div>
          <div style={{
            width: "100%", background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
            borderRadius: "var(--radius-md)", padding: "10px 14px", fontSize: 14, color: "var(--color-ink)",
          }}>
            ••••••••
          </div>
        </div>
        <div style={{
          width: "100%", background: "var(--color-primary)", color: "var(--color-on-primary)",
          borderRadius: "var(--radius-md)", padding: "12px 20px", minHeight: 40, fontSize: 14,
          fontWeight: 600, textAlign: "center", marginTop: 4,
        }}>
          Continue
        </div>
      </div>

      <p style={{
        textAlign: "center", fontSize: 13, color: "var(--color-body)",
        marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--color-hairline)",
      }}>
        Don&apos;t have an account? <span style={{ color: "var(--color-primary)", fontWeight: 500 }}>Sign up</span>
      </p>

      <DemoSecuredFooter text="Secured by AuthCore · Your credentials are never shared" />
    </div>
  );
}

// Reproduces the real hosted OAuth consent screen (apps/oauth/src/app/consent/page.tsx).
function DemoConsentScreen() {
  const scopes = [
    { label: "Identity verification", desc: "Confirm who you are", required: true },
    { label: "Profile information", desc: "Your name and profile picture", required: false },
    { label: "Email address", desc: "Your verified email address", required: false },
  ];

  return (
    <div style={{ padding: "32px" }}>
      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <div style={{
          display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: "var(--radius-pill)",
          background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)", marginBottom: 12,
        }}>
          <ShieldCheck size={12} style={{ color: "var(--color-ink)" }} />
          <span style={{ fontSize: 12, color: "var(--color-body)" }}>Permission request</span>
        </div>
        <h3 style={{ fontSize: 18, fontWeight: 600, color: "var(--color-ink)", marginBottom: 4 }}>
          Acme Inc wants access
        </h3>
        <p style={{ fontSize: 13, color: "var(--color-body)" }}>
          Review and approve the permissions below
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 20 }}>
        {scopes.map((s) => (
          <div
            key={s.label}
            style={{
              width: "100%", display: "flex", alignItems: "center", gap: 12, padding: 12,
              borderRadius: "var(--radius-lg)", textAlign: "left",
              background: "var(--color-surface-soft)", border: "1px solid var(--color-ink)",
            }}
          >
            <div style={{
              width: 20, height: 20, borderRadius: "var(--radius-sm)", flexShrink: 0,
              display: "flex", alignItems: "center", justifyContent: "center",
              background: "var(--color-ink)", border: "1.5px solid var(--color-ink)",
            }}>
              <Check size={11} color="var(--color-canvas)" strokeWidth={3} />
            </div>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontSize: 14, fontWeight: 500, color: "var(--color-ink)" }}>
                {s.label}
                {s.required && (
                  <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 400, color: "var(--color-muted)" }}>required</span>
                )}
              </p>
              <p style={{ fontSize: 12, color: "var(--color-body)" }}>{s.desc}</p>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={{
          width: "100%", background: "var(--color-primary)", color: "var(--color-on-primary)",
          borderRadius: "var(--radius-md)", padding: "12px 20px", minHeight: 40, fontSize: 14,
          fontWeight: 600, textAlign: "center",
        }}>
          Allow Acme Inc
        </div>
        <div style={{
          width: "100%", background: "var(--color-surface-card)", border: "1px solid var(--color-hairline)",
          color: "var(--color-ink)", borderRadius: "var(--radius-md)", padding: "12px 20px", minHeight: 40,
          fontSize: 14, fontWeight: 600, textAlign: "center",
        }}>
          Deny access
        </div>
      </div>

      <p style={{ textAlign: "center", fontSize: 11, color: "var(--color-muted)", marginTop: 16 }}>
        You can revoke access at any time from your AuthCore account
      </p>
      <DemoSecuredFooter text="Secured by AuthCore" />
    </div>
  );
}

// Illustrative only — there's no single real "developer's app" screen (it's whatever the
// developer builds), so this is a deliberately generic placeholder dashboard rather than a
// clone of anything, just showing the user landing back inside the app post-consent.
function DemoAppScreen() {
  return (
    <div style={{ padding: "32px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{
            width: 24, height: 24, borderRadius: "var(--radius-sm)", background: "var(--color-ink)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--color-canvas)" }}>A</span>
          </div>
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)" }}>Acme Inc</span>
        </div>
        <div style={{
          width: 28, height: 28, borderRadius: "var(--radius-full)", background: "var(--color-primary)",
          color: "var(--color-on-primary)", display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 12, fontWeight: 600,
        }}>
          J
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 24 }}>
        <div style={{
          width: 40, height: 40, borderRadius: "var(--radius-full)", background: "var(--success-bg)",
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <Check size={18} style={{ color: "var(--success)" }} strokeWidth={3} />
        </div>
        <div>
          <p style={{ fontSize: 16, fontWeight: 600, color: "var(--color-ink)" }}>Welcome back, Jane</p>
          <p style={{ fontSize: 12, color: "var(--color-body)" }}>You're signed in via AuthCore</p>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {["Dashboard", "Projects", "Settings"].map((item, i) => (
          <div
            key={item}
            style={{
              padding: "10px 14px", borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 500,
              background: i === 0 ? "var(--color-surface-soft)" : "transparent",
              color: i === 0 ? "var(--color-ink)" : "var(--color-body)",
              border: i === 0 ? "1px solid var(--color-hairline)" : "1px solid transparent",
            }}
          >
            {item}
          </div>
        ))}
      </div>
    </div>
  );
}

const SIGN_IN_DEMO_STEPS = [
  { key: "login", url: "oauth.authcore.dev/login", Screen: DemoLoginScreen },
  { key: "consent", url: "oauth.authcore.dev/consent", Screen: DemoConsentScreen },
  { key: "app", url: "acme.app", Screen: DemoAppScreen },
] as const;

// Per-step cursor waypoints (percentages within the screen area) — start off-screen-ish,
// pause mid-way over a field, then land on the primary action button right where the
// click-pulse fires. Purely cosmetic, doesn't need pixel-perfect alignment to real controls.
const CURSOR_PATHS: Record<(typeof SIGN_IN_DEMO_STEPS)[number]["key"], { start: [string, string]; mid: [string, string]; end: [string, string] }> = {
  login: { start: ["15%", "13%"], mid: ["50%", "40%"], end: ["50%", "74%"] },
  consent: { start: ["20%", "14%"], mid: ["50%", "38%"], end: ["50%", "68%"] },
  app: { start: ["62%", "10%"], mid: ["40%", "20%"], end: ["22%", "30%"] },
};

// Auto-advancing loop through login -> consent -> the developer's own app, illustrating the
// full end-user experience of an AuthCore-backed sign-in. The login/consent screens are
// visual replicas of the real hosted pages (see the Demo*Screen components above) — kept
// pixel-accurate on purpose so this never teaches an AuthCore user something that doesn't
// match what they'll actually see.
function SignInFlowDemo() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setStep((s) => (s + 1) % SIGN_IN_DEMO_STEPS.length);
    }, 3600);
    return () => clearInterval(id);
  }, []);

  const { url, Screen } = SIGN_IN_DEMO_STEPS[step];

  return (
    <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "10px 16px", borderBottom: "1px solid var(--color-hairline-soft)" }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--color-hairline)" }} />
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--color-hairline)" }} />
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--color-hairline)" }} />
        <div style={{
          flex: 1, marginLeft: 8, padding: "4px 10px", borderRadius: "var(--radius-md)",
          background: "var(--color-surface-soft)", fontSize: 11, color: "var(--color-muted)",
          fontFamily: "monospace", textAlign: "center",
        }}>
          {url}
        </div>
      </div>

      {/* Fixed height (not minHeight) — the three screens have quite different natural
          content heights (the login form with social buttons is much taller than the plain
          app dashboard), and letting the box grow/shrink to fit each one made the whole page
          shift up and down every time it advanced. Each screen is vertically centered inside
          this fixed box instead, so shorter ones just sit centered rather than top-pinned. */}
      <div style={{ background: "var(--color-canvas)", height: 590, position: "relative", overflow: "hidden" }}>
        <div key={step} style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <Screen />
        </div>

        {/* Simulated cursor — purely cosmetic, walks to the primary action and "clicks"
            right before the screen advances, so the loop reads as someone actually using it. */}
        <div
          key={`cursor-${step}`}
          aria-hidden="true"
          className="demo-cursor"
          style={{
            position: "absolute",
            ["--cursor-start-left" as string]: CURSOR_PATHS[SIGN_IN_DEMO_STEPS[step].key].start[0],
            ["--cursor-start-top" as string]: CURSOR_PATHS[SIGN_IN_DEMO_STEPS[step].key].start[1],
            ["--cursor-mid-left" as string]: CURSOR_PATHS[SIGN_IN_DEMO_STEPS[step].key].mid[0],
            ["--cursor-mid-top" as string]: CURSOR_PATHS[SIGN_IN_DEMO_STEPS[step].key].mid[1],
            ["--cursor-end-left" as string]: CURSOR_PATHS[SIGN_IN_DEMO_STEPS[step].key].end[0],
            ["--cursor-end-top" as string]: CURSOR_PATHS[SIGN_IN_DEMO_STEPS[step].key].end[1],
            pointerEvents: "none",
          } as React.CSSProperties}
        >
          <MousePointer2
            size={18}
            fill="var(--color-canvas)"
            style={{ color: "var(--color-ink)", filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.3))" }}
          />
          <span className="demo-cursor-click" style={{ position: "absolute", left: 3, top: 3, width: 18, height: 18, borderRadius: "50%", background: "var(--color-ink)" }} />
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "12px 0", borderTop: "1px solid var(--color-hairline-soft)" }}>
        {SIGN_IN_DEMO_STEPS.map((s, i) => (
          <span
            key={s.key}
            style={{
              width: i === step ? 16 : 6, height: 6, borderRadius: "var(--radius-pill)",
              background: i === step ? "var(--color-ink)" : "var(--color-hairline)",
              transition: "all 0.25s ease",
            }}
          />
        ))}
      </div>

      <style jsx>{`
        .demo-cursor {
          left: var(--cursor-start-left);
          top: var(--cursor-start-top);
          animation: demo-cursor-move 3.6s ease-in-out;
        }
        .demo-cursor-click {
          transform: scale(0);
          opacity: 0;
          animation: demo-cursor-click 3.6s ease-out;
        }
        @keyframes demo-cursor-move {
          0% { left: var(--cursor-start-left); top: var(--cursor-start-top); opacity: 0; }
          8% { opacity: 1; }
          50% { left: var(--cursor-mid-left); top: var(--cursor-mid-top); }
          82% { left: var(--cursor-end-left); top: var(--cursor-end-top); }
          100% { left: var(--cursor-end-left); top: var(--cursor-end-top); opacity: 1; }
        }
        @keyframes demo-cursor-click {
          0%, 78% { transform: scale(0); opacity: 0; }
          84% { transform: scale(1); opacity: 0.45; }
          94% { transform: scale(2.2); opacity: 0; }
          100% { transform: scale(2.2); opacity: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          .demo-cursor, .demo-cursor-click {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}

export default function ConsoleLandingPage() {

  const { user, loading } = useAuth();
  // NEXT_PUBLIC_ACCOUNTS_URL is set per-environment (Vercel project env vars) — it was
  // previously hardcoded to localhost here, so "Start building" (and every other accounts-app
  // link on this page) sent visitors on the deployed site to their own machine's port 3000.
  const accountsUrl = stripTrailingSlash(process.env.NEXT_PUBLIC_ACCOUNTS_URL ?? "http://localhost:3000");
  const [productsOpen, setProductsOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [companyOpen, setCompanyOpen] = useState(false);

  // The panel sits 8px below its trigger button (see `top: "calc(100% + 8px)"` below), so
  // moving the mouse straight down from button to panel briefly crosses a gap that's outside
  // both elements — an immediate close-on-leave fires there before the pointer ever reaches
  // the panel. A short close delay (cancelled if the pointer re-enters either element first)
  // gives that crossing time to complete.
  const closeTimers = useRef<Partial<Record<"products" | "docs" | "company", ReturnType<typeof setTimeout>>>>({});
  // useState setters are referentially stable, so this ref never needs to be reassigned.
  const menuSetters = useRef<Record<"products" | "docs" | "company", (v: boolean) => void>>({
    products: setProductsOpen,
    docs: setDocsOpen,
    company: setCompanyOpen,
  });

  const openMenu = (key: "products" | "docs" | "company", setter: (v: boolean) => void) => {
    // Only one dropdown should ever be open — otherwise the delayed close on the previous
    // menu lets it stay open long enough to visually overlap this one while moving between
    // adjacent nav items.
    for (const [otherKey, otherSetter] of Object.entries(menuSetters.current) as [typeof key, (v: boolean) => void][]) {
      if (otherKey === key) continue;
      const otherPending = closeTimers.current[otherKey];
      if (otherPending) {
        clearTimeout(otherPending);
        closeTimers.current[otherKey] = undefined;
      }
      otherSetter(false);
    }

    const pending = closeTimers.current[key];
    if (pending) {
      clearTimeout(pending);
      closeTimers.current[key] = undefined;
    }
    setter(true);
  };

  const scheduleCloseMenu = (key: "products" | "docs" | "company", setter: (v: boolean) => void) => {
    closeTimers.current[key] = setTimeout(() => setter(false), 250);
  };

  // This whole page is styled with plain inline `style` objects (no Tailwind classes), which
  // can't respond to media queries on their own — track the breakpoint in JS instead and
  // branch layout values (grid columns, font sizes, nav vs. hamburger menu) off it.
  const [isDesktop, setIsDesktop] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 860px)");
    const update = () => setIsDesktop(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (isDesktop) setMobileMenuOpen(false);
  }, [isDesktop]);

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

            {/* nav links — desktop only; mobile gets a hamburger + flat menu instead (hover
                dropdowns don't translate to touch anyway) */}
            {isDesktop && (
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              <div
                style={{ position: "relative" }}
                onMouseEnter={() => openMenu("products", setProductsOpen)}
                onMouseLeave={() => scheduleCloseMenu("products", setProductsOpen)}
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
                onMouseEnter={() => openMenu("docs", setDocsOpen)}
                onMouseLeave={() => scheduleCloseMenu("docs", setDocsOpen)}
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
                onMouseEnter={() => openMenu("company", setCompanyOpen)}
                onMouseLeave={() => scheduleCloseMenu("company", setCompanyOpen)}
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
            )}
          </div>

          {isDesktop ? (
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
                <Link
                  href="/auth/signup"
                  className="btn-primary"
                  style={{ textDecoration: "none", display: "flex", alignItems: "center", gap: 6 }}
                >
                  Start building
                  <ArrowRight size={13} />
                </Link>
              </>
            )}
          </div>
          ) : (
            <button
              type="button"
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              onClick={() => setMobileMenuOpen((o) => !o)}
              style={{
                display: "flex", alignItems: "center", justifyContent: "center",
                width: 36, height: 36, background: "transparent", border: "none", cursor: "pointer",
                color: "var(--color-ink)",
              }}
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          )}
        </div>

        {/* mobile menu — flattened, tap-based (the desktop hover dropdowns above don't apply) */}
        {!isDesktop && mobileMenuOpen && (
          <div
            style={{
              borderTop: "1px solid var(--color-hairline)",
              maxHeight: "calc(100vh - 64px)",
              overflowY: "auto",
              padding: "12px 20px 24px",
            }}
          >
            <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--color-muted-soft)", padding: "10px 4px 6px" }}>
              Products
            </p>
            {PRODUCT_MENU.map(({ icon: Icon, title, href }) => (
              <a
                key={title}
                href={href}
                onClick={() => setMobileMenuOpen(false)}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", textDecoration: "none" }}
              >
                <Icon size={16} style={{ color: "var(--color-ink)" }} />
                <span style={{ fontSize: 14, fontWeight: 500, color: "var(--color-ink)" }}>{title}</span>
              </a>
            ))}
            <a
              href={PLATFORM_MENU_ITEM.href}
              onClick={() => setMobileMenuOpen(false)}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", textDecoration: "none" }}
            >
              <PLATFORM_MENU_ITEM.icon size={16} style={{ color: "var(--color-ink)" }} />
              <span style={{ fontSize: 14, fontWeight: 500, color: "var(--color-ink)" }}>{PLATFORM_MENU_ITEM.title}</span>
            </a>

            <div style={{ height: 1, background: "var(--color-hairline-soft)", margin: "10px 0" }} />

            <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--color-muted-soft)", padding: "10px 4px 6px" }}>
              Docs
            </p>
            <a
              href="/docs"
              onClick={() => setMobileMenuOpen(false)}
              style={{ display: "block", padding: "10px 4px", fontSize: 14, fontWeight: 500, color: "var(--color-ink)", textDecoration: "none" }}
            >
              Go to AuthCore Docs
            </a>

            <div style={{ height: 1, background: "var(--color-hairline-soft)", margin: "10px 0" }} />

            <p style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--color-muted-soft)", padding: "10px 4px 6px" }}>
              Company
            </p>
            {COMPANY_MENU.map(({ icon: Icon, label, href }) => (
              <a
                key={label}
                href={href}
                onClick={() => setMobileMenuOpen(false)}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", textDecoration: "none" }}
              >
                <Icon size={16} style={{ color: "var(--color-ink)" }} />
                <span style={{ fontSize: 14, fontWeight: 500, color: "var(--color-ink)" }}>{label}</span>
              </a>
            ))}

            <div style={{ height: 1, background: "var(--color-hairline-soft)", margin: "10px 0" }} />

            <Link
              href="/upgrade"
              onClick={() => setMobileMenuOpen(false)}
              style={{ display: "block", padding: "10px 4px", fontSize: 14, fontWeight: 500, color: "var(--color-ink)", textDecoration: "none" }}
            >
              Pricing
            </Link>

            <div style={{ height: 1, background: "var(--color-hairline-soft)", margin: "10px 0" }} />

            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
              {user ? (
                <Link href="/overview" className="btn-primary" style={{ textDecoration: "none", textAlign: "center" }} onClick={() => setMobileMenuOpen(false)}>
                  Go to Console
                </Link>
              ) : (
                <>
                  <Link href="/auth/login" className="btn-secondary" style={{ textDecoration: "none", textAlign: "center" }} onClick={() => setMobileMenuOpen(false)}>
                    Sign in
                  </Link>
                  <Link
                    href="/auth/signup"
                    className="btn-primary"
                    style={{ textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    Start building
                    <ArrowRight size={13} />
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </nav>

      {/* ── hero ────────────────────────────────────────────────────── */}
      <div style={{ position: "relative", overflow: "hidden", background: "var(--color-surface-soft)" }}>
        {/* Decorative only — layered slow-scrolling white wave shapes behind the hero copy,
            floating over the flat soft backdrop above so there's contrast against the wave
            fill (page canvas color) no matter where in the section they land. Each <svg>
            repeats its path once at 100% width and again at 200%, and the animation scrolls
            exactly one copy-width (translateX -50%) so the loop point is seamless. */}
        <div
          aria-hidden="true"
          style={{ position: "absolute", inset: 0, zIndex: 0, pointerEvents: "none" }}
        >
          <svg
            className="hero-wave hero-wave-1"
            viewBox="0 0 2880 320"
            preserveAspectRatio="none"
            style={{ position: "absolute", bottom: 0, left: 0, width: "200%", height: "72%", minHeight: 280, opacity: 1 }}
          >
            {/* One periodic wave cycle (y matches at x=0, x=1440, and x=2880), repeated as a
                second subpath at +1440 — since both ends land on the same y, the two halves
                (and the loop-back to x=0) connect with no seam. */}
            <path
              fill="var(--color-canvas)"
              d="M0,180 C120,130,240,130,360,180 C480,230,600,230,720,180 C840,130,960,130,1080,180 C1200,230,1320,230,1440,180
                 L1440,320 L0,320 Z
                 M1440,180 C1560,130,1680,130,1800,180 C1920,230,2040,230,2160,180 C2280,130,2400,130,2520,180 C2640,230,2760,230,2880,180
                 L2880,320 L1440,320 Z"
            />
          </svg>
          <svg
            className="hero-wave hero-wave-2"
            viewBox="0 0 2880 320"
            preserveAspectRatio="none"
            style={{ position: "absolute", bottom: 0, left: 0, width: "200%", height: "54%", minHeight: 210, opacity: 0.55 }}
          >
            <path
              fill="var(--color-canvas)"
              d="M0,200 C120,165,240,165,360,200 C480,235,600,235,720,200 C840,165,960,165,1080,200 C1200,235,1320,235,1440,200
                 L1440,320 L0,320 Z
                 M1440,200 C1560,165,1680,165,1800,200 C1920,235,2040,235,2160,200 C2280,165,2400,165,2520,200 C2640,235,2760,235,2880,200
                 L2880,320 L1440,320 Z"
            />
          </svg>
        </div>

        <section style={{ position: "relative", zIndex: 1, maxWidth: 1200, margin: "0 auto", padding: isDesktop ? "96px 24px 80px" : "56px 20px 56px", textAlign: "center" }}>
          <span className="badge badge-gray" style={{ marginBottom: 24, fontFamily: "monospace" }}>
            Identity · Users & Roles · OAuth 2.0 / OIDC
          </span>
          <h1 className="display-xl" style={{ maxWidth: 780, margin: "24px auto 24px", fontSize: isDesktop ? undefined : 36 }}>
            The developer console for your identity platform.
          </h1>
          <p style={{ fontSize: 18, lineHeight: 1.7, color: "var(--color-body)", maxWidth: 560, margin: "0 auto 40px" }}>
            Manage users, roles, and passkeys. Register OAuth clients and rotate signing
            keys. Organize teams into workspaces. All from one console.
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", marginBottom: 64, flexWrap: "wrap" }}>
            <Link href={user ? "/overview" : "/auth/login"} className="btn-primary" style={{ textDecoration: "none" }}>
              {user ? "Go to Console" : "Sign in to Console"}
            </Link>
            <Link href="/docs" className="btn-secondary" style={{ textDecoration: "none" }}>
              Read the docs
            </Link>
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
      </div>

      <style jsx>{`
        .hero-wave {
          animation: hero-wave-scroll linear infinite;
        }
        .hero-wave-1 {
          animation-duration: 26s;
        }
        .hero-wave-2 {
          animation-duration: 18s;
          animation-direction: reverse;
        }
        @keyframes hero-wave-scroll {
          from {
            transform: translateX(0);
          }
          to {
            transform: translateX(-50%);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .hero-wave {
            animation: none;
          }
        }
        .social-pill {
          display: inline-flex;
          align-items: center;
          height: 56px;
          width: 56px;
          border-radius: var(--radius-full);
          background: var(--color-canvas);
          border: 1px solid var(--color-hairline);
          box-shadow: var(--shadow-card);
          overflow: hidden;
          padding: 0 18px;
          cursor: pointer;
          transition: width 0.3s ease, box-shadow 0.3s ease;
        }
        .social-pill:hover {
          box-shadow: var(--shadow-elevated);
        }
        .social-pill-github:hover {
          width: 216px;
        }
        .social-pill-google:hover {
          width: 206px;
        }
        .social-pill-icon {
          display: inline-flex;
          flex-shrink: 0;
        }
        .social-pill-label {
          margin-left: 10px;
          font-size: 15px;
          font-weight: 600;
          color: var(--color-ink);
          white-space: nowrap;
          opacity: 0;
          transition: opacity 0.2s ease;
        }
        .social-pill:hover .social-pill-label {
          opacity: 1;
          transition: opacity 0.2s ease 0.1s;
        }
      `}</style>

      {/* ── feature strip ───────────────────────────────────────────── */}
      <section style={{ borderTop: "1px solid var(--color-hairline)", borderBottom: "1px solid var(--color-hairline)" }}>
        <div style={{
          maxWidth: 1200, margin: "0 auto", padding: "40px 24px",
          display: "grid", gridTemplateColumns: isDesktop ? "repeat(4, 1fr)" : "repeat(2, 1fr)", gap: 24,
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
      <section id="clients" style={{ maxWidth: 1200, margin: "0 auto", padding: isDesktop ? "96px 24px" : "56px 20px", display: "grid", gridTemplateColumns: isDesktop ? "1fr 1fr" : "1fr", gap: 48, alignItems: "center" }}>
        <div>
          <p style={{ fontSize: 11, fontFamily: "monospace", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--color-muted)", marginBottom: 12 }}>
            Identity management
          </p>
          <h2 className="display-md" style={{ marginBottom: 24, fontSize: isDesktop ? undefined : 26 }}>Manage every identity, not just OAuth clients.</h2>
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

        {/* live sign-in flow simulation — see SignInFlowDemo above */}
        <SignInFlowDemo />
      </section>

      {/* ── social sign-in ────────────────────────────────────────── */}
      <section id="audit" style={{ padding: isDesktop ? "96px 24px" : "56px 20px", textAlign: "center" }}>
        <div style={{ maxWidth: 900, margin: "0 auto 56px" }}>
          <p style={{ fontSize: 11, fontFamily: "monospace", letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--color-muted)", marginBottom: 12 }}>
            Social sign-in
          </p>
          <h2 className="display-md" style={{ marginBottom: 12, fontSize: isDesktop ? undefined : 26 }}>
            Add social sign-in to your application
          </h2>
          <p style={{ fontSize: 16, lineHeight: 1.7, color: "var(--color-body)", maxWidth: 520, margin: "0 auto" }}>
            Let your users sign in with an account they already trust — no new password to create or remember.
          </p>
        </div>

        {/* Only Google + GitHub are real today — no arc of a dozen providers, unlike the
            design this was modeled on. Both sit as plain circular icons and expand into a
            "Sign in with ..." pill on hover. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, marginBottom: 56, flexWrap: "wrap" }}>
          <div className="social-pill social-pill-github" style={{ transform: isDesktop ? "translateY(10px)" : "none" }}>
            <span className="social-pill-icon"><GitHubIcon size={20} /></span>
            <span className="social-pill-label">Sign in with GitHub</span>
          </div>
          <div className="social-pill social-pill-google">
            <span className="social-pill-icon"><GoogleIcon size={18} /></span>
            <span className="social-pill-label">Sign in with Google</span>
          </div>
        </div>

        <div style={{
          maxWidth: 1100, margin: "0 auto", display: "grid",
          gridTemplateColumns: isDesktop ? "repeat(4, 1fr)" : "repeat(2, 1fr)", gap: 28, textAlign: "left",
        }}>
          {SOCIAL_SIGNIN_FEATURES.map(({ icon: Icon, title, desc }) => (
            <div key={title}>
              <Icon size={16} style={{ color: "var(--color-ink)", marginBottom: 10 }} />
              <p style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)", marginBottom: 6 }}>{title}</p>
              <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-muted)" }}>{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── account security / frictionless sign-in split ────────────── */}
      <section style={{
        background: "var(--color-surface-soft)", padding: isDesktop ? "96px 0" : "56px 20px",
        borderTop: "1px solid var(--color-hairline)", borderBottom: "1px solid var(--color-hairline)",
      }}>
        <div style={{
          maxWidth: 1200, margin: "0 auto", padding: isDesktop ? "0 24px" : 0,
          display: "grid", gridTemplateColumns: isDesktop ? "1fr 1fr" : "1fr", gap: 56,
        }}>
          <div>
            <h2 className="display-sm" style={{ marginBottom: 8 }}>Stop account takeovers</h2>
            <p style={{ fontSize: 14, color: "var(--color-muted)", marginBottom: 28 }}>
              Keep your users safe with a range of MFA options.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              {ACCOUNT_SECURITY_FEATURES.map(({ icon: Icon, label, desc }) => (
                <div key={label} style={{ display: "flex", gap: 12 }}>
                  <Icon size={16} style={{ color: "var(--color-ink)", flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <p style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)", marginBottom: 2 }}>{label}</p>
                    <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-muted)" }}>{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h2 className="display-sm" style={{ marginBottom: 8 }}>Sign in without friction</h2>
            <p style={{ fontSize: 14, color: "var(--color-muted)", marginBottom: 28 }}>
              Give users more than one way in, without giving up security.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              {FRICTIONLESS_SIGNIN_FEATURES.map(({ icon: Icon, label, desc }) => (
                <div key={label} style={{ display: "flex", gap: 12 }}>
                  <Icon size={16} style={{ color: "var(--color-ink)", flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <p style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)", marginBottom: 2 }}>{label}</p>
                    <p style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-muted)" }}>{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── dark: built for production OAuth ────────────────────────── */}
      <section id="keys" style={{ background: "var(--color-surface-dark)", padding: isDesktop ? "96px 0" : "56px 0" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 24px" }}>
          <h2 className="display-md" style={{ color: "var(--color-on-dark)", marginBottom: 12, fontSize: isDesktop ? undefined : 26 }}>
            Built for production identity.
          </h2>
          <p style={{ fontSize: 16, color: "var(--color-on-dark-soft)", maxWidth: 480, marginBottom: 40 }}>
            Enterprise-grade access control and key lifecycle management, without the enterprise overhead.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: isDesktop ? "repeat(3, 1fr)" : "1fr", gap: 24 }}>
            {[
              { title: "Role-based access control", desc: "Fine-grained roles and permissions, scoped per application and enforced on every request." },
              { title: "MFA & passkey enforcement", desc: "Require two-factor or passwordless sign-in per application, with a self-serve setup flow for your users." },
              { title: "Key rotation", desc: "RSA signing keys rotate on a schedule. Old keys stay published in JWKS until every issued token expires." },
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
      <footer style={{ background: "var(--color-surface-dark)", padding: isDesktop ? "64px 24px" : "40px 20px", borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <div style={{ maxWidth: 1200, margin: "0 auto" }}>
          <div style={{
            display: "grid", gridTemplateColumns: isDesktop ? "1.4fr repeat(3, 1fr)" : "1fr", gap: 32,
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
                <a href="#clients" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>Users, Roles & Groups</a>
                <a href="#keys" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>MFA & Passkeys</a>
                <a href="#audit" style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>Social Sign-in</a>
              </div>
            </div>
            <div>
              <p style={{ fontSize: 12, color: "var(--color-on-dark-soft)", marginBottom: 12, opacity: 0.6 }}>Resources</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <a href={`${API_BASE_URL}/health`} style={{ fontSize: 13, color: "var(--color-on-dark-soft)", textDecoration: "none" }}>API status</a>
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

"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import Link from "next/link"
import { Rocket, ArrowRight, BookOpen, KeyRound, ShieldCheck } from "lucide-react"
import { DocsShell } from "@/components/docs-shell"

// Keep in sync with the stack options offered in the onboarding wizard's app-stack step.
const STACK_LABELS: Record<string, string> = {
  node: "Node.js / Express",
  nextjs: "Next.js / React",
  python: "Python",
  other: "your stack",
};

interface DocCard {
  href: string;
  icon: React.ComponentType<{ size?: number }>;
  title: string;
  description: React.ReactNode;
}

const CARDS: DocCard[] = [
  {
    href: "/docs/express",
    icon: Rocket,
    title: "Express Quickstart",
    description: (
      <>Add AuthCore login, sessions, and protected routes to an Express application using <span className="mono">@authcore/sdk</span>.</>
    ),
  },
  {
    href: "/docs/how-it-works",
    icon: BookOpen,
    title: "How AuthCore Works",
    description: "The Authorization Code + PKCE flow underneath every integration, step by step — actors, redirects, and token types.",
  },
];

interface FeatureLink {
  href: string;
  icon: React.ComponentType<{ size?: number }>;
  title: string;
  description: string;
}

const FEATURES: FeatureLink[] = [
  {
    href: "/docs/how-it-works",
    icon: ShieldCheck,
    title: "Authentication",
    description: "PKCE-protected Authorization Code flow, access/ID/refresh tokens, and how token rotation and revocation work.",
  },
  {
    href: "/docs/express",
    icon: KeyRound,
    title: "Sessions in your app",
    description: "Manage a first-party session in your own backend with the Express SDK's cookie helpers, or verify bearer tokens directly.",
  },
  {
    href: "/applications",
    icon: BookOpen,
    title: "OAuth clients",
    description: "Register applications, configure redirect URIs and scopes, and rotate client secrets from the console.",
  },
];

export default function DocsPage() {
  return (
    <Suspense fallback={null}>
      <DocsPageInner />
    </Suspense>
  );
}

function DocsPageInner() {

  const searchParams = useSearchParams();
  const stack = searchParams.get("stack");
  // "node" (Node.js / Express) now has a real quickstart below, so only show the generic
  // "coming soon" note for stacks that genuinely don't have anything yet.
  const stackLabel = stack && stack !== "node" ? STACK_LABELS[stack] ?? STACK_LABELS.other : null;

  return (
    <DocsShell defaultOpenSectionId={stack ? "getting-started" : undefined}>
      <div className="w-full px-14 py-14">
        <h1 className="text-3xl font-semibold mb-4" style={{ color: "var(--color-ink)" }}>
          Welcome to AuthCore Documentations
        </h1>
        <p className="text-sm max-w-2xl mb-2" style={{ color: "var(--color-body)", lineHeight: 1.7 }}>
          AuthCore is a self-hosted OAuth 2.0 / OpenID Connect identity provider. These docs cover integrating
          AuthCore into your own application — authentication flows, session management, and securing your routes.
        </p>
        <p className="text-sm max-w-2xl mb-10" style={{ color: "var(--color-body)", lineHeight: 1.7 }}>
          Find the right guide for your stack below.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-14">
          {CARDS.map(({ href, icon: Icon, title, description }) => (
            <Link
              key={href}
              href={href}
              className="card p-5 transition-all"
              style={{ textDecoration: "none" }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "var(--border-strong)";
                e.currentTarget.style.background = "var(--color-surface-soft)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = "var(--color-hairline)";
                e.currentTarget.style.background = "var(--color-canvas)";
              }}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center mb-4"
                style={{ background: "var(--color-surface-soft)", color: "var(--color-ink)" }}
              >
                <Icon size={16} />
              </div>
              <p className="text-sm font-semibold mb-1.5 flex items-center gap-1" style={{ color: "var(--color-ink)" }}>
                {title}
                <ArrowRight size={13} />
              </p>
              <p className="text-xs" style={{ color: "var(--color-muted-soft)", lineHeight: 1.6 }}>
                {description}
              </p>
            </Link>
          ))}
        </div>

        <h2 className="text-lg font-semibold mb-6" style={{ color: "var(--color-ink)" }}>
          Explore by feature
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-8 mb-6">
          {FEATURES.map(({ href, icon: Icon, title, description }) => (
            <Link key={href} href={href} className="flex items-start gap-3" style={{ textDecoration: "none" }}>
              <div
                className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
                style={{ background: "var(--color-surface-soft)", color: "var(--color-ink)" }}
              >
                <Icon size={15} />
              </div>
              <div>
                <p className="text-sm font-semibold mb-1" style={{ color: "var(--color-ink)" }}>{title}</p>
                <p className="text-xs" style={{ color: "var(--color-muted-soft)", lineHeight: 1.6 }}>{description}</p>
              </div>
            </Link>
          ))}
        </div>

        {stackLabel && (
          <p className="text-sm" style={{ color: "var(--color-muted-soft)" }}>
            {stackLabel} guides are coming soon — we&apos;ll show setup steps and code samples for your stack right here.
          </p>
        )}
      </div>
    </DocsShell>
  );
}

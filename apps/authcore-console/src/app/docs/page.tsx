"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  Search,
  Sparkles,
  ChevronRight,
  ChevronDown,
  BookOpen,
  Code2,
} from "lucide-react"
import { ConsoleLogo } from "@/components/console-logo"

interface NavSection {
  id: string;
  label: string;
  children?: string[];
}

const NAV_SECTIONS: NavSection[] = [
  { id: "getting-started", label: "Getting started", children: ["Coming soon"] },
  { id: "auth-flows", label: "Authentication flows", children: ["Coming soon"] },
  { id: "user-management", label: "User management", children: ["Coming soon"] },
  { id: "session-management", label: "Session management", children: ["Coming soon"] },
  { id: "oauth-clients", label: "OAuth clients", children: ["Coming soon"] },
  { id: "webhooks-api-keys", label: "Webhooks & API keys", children: ["Coming soon"] },
  { id: "customizing", label: "Customizing AuthCore", children: ["Coming soon"] },
  { id: "securing", label: "Securing your app", children: ["Coming soon"] },
  { id: "console", label: "AuthCore Console", children: ["Coming soon"] },
  { id: "how-it-works", label: "How AuthCore works", children: ["Coming soon"] },
];

// Keep in sync with the stack options offered in the onboarding wizard's app-stack step.
const STACK_LABELS: Record<string, string> = {
  node: "Node.js / Express",
  nextjs: "Next.js / React",
  python: "Python",
  other: "your stack",
};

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
  const stackLabel = stack ? STACK_LABELS[stack] ?? STACK_LABELS.other : null;

  const [activeTab, setActiveTab] = useState<"guides" | "reference">("guides");
  // Coming in from onboarding with a chosen stack — jump straight to the most relevant
  // starting section (the actual per-stack content doesn't exist yet, but the plumbing does).
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    stack ? { "getting-started": true } : {}
  );

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: "var(--color-canvas)" }}>
      {/* Top bar */}
      <header
        className="flex items-center justify-between gap-4 px-5 shrink-0"
        style={{ height: 64, borderBottom: "1px solid var(--color-hairline)" }}
      >
        <div className="flex items-center gap-3">
          <Link href="/" title="Go to AuthCore home">
            <ConsoleLogo size="sm" iconOnly />
          </Link>
          <span className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
            AuthCore
          </span>
          <span className="badge badge-gray">Docs</span>
        </div>

        <div className="flex-1 max-w-md hidden sm:block">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: "var(--color-muted-soft)" }}
            />
            <input
              type="text"
              placeholder="Search documentation"
              className="input-base pl-8! pr-14"
              readOnly
            />
            <span
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] px-1.5 py-0.5 rounded"
              style={{ background: "var(--color-surface-card)", color: "var(--color-muted-soft)", border: "1px solid var(--color-hairline)" }}
            >
              Ctrl K
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className="hidden md:flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg"
            style={{ background: "var(--color-surface-card)", color: "var(--color-ink)", border: "1px solid var(--color-hairline)" }}
          >
            <Sparkles size={13} />
            Ask AI
          </button>
          <Link href="/overview" className="btn-primary flex items-center gap-1" style={{ textDecoration: "none" }}>
            Dashboard
            <ChevronRight size={13} />
          </Link>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Docs sidebar */}
        <aside
          className="w-64 shrink-0 overflow-y-auto px-3 py-4"
          style={{ borderRight: "1px solid var(--color-hairline)" }}
        >
          <div className="flex gap-1 mb-4">
            <button
              type="button"
              onClick={() => setActiveTab("guides")}
              className="flex-1 flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-all"
              style={{
                background: activeTab === "guides" ? "var(--color-surface-soft)" : "transparent",
                color: activeTab === "guides" ? "var(--color-ink)" : "var(--color-muted)",
              }}
            >
              <BookOpen size={14} />
              Guides
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("reference")}
              className="flex-1 flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-all"
              style={{
                background: activeTab === "reference" ? "var(--color-surface-soft)" : "transparent",
                color: activeTab === "reference" ? "var(--color-ink)" : "var(--color-muted)",
              }}
            >
              <Code2 size={14} />
              Reference
            </button>
          </div>

          <div className="mb-3" style={{ height: 1, background: "var(--color-hairline-soft)" }} />

          <nav className="space-y-0.5">
            {NAV_SECTIONS.map((section) => {
              const open = !!openSections[section.id];
              return (
                <div key={section.id}>
                  <button
                    type="button"
                    onClick={() => toggleSection(section.id)}
                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-all"
                    style={{ color: "var(--color-body)", fontWeight: 500 }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-surface-soft)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                  >
                    {section.label}
                    {section.children && (
                      <ChevronDown
                        size={13}
                        style={{
                          color: "var(--color-muted-soft)",
                          transform: open ? "rotate(180deg)" : undefined,
                          transition: "transform 0.15s ease",
                        }}
                      />
                    )}
                  </button>
                  {open && section.children && (
                    <div className="pl-4 py-1 space-y-0.5">
                      {section.children.map((child) => (
                        <div
                          key={child}
                          className="px-2.5 py-1.5 text-xs italic"
                          style={{ color: "var(--color-muted-soft)" }}
                        >
                          {child}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Main content */}
        <main className="flex-1 flex items-center justify-center">
          <p className="text-sm text-center max-w-sm" style={{ color: "var(--color-muted-soft)" }}>
            {stackLabel
              ? <>{stackLabel} guides are coming soon — we&apos;ll show setup steps and code samples for your stack right here.</>
              : "Documentation content coming soon."}
          </p>
        </main>
      </div>
    </div>
  );
}

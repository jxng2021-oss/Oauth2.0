"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  Search,
  Sparkles,
  ChevronRight,
  ChevronDown,
  ChevronsUpDown,
  Check,
  BookOpen,
  Code2,
} from "lucide-react"
import { ConsoleLogo } from "@/components/console-logo"

export interface DocsNavChild {
  label: string;
  // Present = a real docs page to link to. Absent = still-unwritten placeholder,
  // rendered as italic non-interactive text exactly like before.
  href?: string;
}

export interface DocsNavSection {
  id: string;
  label: string;
  children?: DocsNavChild[];
}

// Only "Getting started" has a real entry (Express) right now — every other section is
// still the original "Coming soon" placeholder, untouched.
export const DOCS_NAV_SECTIONS: DocsNavSection[] = [
  { id: "getting-started", label: "Getting started", children: [{ label: "Express", href: "/docs/express" }] },
  { id: "auth-flows", label: "Authentication flows", children: [{ label: "Coming soon" }] },
  { id: "user-management", label: "User management", children: [{ label: "Coming soon" }] },
  { id: "session-management", label: "Session management", children: [{ label: "Coming soon" }] },
  { id: "oauth-clients", label: "OAuth clients", children: [{ label: "Coming soon" }] },
  { id: "webhooks-api-keys", label: "Webhooks & API keys", children: [{ label: "Coming soon" }] },
  { id: "customizing", label: "Customizing AuthCore", children: [{ label: "Coming soon" }] },
  { id: "securing", label: "Securing your app", children: [{ label: "Coming soon" }] },
  { id: "console", label: "AuthCore Console", children: [{ label: "Coming soon" }] },
  { id: "how-it-works", label: "How AuthCore works", children: [{ label: "How AuthCore works", href: "/docs/how-it-works" }] },
];

export function DocsShell({
  activeHref,
  defaultOpenSectionId,
  children,
}: {
  activeHref?: string;
  defaultOpenSectionId?: string;
  children: React.ReactNode;
}) {

  const [activeTab, setActiveTab] = useState<"guides" | "reference">("guides");
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(
    defaultOpenSectionId ? { [defaultOpenSectionId]: true } : {}
  );

  const toggleSection = (id: string) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    // h-screen (not min-h-screen) caps this at exactly the viewport height, so the flex-1
    // row below is actually height-constrained — that's what makes the sidebar and the
    // "on this page" nav's overflow-y-auto / position:sticky behave as independent scroll
    // regions instead of the whole document scrolling and dragging them along with it.
    <div className="h-screen flex flex-col overflow-hidden" style={{ background: "var(--color-canvas)" }}>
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

        <div className="flex-1 max-w-2xl hidden sm:block">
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
          <SdkSelector />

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
            {DOCS_NAV_SECTIONS.map((section) => {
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
                      {section.children.map((child) => {

                        if (!child.href) {
                          return (
                            <div
                              key={child.label}
                              className="px-2.5 py-1.5 text-xs italic"
                              style={{ color: "var(--color-muted-soft)" }}
                            >
                              {child.label}
                            </div>
                          );
                        }

                        const active = child.href === activeHref;

                        return (
                          <Link
                            key={child.label}
                            href={child.href}
                            className="block px-2.5 py-1.5 rounded-lg text-xs transition-all"
                            style={{
                              textDecoration: "none",
                              color: active ? "var(--color-ink)" : "var(--color-body)",
                              background: active ? "var(--color-surface-soft)" : "transparent",
                              fontWeight: active ? 600 : 400,
                            }}
                          >
                            {child.label}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Main content */}
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

// Only Express actually exists today — this is the real, single, pre-selected entry.
// No filtering/routing logic yet (picking it does nothing since it's already selected);
// this is purely the visual "Select your SDK" affordance from the design reference.
function SdkSelector() {

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handleClick = (e: MouseEvent) => {
      if (containerRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };

    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  return (
    <div className="mb-4" ref={containerRef}>
      <p className="text-[11px] font-medium mb-2 tracking-wide" style={{ color: "var(--color-muted-soft)" }}>
        Select your SDK
      </p>

      <div style={{ position: "relative" }}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all"
          style={{ border: "1px solid var(--color-hairline)", background: "var(--color-surface-card)", color: "var(--color-ink)" }}
        >
          <span className="flex items-center gap-2">
            <span
              className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-semibold shrink-0"
              style={{ background: "var(--color-ink)", color: "var(--color-canvas)" }}
            >
              EX
            </span>
            Express
          </span>
          <ChevronsUpDown size={13} style={{ color: "var(--color-muted-soft)", flexShrink: 0 }} />
        </button>

        {open && (
          <div
            className="card"
            style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, padding: 6, zIndex: 20 }}
          >
            <p className="text-[10px] font-medium uppercase tracking-wider px-2.5 py-1" style={{ color: "var(--color-muted-soft)" }}>
              Available now
            </p>
            <div
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium"
              style={{ background: "var(--color-surface-soft)", color: "var(--color-ink)" }}
            >
              <span className="flex items-center gap-2">
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-semibold shrink-0"
                  style={{ background: "var(--color-ink)", color: "var(--color-canvas)" }}
                >
                  EX
                </span>
                Express
              </span>
              <Check size={13} style={{ color: "var(--color-success)" }} />
            </div>
            <p className="text-[11px] italic px-2.5 py-2 mb-0" style={{ color: "var(--color-muted-soft)" }}>
              More SDKs coming soon
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

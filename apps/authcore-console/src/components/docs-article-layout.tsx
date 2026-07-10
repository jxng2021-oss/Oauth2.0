"use client"

import { useEffect, useRef, useState } from "react"

// Shared two-column layout for long-form docs pages: a prose column on the left and a
// sticky "On this page" table of contents on the right (hidden below xl). Deliberately not
// centered — the prose column sits left-aligned with the sidebar, and the TOC fills the
// remaining width, so the page uses the available space instead of floating in the middle
// of it with empty margins on both sides.

export interface DocsTocItem {
  id: string;
  label: string;
}

export function DocsArticleLayout({
  badge,
  title,
  toc,
  children,
}: {
  badge: string;
  title: string;
  toc: DocsTocItem[];
  children: React.ReactNode;
}) {

  const [activeId, setActiveId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Scroll-spy: shade whichever "On this page" entry corresponds to the section currently
  // scrolled to. `main` (in docs-shell.tsx) is the actual scrolling element — not the
  // window — so the observer's root has to be that ancestor, not the viewport default.
  useEffect(() => {
    if (toc.length === 0) return;

    const scrollRoot = rootRef.current?.closest("main") ?? null;

    const headings = toc
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);

    if (headings.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        if (visible.length === 0) return;

        // Prefer the entry closest to the top of the scroll region among those visible.
        const topMost = visible.reduce((a, b) => (a.boundingClientRect.top < b.boundingClientRect.top ? a : b));
        setActiveId(topMost.target.id);
      },
      {
        root: scrollRoot,
        // Treats a heading as "current" once it's crossed into the top ~20% of the
        // scroll region, and stays current until the next heading does the same.
        rootMargin: "0px 0px -75% 0px",
        threshold: 0,
      }
    );

    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [toc]);

  return (
    <div ref={rootRef} className="w-full px-14 py-14 flex gap-16 items-start">
      {/* No max-w cap here on purpose — the article fills every pixel left over after the
          fixed-width TOC, exactly like the reference layout, instead of stopping at a
          narrow reading column and leaving a dead gap before the TOC. */}
      <article className="flex-1 min-w-0">
        <span className="badge badge-gray mb-4">{badge}</span>
        <h1 className="text-4xl font-semibold mb-8" style={{ color: "var(--color-ink)" }}>
          {title}
        </h1>
        {children}
      </article>

      {toc.length > 0 && (
        <aside className="hidden xl:block shrink-0" style={{ width: 220, position: "sticky", top: 24 }}>
          <p className="text-xs font-semibold uppercase tracking-wider mb-4" style={{ color: "var(--color-muted-soft)" }}>
            On this page
          </p>
          <nav className="space-y-1">
            {toc.map((item) => {

              const active = item.id === activeId;

              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  className="flex items-center gap-2 text-sm px-2.5 py-1.5 rounded-lg transition-all duration-200"
                  style={{
                    textDecoration: "none",
                    color: active ? "var(--color-ink)" : "var(--color-muted-soft)",
                    background: active ? "var(--color-surface-soft)" : "transparent",
                    fontWeight: active ? 600 : 400,
                  }}
                  onMouseEnter={(e) => { if (!active) e.currentTarget.style.color = "var(--color-ink)"; }}
                  onMouseLeave={(e) => { if (!active) e.currentTarget.style.color = "var(--color-muted-soft)"; }}
                >
                  <span
                    className="shrink-0 transition-all duration-200"
                    style={{
                      width: 3,
                      height: active ? 14 : 0,
                      borderRadius: 2,
                      background: "var(--color-ink)",
                    }}
                  />
                  {item.label}
                </a>
              );
            })}
          </nav>
        </aside>
      )}
    </div>
  );
}

"use client"

import { useState } from "react"
import { Copy, Check } from "lucide-react"

// Shared prose primitives for long-form docs pages (Express, How AuthCore works, and
// whatever comes next) — kept in one place so sizing stays consistent instead of drifting
// across page files that each redefined their own H2/P/CodeBlock.

export function CodeBlock({ code }: { code: string }) {

  const [copied, setCopied] = useState(false);

  const copyToClipboard = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative mb-6">
      <pre
        className="mono p-5 pr-14 rounded-lg overflow-x-auto"
        style={{
          background: "var(--color-surface-card)",
          border: "1px solid var(--color-hairline)",
          color: "var(--color-body)",
          lineHeight: 1.7,
          fontSize: 13.5,
        }}
      >
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copyToClipboard}
        title={copied ? "Copied" : "Copy to clipboard"}
        className="absolute flex items-center justify-center rounded-md transition-all"
        style={{
          top: 10,
          right: 10,
          width: 28,
          height: 28,
          background: "var(--color-canvas)",
          border: "1px solid var(--color-hairline)",
          color: copied ? "var(--success)" : "var(--color-muted-soft)",
        }}
        onMouseEnter={(e) => { if (!copied) e.currentTarget.style.color = "var(--color-ink)"; }}
        onMouseLeave={(e) => { if (!copied) e.currentTarget.style.color = "var(--color-muted-soft)"; }}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </div>
  );
}

export function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-2xl font-semibold mt-12 mb-4 scroll-mt-24" style={{ color: "var(--color-ink)" }}>
      {children}
    </h2>
  );
}

export function P({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-base mb-5" style={{ color: "var(--color-body)", lineHeight: 1.8 }}>
      {children}
    </p>
  );
}

export function Ol({ children }: { children: React.ReactNode }) {
  return (
    <ol className="text-base mb-6 space-y-3 list-decimal pl-5" style={{ color: "var(--color-body)", lineHeight: 1.8 }}>
      {children}
    </ol>
  );
}

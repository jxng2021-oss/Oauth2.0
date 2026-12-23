import Link from "next/link";
import DocsShell from "@/components/docs-shell";

export default function NotFound() {
    return (
        <DocsShell>
            <div style={{ maxWidth: 560, margin: "10vh auto", textAlign: "center" }}>
                <div style={{ fontFamily: "var(--mono)", color: "var(--accent)", fontSize: 12, letterSpacing: "0.12em" }}>404</div>
                <h1 style={{ fontSize: 36, fontWeight: 500, letterSpacing: "-0.03em", margin: "12px 0" }}>This page doesn&apos;t exist.</h1>
                <p style={{ color: "var(--dim)", lineHeight: 1.7 }}>
                    It may have moved. Press <kbd>Ctrl K</kbd> to search, or start from the <Link href="/introduction">introduction</Link>.
                </p>
            </div>
        </DocsShell>
    );
}

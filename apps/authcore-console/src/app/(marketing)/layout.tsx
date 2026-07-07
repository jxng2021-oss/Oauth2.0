import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AuthCore Console - Developer Console for OAuth 2.0",
  description: "Register OAuth clients, manage signing keys, and audit every event on your AuthCore authorization server.",
};

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen" style={{ background: "var(--color-canvas)" }}>
      {children}
    </div>
  );
}

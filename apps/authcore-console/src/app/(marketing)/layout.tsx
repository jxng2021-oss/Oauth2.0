import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AuthCore Console - Developer Console for Your Identity Platform",
  description: "Manage users, roles, and passkeys. Register OAuth clients and rotate signing keys. Organize teams into workspaces. All from one console.",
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

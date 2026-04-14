// app/(marketing)/layout.tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AuthCore - OAuth 2.0 Authorization Server",
  description: "Production-grade OAuth 2.0 / OIDC Authorization Server built from scratch",
};

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-linear-to-br from-[#0a0a0a] via-[#0f0f0f] to-[#0a0a0a]">
      {children}
    </div>
  );
}
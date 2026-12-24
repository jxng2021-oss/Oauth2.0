import type { NextConfig } from "next";

// Docs live in their own app (apps/docs). Old console /docs links redirect there.
const DOCS_URL = (process.env.NEXT_PUBLIC_DOCS_URL ?? "http://localhost:3004").replace(/\/+$/, "");

const nextConfig: NextConfig = {
    async redirects() {
        return [
            { source: "/docs", destination: DOCS_URL, permanent: false },
            { source: "/docs/express", destination: `${DOCS_URL}/quickstart`, permanent: false },
            { source: "/docs/how-it-works", destination: `${DOCS_URL}/concepts/sign-in-flow`, permanent: false },
            { source: "/docs/:path*", destination: `${DOCS_URL}/:path*`, permanent: false },
        ];
    },
};

export default nextConfig;

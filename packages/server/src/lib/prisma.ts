import { PrismaClient } from "../generated/prisma/client.js";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const globalForPrisma = globalThis as unknown as {
    prisma: PrismaClient | undefined;
};

// pg's ConnectionParameters re-parses `sslmode` out of the connection string and
// merges it OVER any explicit `ssl` option passed alongside `connectionString`
// (see pg/lib/connection-parameters.js), so a bare `ssl: {...}` override is silently
// ignored. The DB's cert chain is self-signed, and newer pg-connection-string
// versions treat sslmode=require as strict verify-full, which rejects it — so instead
// rewrite the query param itself to sslmode=no-verify, which pg maps directly to
// `rejectUnauthorized: false`.
function resolveConnectionString(): string | undefined {
    const url = process.env.DATABASE_URL;
    if (!url || process.env.NODE_ENV !== "production") return url;

    const parsed = new URL(url);
    parsed.searchParams.set("sslmode", "no-verify");
    return parsed.toString();
}

const pool = new Pool({
    connectionString: resolveConnectionString(),
});

// Create adapter
const adapter = new PrismaPg(pool);

// Create PrismaClient with adapter
const createPrismaClient = () => {
    return new PrismaClient({
        adapter,
        log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
    });
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
    globalForPrisma.prisma = prisma;
}

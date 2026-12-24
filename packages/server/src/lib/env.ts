import "dotenv/config";
import { z } from "zod";

const envSchema = z
    .object({
        // Server
        NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
        PORT: z.coerce.number().default(4000),
        // Requests per minute any one IP may make across the whole API (on top of the stricter
        // per-route limits).
        RATE_LIMIT_GLOBAL_PER_MINUTE: z.coerce.number().int().positive().default(300),

        // Database
        DATABASE_URL: z.string().min(1),

        // Redis
        REDIS_HOST: z.string().default("localhost"),
        REDIS_PORT: z.coerce.number().default(6379),
        REDIS_PASSWORD: z.string().optional(),

        // JWT
        JWT_ACCESS_TOKEN_EXPIRY: z.string().default("15m"),
        JWT_REFRESH_TOKEN_EXPIRY: z.string().default("7d"),

        // Session
        SESSION_SECRET: z.string().min(32),

        // App URLs
        AUTH_SERVER_URL: z.string().url().default("http://localhost:4000"),
        ACCOUNTS_URL: z.string().url().default("http://localhost:3000"),
        CONSOLE_URL: z.string().url().default("http://localhost:3001"),
        OAUTH_URL: z.string().url().default("http://localhost:3002"),
        ADMIN_URL: z.string().url().default("http://localhost:3003"),

        // Google OAuth ("Sign in with Google")
        GOOGLE_CLIENT_ID: z.string().optional(),
        GOOGLE_CLIENT_SECRET: z.string().optional(),
        GOOGLE_REDIRECT_URI: z.string().url().optional(),

        // GitHub OAuth ("Sign in with GitHub")
        GITHUB_CLIENT_ID: z.string().optional(),
        GITHUB_CLIENT_SECRET: z.string().optional(),
        GITHUB_REDIRECT_URI: z.string().url().optional(),

        // Encrypts dev clients' own social-provider credentials (their Google/GitHub OAuth app
        // client secrets) at rest — reversible, since the token exchange needs the plaintext back.
        PROVIDER_CREDENTIALS_ENCRYPTION_KEY: z.string().min(32).optional(),

        // WebAuthn/passkeys for AuthCore's own dashboard login (accounts + console). RP ID must be
        // a domain shared by every origin that registers/uses a credential — defaults to the auth
        // server's own hostname if unset, which works for local dev where everything is "localhost".
        PASSKEY_RP_ID: z.string().optional(),
        PASSKEY_RP_NAME: z.string().default("AuthCore"),

        SMTP_HOST: z.string().default("localhost"),
        SMTP_PORT: z.coerce.number().default(1025),
        SMTP_USER: z.string().default(""),
        SMTP_PASS: z.string().default(""),
        SMTP_FROM: z.string().default("noreply@authcore.com"),
        // Verify the SMTP server's TLS certificate (default). Emails carry password-reset and
        // verification tokens, so an unverified connection would let anyone on the network path read
        // them. Set to "false" only for a local mail server with a self-signed certificate.
        SMTP_TLS_REJECT_UNAUTHORIZED: z.enum(["true", "false"]).default("true"),
        // Bearer token a Prometheus scraper presents for GET /metrics/prometheus. Unset = that
        // endpoint is disabled (404). Generate with: openssl rand -hex 32
        METRICS_TOKEN: z.string().min(32).optional(),

        // "smtp" sends real email via the SMTP_* settings above. "console" (local dev only) prints
        // each email — including verification codes — to the server log instead of sending it.
        EMAIL_MODE: z.enum(["smtp", "console"]).default("smtp"),
    })
    .refine((e) => !(e.NODE_ENV === "production" && e.EMAIL_MODE === "console"), {
        message: "EMAIL_MODE=console is not allowed in production (it would log verification codes)",
        path: ["EMAIL_MODE"],
    });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    console.error("Invalid environment variables:");
    console.error(parsed.error.flatten().fieldErrors);
    process.exit(1);
}

export const env = parsed.data;

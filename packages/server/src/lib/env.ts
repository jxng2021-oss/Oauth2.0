import 'dotenv/config';
import { z } from "zod";

const envSchema = z.object({
    // Server
    NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),
    PORT: z.coerce.number().default(4000),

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

    SMTP_HOST: z.string().default("localhost"),
    SMTP_PORT: z.coerce.number().default(1025),
    SMTP_USER: z.string().default(""),
    SMTP_PASS: z.string().default(""),
    SMTP_FROM: z.string().default("noreply@authcore.com"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
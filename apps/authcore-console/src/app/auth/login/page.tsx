"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2, Terminal } from "lucide-react"
import { ConsoleLogo } from "@/components/console-logo"
import { useAuth } from "@/hooks/use-auth"
import axios from "axios"

export default function ConsoleLoginPage() {

    const router = useRouter();
    const { login } = useAuth();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();
        setLoading(true);
        setError("");

        try {

            const result = await login(email, password);

            if (result.mfaRequired) {
                router.push(`/auth/mfa?userId=${result.userId}`);
            } else {
                router.push("/");
            }
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Login failed");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    };

    return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ position: "relative", zIndex: 1 }}
    >
      <div className="w-full max-w-sm fade-up">
        {/* Header */}
        <div className="flex justify-center mb-8">
          <ConsoleLogo size="md" />
        </div>

        {/* Card */}
        <div className="card p-7">
          <div className="mb-6">
            <h1
              className="text-base font-semibold mb-1"
              style={{ color: "var(--text-primary)" }}
            >
              Sign in to Console
            </h1>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Manage your OAuth clients and API credentials
            </p>
          </div>

          {error && <div className="error-msg mb-4">{error}</div>}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label
                className="block text-xs font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                Email
              </label>
              <input
                type="email"
                className="input-base"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium mb-1.5"
                style={{ color: "var(--text-secondary)" }}
              >
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  className="input-base pr-9"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            <div className="pt-1">
              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading && <Loader2 size={13} className="animate-spin" />}
                {loading ? "Signing in..." : "Sign in"}
              </button>
            </div>
          </form>
        </div>

        <p className="text-center text-xs mt-4" style={{ color: "var(--text-tertiary)" }}>
          Don&apos;t have an account?{" "}
          <Link href="/auth/signup" style={{ color: "var(--accent)" }}>
            Sign up
          </Link>
          {" · "}
          <a
            href={process.env.NEXT_PUBLIC_ACCOUNTS_URL}
            style={{ color: "var(--text-tertiary)" }}
          >
            Back to AuthCore
          </a>
        </p>
      </div>
    </div>
  );
}
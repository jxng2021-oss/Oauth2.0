"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Eye, EyeOff, Loader2, Fingerprint } from "lucide-react"
import { ConsoleLogo } from "@/components/console-logo"
import { GoogleIcon } from "@/components/google-icon"
import { GitHubIcon } from "@/components/github-icon"
import { useAuth } from "@/hooks/use-auth"
import axios from "axios"
import { API_BASE_URL } from "@/lib/api-url";
import { getHasPasskeyHint } from "@/lib/passkey";

export default function ConsoleLoginPage() {

    const router = useRouter();
    const { login, loginWithPasskey, refreshUser } = useAuth();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [passkeyLoading, setPasskeyLoading] = useState(false);
    const [error, setError] = useState("");

    // Usernameless login has no account context to ask the server "does this user have a
    // passkey" — this browser-local hint (set when a passkey is added/removed in Settings)
    // is the only signal available pre-auth. Read in an effect, not at initial render, so
    // SSR/hydration always starts from the same (hidden) state.
    const [showPasskeyLogin, setShowPasskeyLogin] = useState(false);
    useEffect(() => {
        setShowPasskeyLogin(getHasPasskeyHint());
    }, []);

    // MFA state
    const [mfaRequired, setMfaRequired] = useState(false);
    const [mfaHasPasskey, setMfaHasPasskey] = useState(false);
    const [useTotpFallback, setUseTotpFallback] = useState(false);
    const [userId, setUserId] = useState("");
    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    const inputRefs = Array.from({ length: 6 }, () => 
        // es-lint-disable-next-line react-hooks/rules-of-hooks
        useState<HTMLInputElement | null>(null)
    );

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();
        setLoading(true);
        setError("");

        try {

            const result = await login(email, password);

            if (result.mfaRequired) {
                setMfaRequired(true);
                setMfaHasPasskey(!!result.hasPasskey);
                setUserId(result.userId ?? "");
            } else {
                router.push(result.user?.onboardingCompletedAt ? "/overview" : "/onboarding");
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

    // A registered passkey overrides the TOTP step entirely — this runs instead of digit entry
    // when one exists, after the user has already entered their password.
    const handlePasskeyMfaStep = async () => {
        setPasskeyLoading(true);
        setError("");

        try {
            const loggedInUser = await loginWithPasskey();
            router.push(loggedInUser?.onboardingCompletedAt ? "/overview" : "/onboarding");
        } catch (err: unknown) {
            if (axios.isAxiosError(err) && err.response?.status !== undefined) {
                setError(err.response?.data?.message ?? "Passkey sign-in failed");
            }
        } finally {
            setPasskeyLoading(false);
        }
    };

    // Standalone passwordless sign-in (not the MFA step above) — same usernameless flow,
    // triggered straight from the main login screen.
    const handlePasskeyLogin = async () => {
        setPasskeyLoading(true);
        setError("");

        try {
            const loggedInUser = await loginWithPasskey();
            router.push(loggedInUser?.onboardingCompletedAt ? "/overview" : "/onboarding");
        } catch (err: unknown) {
            // Silent on non-Axios errors (e.g. WebAuthn NotAllowedError) — same as the MFA
            // passkey step above, since that's almost always just the user cancelling the
            // native picker, not a real failure worth surfacing.
            if (axios.isAxiosError(err) && err.response?.status !== undefined) {
                setError(err.response?.data?.message ?? "Passkey sign-in failed");
            }
        } finally {
            setPasskeyLoading(false);
        }
    };

    const handleMfaDigit = (index: number, value: string) => {

        if (!/^\d*$/.test(value)) return;
        
        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);

        setDigits(newDigits);

        if (value && index < 5) {
            inputRefs[index + 1]?.[0]?.focus();
        }

        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) submitMfa(code);
        }
    };

    const submitMfa = async (code: string) => {

        setLoading(true);
        setError("");

        try {

            await axios.post(
                `${API_BASE_URL}/users/verify-mfa`,
                { userId, totpCode: code },
                { withCredentials: true }
            );

            const refreshed = await refreshUser(true);
            router.push(refreshed?.onboardingCompletedAt ? "/overview" : "/onboarding");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Invalid code.");
            }
            setDigits(["", "", "", "", "", ""]);
        } finally {
            setLoading(false);
        }
    };

    if (mfaRequired && mfaHasPasskey && !useTotpFallback) {
        return (
        <div
            className="min-h-screen flex items-center justify-center p-4"
            style={{ zIndex: 1, position: "relative" }}
        >
            <div className="w-full max-w-sm animate-fade-up">
            <div className="glass-card p-8">
                <div className="flex justify-center mb-6">
                <ConsoleLogo size="md" />
                </div>
                <div className="text-center mb-6">
                <h1
                    className="text-lg font-semibold mb-1"
                    style={{ color: "var(--text-primary)" }}
                >
                    Use your passkey
                </h1>
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    Your passkey replaces the 6-digit code for this account
                </p>
                </div>
                {error && <div className="error-msg mb-4">{error}</div>}
                <button
                onClick={handlePasskeyMfaStep}
                disabled={passkeyLoading}
                className="btn-primary w-full flex items-center justify-center gap-2"
                >
                {passkeyLoading ? <Loader2 size={14} className="animate-spin" /> : <Fingerprint size={14} />}
                Continue with passkey
                </button>
                <button
                onClick={() => { setUseTotpFallback(true); setError(""); }}
                className="w-full text-center text-xs mt-4"
                style={{ color: "var(--text-tertiary)" }}
                >
                Use a 6-digit code instead
                </button>
            </div>
            </div>
        </div>
        );
    }

    if (mfaRequired) {
        return (
        <div
            className="min-h-screen flex items-center justify-center p-4"
            style={{ zIndex: 1, position: "relative" }}
        >
            <div className="w-full max-w-sm animate-fade-up">
            <div className="glass-card p-8">
                <div className="flex justify-center mb-6">
                <ConsoleLogo size="md" />
                </div>
                <div className="text-center mb-6">
                <h1
                    className="text-lg font-semibold mb-1"
                    style={{ color: "var(--text-primary)" }}
                >
                    Two-factor authentication
                </h1>
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    Enter the code from your authenticator app
                </p>
                </div>
                {error && <div className="error-msg mb-4">{error}</div>}
                <div className="flex gap-2 justify-center mb-6">
                {digits.map((digit, i) => (
                    <input
                    key={i}
                    ref={(el) => { inputRefs[i]![1](el); }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleMfaDigit(i, e.target.value)}
                    disabled={loading}
                    className="w-11 h-12 text-center text-lg font-semibold rounded-xl transition-all"
                    style={{
                        background: "var(--color-canvas)",
                        border: `1px solid ${digit ? "var(--color-ink)" : "var(--color-hairline)"}`,
                        color: "var(--text-primary)",
                        outline: "none",
                    }}
                    />
                ))}
                </div>
                <button
                onClick={() => submitMfa(digits.join(""))}
                className="btn-primary flex items-center justify-center gap-2"
                disabled={loading || digits.join("").length !== 6}
                >
                {loading && <Loader2 size={14} className="animate-spin" />}
                Verify
                </button>
            </div>
            </div>
        </div>
        );
    }



    return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{ position: "relative", zIndex: 1 }}
    >
      <Link
        href="/"
        className="flex items-center gap-1.5 text-xs font-medium"
        style={{ position: "absolute", top: 20, left: 20, color: "var(--text-secondary)" }}
      >
        <ArrowLeft size={14} />
        Back to home
      </Link>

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

          <div className="space-y-2 mb-4">
            <a
              href={`${API_BASE_URL}/users/auth/google?app=console`}
              className="btn-secondary w-full flex items-center justify-center gap-2"
            >
              <GoogleIcon size={15} />
              Sign in with Google
            </a>
            <a
              href={`${API_BASE_URL}/users/auth/github?app=console`}
              className="btn-secondary w-full flex items-center justify-center gap-2"
            >
              <GitHubIcon size={15} />
              Sign in with GitHub
            </a>
            {showPasskeyLogin && (
              <button
                type="button"
                onClick={handlePasskeyLogin}
                disabled={passkeyLoading}
                className="btn-secondary w-full flex items-center justify-center gap-2"
              >
                {passkeyLoading ? <Loader2 size={15} className="animate-spin" /> : <Fingerprint size={15} />}
                Sign in with Passkey
              </button>
            )}
          </div>

          <div className="flex items-center gap-3 mb-4">
            <div style={{ flex: 1, height: 1, background: "var(--color-hairline)" }} />
            <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>or</span>
            <div style={{ flex: 1, height: 1, background: "var(--color-hairline)" }} />
          </div>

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

          <p className="text-center text-xs mt-5" style={{ color: "var(--text-tertiary)" }}>
            Don&apos;t have an account?{" "}
            <Link href="/auth/signup" style={{ color: "var(--text-primary)", fontWeight: 500 }}>
              Sign up
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
"use client"

import { useState, useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2, Check, X, Shield, AlertCircle } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"
import { API_BASE_URL } from "@/lib/api-url";

interface PasswordValidation {
    length: boolean;
    noSequences: boolean;
    noPatterns: boolean;
    noUserInfo: boolean;
    entropy: boolean;
    notPwned: boolean;
}

export default function SignupPage() {

    const router = useRouter();
    const { login } = useAuth();
    // Unlike axios's bare default export, this instance already carries withCredentials and the
    // CSRF double-submit header (see hooks/use-api.ts) — using the bare import here was silently
    // sending requests with no x-csrf-token header at all, rejected as csrf_token_mismatch.
    const api = useApi();

    const [form, setForm] = useState({
        email: "",
        username: "",
        password: "",
        givenName: "",
        familyName: "",
    });

    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [passwordFocused, setPasswordFocused] = useState(false);

    // Signup is two steps: submitting the form only emails a 6-digit code — the account
    // isn't created until that code is confirmed below.
    const [step, setStep] = useState<"form" | "code">("form");
    const [digits, setDigits] = useState(["", "", "", "", "", ""]);
    const [resending, setResending] = useState(false);
    const codeRefs = useRef<(HTMLInputElement | null)[]>([]);
    const [passwordValidation, setPasswordValidation] = useState<PasswordValidation>({
        length: false,
        noSequences: false,
        noPatterns: false,
        noUserInfo: false,
        entropy: false,
        notPwned: false,
    });

    // Real-time password validation
    useEffect(() => {
        if (!form.password) {
            setPasswordValidation({
                length: false,
                noSequences: false,
                noPatterns: false,
                noUserInfo: false,
                entropy: false,
                notPwned: false,
            });
            return;
        }

        const password = form.password;
        const lowerPass = password.toLowerCase();

        // Length check (min 10 characters)
        const length = password.length >= 10;

        // Sequences check (no "abc", "123", "aaaa")
        let hasSequences = false;
        if (/(.)\1{3,}/.test(password)) hasSequences = true;
        for (let i = 0; i < password.length - 2; i++) {
            const c1 = password.charCodeAt(i);
            const c2 = password.charCodeAt(i + 1);
            const c3 = password.charCodeAt(i + 2);
            if ((c2 === c1 + 1 && c3 === c2 + 1) || (c2 === c1 - 1 && c3 === c2 - 1)) {
                hasSequences = true;
                break;
            }
        }
        const noSequences = !hasSequences;

        // Patterns check (no common words)
        const bannedWords = ['password', 'welcome', 'qwerty', 'admin', 'authcore', '123456'];
        const hasBanned = bannedWords.some(word => lowerPass.includes(word));
        const hasUserInfo = [form.email, form.username, form.givenName, form.familyName]
            .filter(Boolean)
            .some(input => input && lowerPass.includes(input.toLowerCase()));
        const noPatterns = !hasBanned && !hasUserInfo;

        // Entropy check (variety of characters)
        let poolSize = 0;
        if (/[a-z]/.test(password)) poolSize += 26;
        if (/[A-Z]/.test(password)) poolSize += 26;
        if (/[0-9]/.test(password)) poolSize += 10;
        if (/[^A-Za-z0-9]/.test(password)) poolSize += 33;
        const entropy = password.length * Math.log2(poolSize);
        const entropyValid = entropy >= 60;

        // No user info in password (already checked in patterns)
        const noUserInfoValid = !hasUserInfo;

        // Note: Pwned check is done server-side, we can't do it client-side
        // So we'll assume it's valid until server says otherwise
        const notPwned = true;

        setPasswordValidation({
            length,
            noSequences,
            noPatterns,
            noUserInfo: noUserInfoValid,
            entropy: entropyValid,
            notPwned,
        });
    }, [form.password, form.email, form.username, form.givenName, form.familyName]);

    const isPasswordValid = Object.values(passwordValidation).every(v => v === true);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

        if (!isPasswordValid && form.password) {
            setError("Please choose a stronger password that meets all requirements.");
            setLoading(false);
            return;
        }

        try {
            await api.post(
                `${API_BASE_URL}/users/signup/start`,
                form
            );

            setStep("code");
            setTimeout(() => codeRefs.current[0]?.focus(), 0);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Registration failed.");
            } else {
                setError("Something went wrong.");
            }
        } finally {
            setLoading(false);
        }
    };

    const handleVerify = async (code: string) => {

        setLoading(true);
        setError("");

        try {
            await api.post(
                `${API_BASE_URL}/users/signup/verify`,
                { email: form.email, code }
            );

            await login(form.email, form.password);
            router.push("/dashboard");
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Invalid code. Try again");
            } else {
                setError("Something went wrong.");
            }
            setDigits(["", "", "", "", "", ""]);
            codeRefs.current[0]?.focus();
        } finally {
            setLoading(false);
        }
    };

    const handleDigitChange = (index: number, value: string) => {

        if (!/^\d*$/.test(value)) return;

        const newDigits = [...digits];
        newDigits[index] = value.slice(-1);
        setDigits(newDigits);

        if (value && index < 5) {
            codeRefs.current[index + 1]?.focus();
        }

        if (value && index === 5) {
            const code = [...newDigits.slice(0, 5), value.slice(-1)].join("");
            if (code.length === 6) handleVerify(code);
        }
    };

    const handleDigitKeyDown = (index: number, e: React.KeyboardEvent) => {
        if (e.key === "Backspace" && !digits[index] && index > 0) {
            codeRefs.current[index - 1]?.focus();
        }
    };

    const handleDigitPaste = (e: React.ClipboardEvent) => {
        const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
        if (pasted.length === 6) {
            setDigits(pasted.split(""));
            handleVerify(pasted);
        }
    };

    const handleResend = async () => {

        setResending(true);
        setError("");

        try {
            await api.post(
                `${API_BASE_URL}/users/signup/resend`,
                { email: form.email }
            );
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to resend code.");
            }
        } finally {
            setResending(false);
        }
    };

    const ValidationItem = ({ valid, text }: { valid: boolean; text: string }) => (
        <div className="flex items-center gap-2">
            {valid ? (
                <Check size={12} className="text-green-500" />
            ) : (
                <X size={12} className="text-red-500" />
            )}
            <span className="text-xs" style={{ color: valid ? "var(--color-success)" : "var(--text-tertiary)" }}>
                {text}
            </span>
        </div>
    );

    if (step === "code") {
        return (
            <div
                className="min-h-screen flex items-center justify-center p-4"
                style={{ zIndex: 1, position: "relative" }}
            >
                <div className="w-full max-w-sm animate-fade-up">
                    <div className="glass-card p-8">
                        <div className="flex justify-center mb-6">
                            <AuthCoreLogo size="md" />
                        </div>
                        <div className="text-center mb-6">
                            <h1
                                className="text-lg font-semibold mb-1"
                                style={{ color: "var(--text-primary)" }}
                            >
                                Verify your email
                            </h1>
                            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                                Enter the 6-digit code we sent to <strong>{form.email}</strong>
                            </p>
                        </div>

                        {error && <div className="error-msg mb-4">{error}</div>}

                        <div className="flex gap-2 justify-center mb-6" onPaste={handleDigitPaste}>
                            {digits.map((digit, i) => (
                                <input
                                    key={i}
                                    ref={(el) => { codeRefs.current[i] = el; }}
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={1}
                                    value={digit}
                                    onChange={(e) => handleDigitChange(i, e.target.value)}
                                    onKeyDown={(e) => handleDigitKeyDown(i, e)}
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
                            onClick={() => handleVerify(digits.join(""))}
                            className="btn-primary flex items-center justify-center gap-2 w-full mb-3"
                            disabled={loading || digits.join("").length !== 6}
                        >
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            {loading ? "Verifying..." : "Verify & create account"}
                        </button>

                        <div className="flex items-center justify-between text-xs">
                            <button
                                type="button"
                                onClick={() => { setStep("form"); setDigits(["", "", "", "", "", ""]); setError(""); }}
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Use a different email
                            </button>
                            <button
                                type="button"
                                onClick={handleResend}
                                disabled={resending}
                                style={{ color: "var(--accent)" }}
                            >
                                {resending ? "Resending..." : "Resend code"}
                            </button>
                        </div>
                    </div>
                    <p
                        className="text-center text-xs mt-4"
                        style={{ color: "var(--text-tertiary)" }}
                    >
                        AuthCore · Secure identity platform
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div
            className="min-h-screen flex items-center justify-center p-4"
            style={{ zIndex: 1, position: "relative" }}
        >
            <div className="w-full max-w-md animate-fade-up">
                <div className="glass-card p-8">
                    <div className="flex justify-center mb-6">
                        <AuthCoreLogo size="md" />
                    </div>
                    <div className="text-center mb-6">
                        <h1
                            className="text-xl font-semibold mb-1"
                            style={{ color: "var(--text-primary)" }}
                        >
                            Create your account
                        </h1>
                        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                            Join AuthCore to manage your identity
                        </p>
                    </div>
                    
                    {error && <div className="error-msg mb-4">{error}</div>}
                    
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label
                                    className="block text-xs font-medium mb-1.5"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    First name
                                </label>
                                <input
                                    type="text"
                                    name="givenName"
                                    className="input-base"
                                    placeholder="Alex"
                                    value={form.givenName}
                                    onChange={handleChange}
                                />
                            </div>
                            <div>
                                <label
                                    className="block text-xs font-medium mb-1.5"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    Last name
                                </label>
                                <input
                                    type="text"
                                    name="familyName"
                                    className="input-base"
                                    placeholder="Chen"
                                    value={form.familyName}
                                    onChange={handleChange}
                                />
                            </div>
                        </div>
                        
                        <div>
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Username
                            </label>
                            <input
                                type="text"
                                name="username"
                                className="input-base"
                                placeholder="alexchen"
                                value={form.username}
                                onChange={handleChange}
                                required
                            />
                        </div>
                        
                        <div>
                            <label
                                className="block text-xs font-medium mb-1.5"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Email
                            </label>
                            <input
                                type="email"
                                name="email"
                                className="input-base"
                                placeholder="you@example.com"
                                value={form.email}
                                onChange={handleChange}
                                required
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
                                    name="password"
                                    className={`input-base pr-10 ${passwordFocused ? "ring-2 ring-[var(--color-ink)]/15" : ""}`}
                                    placeholder="Create a strong password"
                                    value={form.password}
                                    onChange={handleChange}
                                    onFocus={() => setPasswordFocused(true)}
                                    onBlur={() => setPasswordFocused(false)}
                                    required
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword(!showPassword)}
                                    className="absolute right-3 top-1/2 -translate-y-1/2"
                                    style={{ color: "var(--text-tertiary)" }}
                                >
                                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                                </button>
                            </div>
                            
                            {/* Password Requirements Panel */}
                            {(passwordFocused || form.password) && (
                                <div 
                                    className="mt-3 p-3 rounded-lg space-y-1.5 animate-fade-up"
                                    style={{
                                        background: "var(--color-surface-soft)",
                                        border: "1px solid var(--color-hairline)",
                                    }}
                                >
                                    <p className="text-xs font-medium mb-2" style={{ color: "var(--text-secondary)" }}>
                                        Password requirements:
                                    </p>
                                    <ValidationItem valid={passwordValidation.length} text="At least 10 characters" />
                                    <ValidationItem valid={passwordValidation.noSequences} text="No sequential characters (abc, 123, aaaa)" />
                                    <ValidationItem valid={passwordValidation.noPatterns} text="No common words or personal information" />
                                    <ValidationItem valid={passwordValidation.entropy} text="Mix of uppercase, lowercase, numbers, and symbols" />
                                    
                                    {passwordValidation.length && passwordValidation.noSequences && passwordValidation.noPatterns && passwordValidation.entropy ? (
                                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-[var(--color-hairline)]">
                                            <Shield size={12} className="text-green-500" />
                                            <span className="text-xs text-green-500">Strong password!</span>
                                        </div>
                                    ) : form.password && (
                                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-[var(--color-hairline)]">
                                            <AlertCircle size={12} style={{ color: "var(--color-error)" }} />
                                            <span className="text-xs" style={{ color: "var(--color-error)" }}>
                                                Please meet all requirements above
                                            </span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        
                        <div className="pt-1">
                            <button
                                type="submit"
                                className="btn-primary flex items-center justify-center gap-2 w-full"
                                disabled={!!(loading || (form.password && !isPasswordValid))}
                            >
                                {loading && <Loader2 size={14} className="animate-spin" />}
                                {loading ? "Creating account..." : "Create account"}
                            </button>
                        </div>
                    </form>
                    
                    <div className="divider my-5">already have an account?</div>
                    <Link
                        href="/auth/login"
                        className="btn-ghost w-full block text-center"
                    >
                        Sign in instead
                    </Link>
                </div>
                <p
                    className="text-center text-xs mt-4"
                    style={{ color: "var(--text-tertiary)" }}
                >
                    AuthCore · Secure identity platform
                </p>
            </div>
        </div>
    );
}
"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2, Check, X, Shield, AlertCircle } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import { useAuth } from "@/hooks/use-auth"
import axios from "axios"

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
            await axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/users/register`,
                form
            );

            await login(form.email, form.password);
            router.push("/dashboard");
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

    const ValidationItem = ({ valid, text }: { valid: boolean; text: string }) => (
        <div className="flex items-center gap-2">
            {valid ? (
                <Check size={12} className="text-green-500" />
            ) : (
                <X size={12} className="text-red-500" />
            )}
            <span className="text-xs" style={{ color: valid ? "#34d399" : "rgba(255,255,255,0.5)" }}>
                {text}
            </span>
        </div>
    );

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
                                    className={`input-base pr-10 ${passwordFocused ? "ring-2 ring-indigo-500/50" : ""}`}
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
                                        background: "rgba(0,0,0,0.3)",
                                        border: "1px solid rgba(255,255,255,0.06)",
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
                                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-white/10">
                                            <Shield size={12} className="text-green-500" />
                                            <span className="text-xs text-green-500">Strong password!</span>
                                        </div>
                                    ) : form.password && (
                                        <div className="flex items-center gap-2 mt-2 pt-2 border-t border-white/10">
                                            <AlertCircle size={12} style={{ color: "#f87171" }} />
                                            <span className="text-xs" style={{ color: "#f87171" }}>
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
"use client"

import { useState, Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2, CheckCircle } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import axios from "axios"

function OAuthSignupForm() {

    const searchParams = useSearchParams();
    const router = useRouter();

    const sessionId = searchParams.get("session_id") ?? "";
    const clientName = searchParams.get("client_name") ?? "An application";
    const scope = searchParams.get("scope") ?? "";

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
    const [success, setSuccess] = useState(false);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");


        try {

            // Register
            await axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/users/register`,
                form
            );

            // Show success message
            setSuccess(true);

            // Redirect to login page after 2 seconds
            setTimeout(() => {
                router.push(`/oauth/login?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}&registered=true`);
            }, 2000);
   
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Registration failed");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    };

    if (success) {
        return (
            <div className="w-full max-w-md animate-fade-up">
                <div className="glass-card p-8 text-center">
                    <div className="flex justify-center mb-6">
                        <div className="w-16 h-16 rounded-full bg-green-500/10 flex items-center justify-center">
                            <CheckCircle size={32} className="text-green-500" />
                        </div>
                    </div>
                    
                    <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>
                        Account created!
                    </h1>
                    
                    <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>
                        Your account has been successfully created.
                        Redirecting you to the login page...
                    </p>
                    
                    <div className="flex justify-center">
                        <Loader2 size={24} className="animate-spin" style={{ color: "var(--accent)" }} />
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="w-full max-w-120 animate-fade-up">
        <div className="glass-card p-8">
            <div className="flex justify-center mb-6">
            <AuthCoreLogo size="md" />
            </div>

            <div className="text-center mb-6">
            <h1
                className="text-lg font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                Create your account
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                To continue to{" "}
                <span
                className="font-medium"
                style={{ color: "var(--text-primary)" }}
                >
                {clientName}
                </span>
            </p>
            </div>

            {error && <div className="error-msg mb-4">{error}</div>}

            <form onSubmit={handleSubmit} className="space-y-3">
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
                    autoFocus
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
                    className="input-base pr-10"
                    placeholder="Min. 8 characters"
                    value={form.password}
                    onChange={handleChange}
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
            </div>

            <div className="pt-1">
                <button
                type="submit"
                className="btn-primary flex items-center justify-center gap-2"
                disabled={loading}
                >
                {loading && <Loader2 size={14} className="animate-spin" />}
                {loading ? "Creating account..." : "Create account"}
                </button>
            </div>
            </form>

            <div className="divider my-5">already have an account?</div>

            <Link
            href={`/oauth/login?session_id=${sessionId}&client_name=${encodeURIComponent(clientName)}&scope=${encodeURIComponent(scope)}`}
            className="btn-ghost w-full block text-center"
            >
            Sign in instead
            </Link>
        </div>

        <p
            className="text-center text-xs mt-4"
            style={{ color: "var(--text-tertiary)" }}
        >
            Secured by AuthCore · Your credentials are never shared
        </p>
        </div>
    );
}

export default function OAuthSignupPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center p-4">
                <Loader2 size={32} className="animate-spin text-indigo-500" />
            </div>
        }>
            <OAuthSignupForm />
        </Suspense>
    );
}
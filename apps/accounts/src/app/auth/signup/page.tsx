"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2 } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import { useAuth } from "@/hooks/use-auth"
import axios from "axios"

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

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError("");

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
                Create your account
                </h1>
                <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Join AuthCore to manage your identity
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
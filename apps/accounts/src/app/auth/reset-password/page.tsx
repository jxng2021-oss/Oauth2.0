"use client"

import { useState, useEffect, Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import Link from "next/link"
import { Eye, EyeOff, Loader2, CheckCircle, XCircle } from "lucide-react"
import { AuthCoreLogo } from "@/components/authcore-logo"
import axios from "axios"

function ResetPasswordForm() {

    const searchParams = useSearchParams();
    const router = useRouter();
    const token = searchParams.get("token");

    const [password, setPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);

    useEffect(() => {
        if (!token) {
            setError("Invalid or missing reset token");
        }
    }, [token]);

    const handleSubmit = async (e: React.FormEvent) => {

        e.preventDefault();

        if (password !== confirmPassword) {
            setError("Passwords do not match");
            return;
        }

         if (password.length < 8) {
            setError("Password must be at least 8 characters");
            return;
        }
        
        setLoading(true);
        setError("");

        try {

            await axios.post(
                `${process.env.NEXT_PUBLIC_API_URL}/users/reset-password`,
                { token, newPassword: password }
            );
            setSuccess(true);
            setTimeout(() => {
                router.push("/auth/login?reset=true");
            }, 3000);
        } catch (err: any) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to reset password");
            } else {
                setError("Something went wrong");
            }
        } finally {
            setLoading(false);
        }
    }

    if (!token && !success) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="glass-card p-8 max-w-md w-full text-center">
                    <XCircle size={40} className="mx-auto mb-4 text-red-500" />
                    <h1 className="text-xl font-semibold mb-2">Invalid Reset Link</h1>
                    <p className="text-sm text-gray-400 mb-6">
                        This password reset link is invalid or has expired.
                    </p>
                    <Link href="/auth/forgot-password" className="text-indigo-400 hover:underline">
                        Request a new reset link →
                    </Link>
                </div>
            </div>
        );
    }

    if (success) {
        return (
            <div className="min-h-screen flex items-center justify-center p-4">
                <div className="glass-card p-8 max-w-md w-full text-center animate-fade-up">
                    <CheckCircle size={48} className="mx-auto mb-4 text-green-500" />
                    <h1 className="text-xl font-semibold mb-2">Password Reset!</h1>
                    <p className="text-sm text-gray-400 mb-6">
                        Your password has been successfully reset.
                    </p>
                    <Link
                        href="/auth/login?reset=true"
                        className="inline-flex items-center gap-2 px-6 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition"
                    >
                        Sign in with new password
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="glass-card p-8 max-w-md w-full animate-fade-up">
                <div className="flex justify-center mb-6">
                    <AuthCoreLogo size="md" />
                </div>

                <div className="text-center mb-6">
                    <h1 className="text-xl font-semibold mb-2">Create new password</h1>
                    <p className="text-sm text-gray-400">
                        Enter your new password below.
                    </p>
                </div>

                {error && (
                    <div className="error-msg mb-4">{error}</div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                    <div>
                        <label className="block text-xs font-medium mb-1.5 text-gray-300">
                            New password
                        </label>
                        <div className="relative">
                            <input
                                type={showPassword ? "text" : "password"}
                                className="input-base pr-10"
                                placeholder="••••••••"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                required
                                minLength={8}
                                autoFocus
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500"
                            >
                                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5 text-gray-300">
                            Confirm new password
                        </label>
                        <div className="relative">
                            <input
                                type={showPassword ? "text" : "password"}
                                className="input-base pr-10"
                                placeholder="••••••••"
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={loading}
                        className="btn-primary flex items-center justify-center gap-2 w-full"
                    >
                        {loading && <Loader2 size={16} className="animate-spin" />}
                        {loading ? "Resetting..." : "Reset password"}
                    </button>
                </form>

                <div className="mt-6 text-center">
                    <Link
                        href="/auth/login"
                        className="text-sm text-gray-400 hover:text-gray-300"
                    >
                        ← Back to sign in
                    </Link>
                </div>
            </div>
        </div>
    );
}

export default function ResetPasswordPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center p-4">
                <Loader2 size={32} className="animate-spin text-indigo-500" />
            </div>
        }>
            <ResetPasswordForm />
        </Suspense>
    );
}
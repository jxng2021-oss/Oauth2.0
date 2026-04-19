// apps/accounts/src/app/verify-email/page.tsx
"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle, XCircle, Loader2 } from "lucide-react";

function VerifyEmailContent() {
    const searchParams = useSearchParams();
    const token = searchParams.get("token");
    
    const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
    const [message, setMessage] = useState("");

    useEffect(() => {
        if (!token) {
            setStatus("error");
            setMessage("No verification token provided");
            return;
        }

        const verify = async () => {
            try {
                const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/users/verify-email?token=${token}`, {
                    credentials: 'include',
                });
                
                const data = await res.json();
                
                if (data.success) {
                    setStatus("success");
                    setMessage(data.message);
                } else {
                    setStatus("error");
                    setMessage(data.message || "Verification failed");
                }
            } catch (error) {
                setStatus("error");
                setMessage("Something went wrong");
            }
        };

        verify();
    }, [token]);

    return (
        <div className="min-h-screen flex items-center justify-center p-4">
            <div className="glass-card p-8 max-w-md w-full text-center">
                {status === "loading" && (
                    <>
                        <Loader2 size={40} className="animate-spin mx-auto mb-4" style={{ color: "var(--accent)" }} />
                        <h1 className="text-xl font-semibold mb-2">Verifying your email...</h1>
                        <p className="text-sm text-gray-400">Please wait while we verify your email address.</p>
                    </>
                )}
                
                {status === "success" && (
                    <>
                        <CheckCircle size={40} className="mx-auto mb-4" style={{ color: "#34d399" }} />
                        <h1 className="text-xl font-semibold mb-2">Email Verified!</h1>
                        <p className="text-sm text-gray-400 mb-6">{message}</p>
                        <Link
                            href="/auth/login"
                            className="inline-flex items-center gap-2 px-6 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition"
                        >
                            Sign in to your account
                        </Link>
                    </>
                )}
                
                {status === "error" && (
                    <>
                        <XCircle size={40} className="mx-auto mb-4" style={{ color: "#f87171" }} />
                        <h1 className="text-xl font-semibold mb-2">Verification Failed</h1>
                        <p className="text-sm text-gray-400 mb-6">{message}</p>
                        <div className="space-y-3">
                            <Link
                                href="/auth/login"
                                className="block w-full py-2 rounded-lg border border-white/10 hover:bg-white/5 text-gray-300 transition"
                            >
                                Back to login
                            </Link>
                            <button
                                onClick={() => window.location.href = "/security"}
                                className="block w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition"
                            >
                                Request new verification email
                            </button>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

export default function VerifyEmailPage() {
    return (
        <Suspense fallback={
            <div className="min-h-screen flex items-center justify-center p-4">
                <Loader2 size={40} className="animate-spin text-indigo-500" />
            </div>
        }>
            <VerifyEmailContent />
        </Suspense>
    );
}
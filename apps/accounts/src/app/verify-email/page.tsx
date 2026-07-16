import { API_BASE_URL } from "@/lib/api-url";

// apps/accounts/src/app/verify-email/page.tsx
"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle, XCircle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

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
                const res = await fetch(`${API_BASE_URL}/users/verify-email?token=${token}`, {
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
                        <Skeleton className="h-10 w-10 rounded-full mx-auto mb-4" />
                        <Skeleton className="h-5 w-48 mx-auto mb-2" />
                        <Skeleton className="h-4 w-64 mx-auto" />
                    </>
                )}

                {status === "success" && (
                    <>
                        <CheckCircle size={40} className="mx-auto mb-4" style={{ color: "var(--color-success)" }} />
                        <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Email Verified!</h1>
                        <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>{message}</p>
                        <Link
                            href="/auth/login"
                            className="btn-primary"
                        >
                            Sign in to your account
                        </Link>
                    </>
                )}

                {status === "error" && (
                    <>
                        <XCircle size={40} className="mx-auto mb-4" style={{ color: "var(--color-error)" }} />
                        <h1 className="text-xl font-semibold mb-2" style={{ color: "var(--text-primary)" }}>Verification Failed</h1>
                        <p className="text-sm mb-6" style={{ color: "var(--text-secondary)" }}>{message}</p>
                        <div className="space-y-3">
                            <Link
                                href="/auth/login"
                                className="btn-ghost"
                            >
                                Back to login
                            </Link>
                            <button
                                onClick={() => window.location.href = "/security"}
                                className="btn-primary"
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
                <div className="glass-card p-8 max-w-md w-full text-center">
                    <Skeleton className="h-10 w-10 rounded-full mx-auto mb-4" />
                    <Skeleton className="h-5 w-48 mx-auto mb-2" />
                    <Skeleton className="h-4 w-64 mx-auto" />
                </div>
            </div>
        }>
            <VerifyEmailContent />
        </Suspense>
    );
}
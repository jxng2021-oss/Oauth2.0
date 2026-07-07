"use client"

import { Wallet } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"

export default function WalletPage() {
    
    return (
        <AuthGuard>
        <div className="flex-1 p-8 max-w-2xl animate-fade-up">
            <div className="mb-8">
            <h1
                className="text-2xl font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                Wallet
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Manage payment methods and subscriptions
            </p>
            </div>
            <div className="card-mockup p-10 text-center">
            <Wallet
                size={28}
                className="mx-auto mb-3"
                style={{ color: "var(--color-muted-soft)" }}
            />
            <p
                className="text-sm font-medium mb-1"
                style={{ color: "var(--text-secondary)" }}
            >
                Coming soon
            </p>
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                Billing and subscription management will be available here
            </p>
            </div>
        </div>
        </AuthGuard>
    );
}
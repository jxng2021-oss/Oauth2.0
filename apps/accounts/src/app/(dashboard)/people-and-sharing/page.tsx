"use client"

import { Users } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"

export default function PeopleAndSharingPage() {

    return (
        <AuthGuard>
        <div className="flex-1 p-8 max-w-2xl animate-fade-up">
            <div className="mb-8">
            <h1
                className="text-2xl font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                People & sharing
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Manage how your profile is visible to others
            </p>
            </div>
            <div
            className="rounded-xl p-10 text-center"
            style={{
                background: "rgba(255,255,255,0.02)",
                border: "1px solid rgba(255,255,255,0.06)",
            }}
            >
            <Users
                size={28}
                className="mx-auto mb-3"
                style={{ color: "rgba(255,255,255,0.15)" }}
            />
            <p
                className="text-sm font-medium mb-1"
                style={{ color: "var(--text-secondary)" }}
            >
                Coming soon
            </p>
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                Profile visibility and sharing controls will be available here
            </p>
            </div>
        </div>
        </AuthGuard>
    );
}
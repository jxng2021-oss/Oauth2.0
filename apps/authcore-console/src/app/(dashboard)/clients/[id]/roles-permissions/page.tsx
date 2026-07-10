"use client"

import { ShieldCheck } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"

export default function RolesPermissionsPage() {

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            <div className="mb-6">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                    Roles & Permissions
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                    Define roles and control what your application&apos;s users can access.
                </p>
            </div>

            <div className="card p-14 text-center">
                <ShieldCheck size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                    Coming soon
                </p>
                <p className="text-xs max-w-sm mx-auto" style={{ color: "var(--text-tertiary)" }}>
                    Role-based access control for this application&apos;s users is planned for a future release.
                </p>
            </div>
        </div>
        </AuthGuard>
    );
}

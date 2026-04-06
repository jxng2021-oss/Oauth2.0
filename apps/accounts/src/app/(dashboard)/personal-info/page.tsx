"use client"

import { useState } from "react"
import { Loader2, Camera, Check } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

function PageHeader({ title, description }: { title: string, description: string}) {

    return (
        <div className="mb-8">
        <h1
            className="text-2xl font-semibold mb-1"
            style={{ color: "var(--text-primary)" }}
        >
            {title}
        </h1>
        <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {description}
        </p>
        </div>
    );
}

function Section({ title, children }: { title: string, children: React.ReactNode }) {

    return (
        <div
        className="rounded-xl p-6 mb-4"
        style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        <h2
            className="text-sm font-medium mb-5"
            style={{ color: "var(--text-secondary)" }}
        >
            {title}
        </h2>
        {children}
        </div>
    );
}

function Field({ label, value, onSave, type = "text", editable = true}: { label: string; value: string; onSave?: (val: string) => Promise<void>; type?: string; editable?: boolean; }) {

    const [editing, setEditing] = useState(false);
    const [input, setInput] = useState(value);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);

    const handleSave = async () => {

        if (!onSave) return;
        setSaving(true);

        try {

            await onSave(input);
            setSaved(true);
            setEditing(false);
            setTimeout(() => setSaved(false), 2000);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div
        className="flex items-center justify-between py-3.5"
        style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
        >
        <div className="flex-1 min-w-0 mr-4">
            <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>
            {label}
            </p>
            {editing ? (
            <input
                type={type}
                className="input-base"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                autoFocus
            />
            ) : (
            <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                {value || (
                <span style={{ color: "var(--text-tertiary)" }}>Not set</span>
                )}
            </p>
            )}
        </div>
        {editable && (
            <div className="flex items-center gap-2 flex-shrink-0">
            {saved && <Check size={14} style={{ color: "var(--success)" }} />}
            {editing ? (
                <>
                <button
                    onClick={() => {
                    setEditing(false);
                    setInput(value);
                    }}
                    className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                    style={{ color: "var(--text-secondary)" }}
                >
                    Cancel
                </button>
                <button
                    onClick={handleSave}
                    disabled={saving}
                    className="text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-colors"
                    style={{
                    background: "var(--accent)",
                    color: "white",
                    }}
                >
                    {saving && <Loader2 size={11} className="animate-spin" />}
                    Save
                </button>
                </>
            ) : (
                <button
                onClick={() => setEditing(true)}
                className="text-xs px-3 py-1.5 rounded-lg transition-colors"
                style={{
                    color: "var(--accent)",
                    border: "1px solid rgba(99,102,241,0.2)",
                }}
                >
                Edit
                </button>
            )}
            </div>
        )}
        </div>
    );
}

export default function PersonalInfoPage() {

    const { user, refreshUser } = useAuth();
    const api = useApi();
    const [error, setError] = useState("");

    const updateProfile = async (data: Record<string, string>) => {

        setError("");

        try {

            await api.put("/users/me", data);
            await refreshUser();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Update failed.")
            }
            throw err;
        }
    };

    if (!user) return null;

    return (
        <AuthGuard>
        <div className="flex-1 p-8 max-w-2xl animate-fade-up">
            <PageHeader
            title="Personal info"
            description="Manage your personal information and how it appears across AuthCore"
            />

            {error && <div className="error-msg mb-4">{error}</div>}

            {/* Avatar */}
            <div
            className="rounded-xl p-6 mb-4 flex items-center gap-5"
            style={{
                background: "rgba(255,255,255,0.02)",
                border: "1px solid rgba(255,255,255,0.06)",
            }}
            >
            <div className="relative">
                <div
                className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-semibold"
                style={{ background: "#6366f1", color: "white" }}
                >
                {[user.givenName?.[0], user.familyName?.[0]]
                    .filter(Boolean)
                    .join("")
                    .toUpperCase() || user.username?.[0]?.toUpperCase()}
                </div>
                <button
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center"
                style={{
                    background: "rgba(255,255,255,0.1)",
                    border: "1px solid rgba(255,255,255,0.15)",
                }}
                >
                <Camera size={11} style={{ color: "var(--text-secondary)" }} />
                </button>
            </div>
            <div>
                <p
                className="text-sm font-medium"
                style={{ color: "var(--text-primary)" }}
                >
                {user.givenName && user.familyName
                    ? `${user.givenName} ${user.familyName}`
                    : user.username}
                </p>
                <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {user.email}
                </p>
            </div>
            </div>

            {/* Basic info */}
            <Section title="Basic information">
            <Field
                label="First name"
                value={user.givenName ?? ""}
                onSave={(val) => updateProfile({ givenName: val })}
            />
            <Field
                label="Last name"
                value={user.familyName ?? ""}
                onSave={(val) => updateProfile({ familyName: val })}
            />
            <Field
                label="Username"
                value={user.username ?? ""}
                editable={false}
            />
            </Section>

            {/* Contact info */}
            <Section title="Contact information">
            <Field
                label="Email address"
                value={user.email}
                editable={false}
            />
            </Section>
        </div>
        </AuthGuard>
    );
}
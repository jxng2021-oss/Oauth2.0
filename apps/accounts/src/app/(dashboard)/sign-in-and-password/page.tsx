"use client"

import { useState } from "react"
import { Eye, EyeOff, Loader2, Check } from "lucide-react"
import { AuthGuard } from "@/components/dashboard/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

function Section({ title, description, children }: { title: string; description?: string, children: React.ReactNode }) {

    return (
        <div
        className="rounded-xl p-6 mb-4"
        style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
        }}
        >
        <div className="mb-5">
            <h2
            className="text-sm font-medium"
            style={{ color: "var(--text-primary)" }}
            >
            {title}
            </h2>
            {description && (
            <p
                className="text-xs mt-1"
                style={{ color: "var(--text-secondary)" }}
            >
                {description}
            </p>
            )}
        </div>
        {children}
        </div>
    );
}

export default function SignInAndPasswordPage() {

    const { user } = useAuth();
    const api = useApi();

    const [form, setForm] = useState({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
    });

    const [show, setShow] = useState({
        current: false,
        new: false,
        confirm: false,
    });

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState(false);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (form.newPassword !== form.confirmPassword) {
            setError("New passwords do not match");
            return;
        }

        if (form.newPassword.length < 0) {
            setError("Password must be at least 8 characters.");
            return;
        }

        setLoading(true);
        setError("");

        try {

            await api.post("/users/me/change-password", {
                currentPassword: form.currentPassword,
                newPassword: form.newPassword,
            });

            setSuccess(true);
            setForm({ currentPassword: "", newPassword: "", confirmPassword: ""});
            setTimeout(() => setSuccess(false), 3000);
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to change password.");
            }
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-8 max-w-2xl animate-fade-up">
            <div className="mb-8">
            <h1
                className="text-2xl font-semibold mb-1"
                style={{ color: "var(--text-primary)" }}
            >
                Sign-in & password
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                Manage how you sign in to your AuthCore account
            </p>
            </div>

            {/* Current sign-in info */}
            <Section title="Sign-in information">
            <div
                className="flex items-center justify-between py-3"
                style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}
            >
                <div>
                <p
                    className="text-xs mb-1"
                    style={{ color: "var(--text-tertiary)" }}
                >
                    Email address
                </p>
                <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                    {user?.email}
                </p>
                </div>
                <div
                className="text-xs px-2.5 py-1 rounded-full"
                style={{
                    background: user?.emailVerified
                    ? "rgba(52,211,153,0.1)"
                    : "rgba(248,113,113,0.1)",
                    color: user?.emailVerified ? "#34d399" : "#f87171",
                }}
                >
                {user?.emailVerified ? "Verified" : "Unverified"}
                </div>
            </div>
            <div className="flex items-center justify-between py-3">
                <div>
                <p
                    className="text-xs mb-1"
                    style={{ color: "var(--text-tertiary)" }}
                >
                    Username
                </p>
                <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                    @{user?.username}
                </p>
                </div>
            </div>
            </Section>

            {/* Change password */}
            <Section
            title="Change password"
            description="Use a strong password you don't use anywhere else"
            >
            {error && <div className="error-msg mb-4">{error}</div>}
            {success && (
                <div
                className="rounded-lg px-4 py-3 mb-4 flex items-center gap-2 text-sm"
                style={{
                    background: "rgba(52,211,153,0.08)",
                    border: "1px solid rgba(52,211,153,0.15)",
                    color: "#34d399",
                }}
                >
                <Check size={14} />
                Password changed successfully
                </div>
            )}
            <form onSubmit={handleSubmit} className="space-y-3">
                {(
                [
                    {
                    name: "currentPassword",
                    label: "Current password",
                    key: "current" as const,
                    },
                    {
                    name: "newPassword",
                    label: "New password",
                    key: "new" as const,
                    },
                    {
                    name: "confirmPassword",
                    label: "Confirm new password",
                    key: "confirm" as const,
                    },
                ] as const
                ).map(({ name, label, key }) => (
                <div key={name}>
                    <label
                    className="block text-xs font-medium mb-1.5"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    {label}
                    </label>
                    <div className="relative">
                    <input
                        type={show[key] ? "text" : "password"}
                        name={name}
                        className="input-base pr-10"
                        placeholder="••••••••"
                        value={form[name]}
                        onChange={handleChange}
                        required
                    />
                    <button
                        type="button"
                        onClick={() =>
                        setShow((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                        className="absolute right-3 top-1/2 -translate-y-1/2"
                        style={{ color: "var(--text-tertiary)" }}
                    >
                        {show[key] ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    </div>
                </div>
                ))}
                <div className="pt-1">
                <button
                    type="submit"
                    disabled={loading}
                    className="btn-primary flex items-center justify-center gap-2"
                    style={{ width: "auto", padding: "10px 24px" }}
                >
                    {loading && <Loader2 size={13} className="animate-spin" />}
                    Update password
                </button>
                </div>
            </form>
            </Section>
        </div>
        </AuthGuard>
    );
}
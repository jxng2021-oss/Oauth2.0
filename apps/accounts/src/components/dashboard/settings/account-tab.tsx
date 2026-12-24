"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";
import { Section, Field } from "./settings-ui";

export function AccountTab() {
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
                setError(err.response?.data?.message ?? "Update failed.");
            }
            throw err;
        }
    };

    if (!user) return null;

    return (
        <div>
            {error && <div className="error-msg mb-4">{error}</div>}

            {/* Avatar */}
            <div className="card-mockup p-6 mb-4 flex items-center gap-5">
                <div className="relative">
                    <div
                        className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-semibold"
                        style={{ background: "var(--color-ink)", color: "var(--color-on-primary)" }}
                    >
                        {[user.givenName?.[0], user.familyName?.[0]].filter(Boolean).join("").toUpperCase() ||
                            user.username?.[0]?.toUpperCase()}
                    </div>
                    <button
                        className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center"
                        style={{ background: "var(--color-canvas)", border: "1px solid var(--color-hairline)" }}
                    >
                        <Camera size={11} style={{ color: "var(--text-secondary)" }} />
                    </button>
                </div>
                <div>
                    <p className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                        {user.givenName && user.familyName ? `${user.givenName} ${user.familyName}` : user.username}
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
                <Field label="Username" value={user.username ?? ""} editable={false} />
            </Section>

            {/* Contact info */}
            <Section title="Contact information">
                <Field label="Email address" value={user.email} editable={false} />
            </Section>
        </div>
    );
}

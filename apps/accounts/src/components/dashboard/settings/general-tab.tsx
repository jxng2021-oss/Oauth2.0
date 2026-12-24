"use client";

import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { useLocalPreference } from "@/hooks/use-local-preference";
import axios from "axios";
import { Section, Field } from "./settings-ui";

export function GeneralTab() {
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

    const [displayName, setDisplayName] = useLocalPreference("authcore:profile:displayName", "");
    const [bio, setBio] = useLocalPreference("authcore:profile:bio", "");
    const [company, setCompany] = useLocalPreference("authcore:profile:company", "");
    const [website, setWebsite] = useLocalPreference("authcore:profile:website", "");
    const [location, setLocation] = useLocalPreference("authcore:profile:location", "");

    if (!user) return null;

    const initials =
        [user.givenName?.[0], user.familyName?.[0]].filter(Boolean).join("").toUpperCase() ||
        user.username?.[0]?.toUpperCase();

    return (
        <div>
            {error && <div className="error-msg mb-4">{error}</div>}

            {/* Profile picture */}
            <Section title="Profile picture">
                <div className="flex items-center gap-4 mb-4">
                    {user.picture ? (
                        <img
                            src={user.picture}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-full object-cover shrink-0"
                        />
                    ) : (
                        <div
                            className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-semibold shrink-0"
                            style={{ background: "var(--color-ink)", color: "var(--color-on-primary)" }}
                        >
                            {initials}
                        </div>
                    )}
                    <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        Paste a link to an image hosted anywhere on the web, it&apos;ll be shown across AuthCore.
                    </p>
                </div>
                <Field
                    label="Image URL"
                    value={user.picture ?? ""}
                    type="url"
                    placeholder="https://example.com/avatar.png"
                    onSave={(val) => updateProfile({ picture: val })}
                />
            </Section>

            {/* About */}
            <Section title="About" description="Optional details shown on your profile">
                <Field
                    label="Bio"
                    value={bio}
                    multiline
                    placeholder="Tell us a bit about yourself"
                    onSave={async (val) => setBio(val)}
                />
                <Field
                    label="Company"
                    value={company}
                    placeholder="Where you work"
                    onSave={async (val) => setCompany(val)}
                />
                <Field
                    label="Website"
                    value={website}
                    type="url"
                    placeholder="https://yoursite.com"
                    onSave={async (val) => setWebsite(val)}
                />
                <Field
                    label="Location"
                    value={location}
                    placeholder="City, country"
                    onSave={async (val) => setLocation(val)}
                />
                <p className="text-xs mt-3" style={{ color: "var(--text-tertiary)" }}>
                    Display name, bio, company, website, and location are saved on this device only.
                </p>
            </Section>
        </div>
    );
}

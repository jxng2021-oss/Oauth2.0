"use client"

import { useEffect, useState } from "react"
import { useParams } from "next/navigation"
import { ShieldCheck, Fingerprint, KeyRound, Sparkles, Lock } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface Application {
    mfaEnabled: boolean;
    mfaPolicy: "OPTIONAL" | "REQUIRED";
    passkeysEnabled: boolean;
    passkeysPolicy: "OPTIONAL" | "REQUIRED";
}

interface SecurityStats {
    totalUsers: number;
    mfaEnrolledCount: number;
    mfaEnrolledPct: number;
    passkeyEnrolledCount: number;
    passkeyEnrolledPct: number;
}

function PolicySelector({
    value,
    onChange,
    disabled,
}: {
    value: "OPTIONAL" | "REQUIRED";
    onChange: (value: "OPTIONAL" | "REQUIRED") => void;
    disabled: boolean;
}) {
    return (
        <div className="flex gap-1.5" style={{ opacity: disabled ? 0.4 : 1 }}>
            {(["OPTIONAL", "REQUIRED"] as const).map((mode) => (
                <button
                    key={mode}
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange(mode)}
                    className="text-xs px-2.5 py-1 rounded-full capitalize transition-colors"
                    style={{
                        background: value === mode ? "var(--color-surface-soft)" : "transparent",
                        border: `1px solid ${value === mode ? "var(--color-ink)" : "var(--border)"}`,
                        color: value === mode ? "var(--text-primary)" : "var(--text-secondary)",
                        cursor: disabled ? "default" : "pointer",
                    }}
                >
                    {mode === "OPTIONAL" ? "Optional" : "Required"}
                </button>
            ))}
        </div>
    );
}

function StatTile({ label, count, pct }: { label: string; count: number; pct: number }) {
    return (
        <div className="p-3 rounded-lg" style={{ background: "var(--color-surface-soft)", border: "1px solid var(--color-hairline)" }}>
            <p className="text-xs mb-1" style={{ color: "var(--text-tertiary)" }}>{label}</p>
            <p className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                {count} <span className="text-xs font-normal" style={{ color: "var(--text-tertiary)" }}>({pct}%)</span>
            </p>
        </div>
    );
}

// Shown while the feature is off. The raw enrollment count would otherwise look like "adoption"
// this application caused, when it's really just each user's own AuthCore account status — most
// often unrelated to this application entirely. Locked here to avoid that false impression;
// existing enrollment is still surfaced, but clearly labeled as pre-existing, not "adoption."
function LockedStats({ featureName, existingCount }: { featureName: string; existingCount: number }) {
    return (
        <div className="p-5 text-center">
            <Lock size={18} className="mx-auto mb-2" style={{ color: "var(--color-hairline)" }} />
            <p className="text-xs font-medium mb-0.5" style={{ color: "var(--text-secondary)" }}>Users Protected</p>
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Enable {featureName} to see adoption statistics</p>
            {existingCount > 0 && (
                <p className="text-xs mt-2" style={{ color: "var(--text-tertiary)" }}>
                    {existingCount} user{existingCount !== 1 ? "s" : ""} already {existingCount !== 1 ? "have" : "has"} existing AuthCore {featureName}
                </p>
            )}
        </div>
    );
}

export default function ApplicationSecurityPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [application, setApplication] = useState<Application | null>(null);
    const [stats, setStats] = useState<SecurityStats | null>(null);
    const [loading, setLoading] = useState(true);
    const [mfaSaving, setMfaSaving] = useState(false);
    const [passkeysSaving, setPasskeysSaving] = useState(false);

    useEffect(() => {

        if (!user) return;

        Promise.all([
            api.get<Application>(`/applications/${applicationId}`),
            api.get<SecurityStats>(`/applications/${applicationId}/security-stats`),
        ])
            .then(([appRes, statsRes]) => {
                setApplication(appRes.data);
                setStats(statsRes.data);
            })
            .finally(() => setLoading(false));
    }, [user, applicationId]);

    const updateApplication = async (patch: Partial<Application>) => {
        const res = await api.put<Application>(`/applications/${applicationId}`, patch);
        setApplication(res.data);
    };

    const toggleMfa = async () => {
        if (!application) return;
        setMfaSaving(true);
        try {
            await updateApplication({ mfaEnabled: !application.mfaEnabled });
        } finally {
            setMfaSaving(false);
        }
    };

    const setMfaPolicy = async (mfaPolicy: "OPTIONAL" | "REQUIRED") => {
        setMfaSaving(true);
        try {
            await updateApplication({ mfaPolicy });
        } finally {
            setMfaSaving(false);
        }
    };

    const togglePasskeys = async () => {
        if (!application) return;
        setPasskeysSaving(true);
        try {
            await updateApplication({ passkeysEnabled: !application.passkeysEnabled });
        } finally {
            setPasskeysSaving(false);
        }
    };

    const setPasskeysPolicy = async (passkeysPolicy: "OPTIONAL" | "REQUIRED") => {
        setPasskeysSaving(true);
        try {
            await updateApplication({ passkeysPolicy });
        } finally {
            setPasskeysSaving(false);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-6">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                    MFA & Passkeys
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                    Let this application&apos;s users add a second factor or sign in with a passkey instead of a
                    password. Enabling a feature never enrolls any existing user automatically — it only changes
                    what&apos;s asked of them on their next sign-in. These settings apply to every OAuth client
                    under this application.
                </p>
            </div>

            <div className="space-y-4">
                {/* MFA */}
                <div className="card overflow-hidden">
                    <div className="p-5 flex items-center justify-between gap-3" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                        <div className="flex items-center gap-3">
                            <div
                                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                                style={{ background: "var(--color-surface-soft)" }}
                            >
                                <Fingerprint size={16} style={{ color: "var(--color-ink)" }} />
                            </div>
                            <div>
                                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                                    Multi-factor authentication
                                </h2>
                                <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                                    {!loading && application?.mfaEnabled
                                        ? application.mfaPolicy === "REQUIRED"
                                            ? "Users must verify with a second factor to sign in."
                                            : "Users are prompted to set up a second factor, but may skip it."
                                        : "Not enabled yet for this application's users."}
                                </p>
                            </div>
                        </div>

                        {!loading && application && (
                            <button
                                onClick={toggleMfa}
                                disabled={mfaSaving}
                                className={application.mfaEnabled ? "btn-secondary" : "btn-primary"}
                                style={{ padding: "7px 14px", fontSize: "12px" }}
                            >
                                {application.mfaEnabled ? (<><ShieldCheck size={13} /> Enabled</>) : "Enable MFA"}
                            </button>
                        )}
                    </div>

                    {!loading && application?.mfaEnabled && (
                        <div className="p-5 flex items-center justify-between gap-3" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Policy</p>
                                <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>Optional lets users skip; Required blocks sign-in until they enroll.</p>
                            </div>
                            <PolicySelector value={application.mfaPolicy} onChange={setMfaPolicy} disabled={mfaSaving} />
                        </div>
                    )}

                    {!loading && stats && (
                        application?.mfaEnabled ? (
                            <div className="p-5 grid grid-cols-1">
                                <StatTile label="Users with MFA enrolled" count={stats.mfaEnrolledCount} pct={stats.mfaEnrolledPct} />
                            </div>
                        ) : (
                            <LockedStats featureName="MFA" existingCount={stats.mfaEnrolledCount} />
                        )
                    )}
                </div>

                {/* Passkeys */}
                <div className="card overflow-hidden">
                    <div className="p-5 flex items-center justify-between gap-3" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                        <div className="flex items-center gap-3">
                            <div
                                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                                style={{ background: "var(--color-surface-soft)" }}
                            >
                                <KeyRound size={16} style={{ color: "var(--color-ink)" }} />
                            </div>
                            <div>
                                <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                                    Passkeys
                                </h2>
                                <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                                    {!loading && application?.passkeysEnabled
                                        ? application.passkeysPolicy === "REQUIRED"
                                            ? "Users must verify with a passkey to sign in."
                                            : "Users are prompted to set up a passkey, but may skip it."
                                        : "Not enabled yet for this application's users."}
                                </p>
                            </div>
                        </div>

                        {!loading && application && (
                            <button
                                onClick={togglePasskeys}
                                disabled={passkeysSaving}
                                className={application.passkeysEnabled ? "btn-secondary" : "btn-primary"}
                                style={{ padding: "7px 14px", fontSize: "12px" }}
                            >
                                {application.passkeysEnabled ? (<><ShieldCheck size={13} /> Enabled</>) : "Enable Passkeys"}
                            </button>
                        )}
                    </div>

                    {!loading && application?.passkeysEnabled && (
                        <div className="p-5 flex items-center justify-between gap-3" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <div>
                                <p className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>Policy</p>
                                <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                                    A passkey also satisfies this application&apos;s MFA requirement, if enabled.
                                </p>
                            </div>
                            <PolicySelector value={application.passkeysPolicy} onChange={setPasskeysPolicy} disabled={passkeysSaving} />
                        </div>
                    )}

                    {!loading && stats && (
                        application?.passkeysEnabled ? (
                            <div className="p-5 grid grid-cols-1">
                                <StatTile label="Users with a passkey" count={stats.passkeyEnrolledCount} pct={stats.passkeyEnrolledPct} />
                            </div>
                        ) : (
                            <LockedStats featureName="Passkeys" existingCount={stats.passkeyEnrolledCount} />
                        )
                    )}
                </div>

                {/* Future-ready security insights placeholder */}
                <div className="card p-6 text-center">
                    <Sparkles size={22} className="mx-auto mb-2" style={{ color: "var(--color-hairline)" }} />
                    <p className="text-xs font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                        More security insights coming soon
                    </p>
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        Risk scoring, anomaly detection, and enrollment trends will appear here.
                    </p>
                </div>
            </div>
        </div>
        </AuthGuard>
    );
}

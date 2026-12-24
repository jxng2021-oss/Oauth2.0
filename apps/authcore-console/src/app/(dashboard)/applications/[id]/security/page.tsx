"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Fingerprint, KeyRound, Lock, Users } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { Page, PageHeader, Status, Switch, Segmented, Meter } from "@/components/ui/page";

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

type Policy = "OPTIONAL" | "REQUIRED";

const POLICY_OPTIONS: { value: Policy; label: string }[] = [
    { value: "OPTIONAL", label: "Optional" },
    { value: "REQUIRED", label: "Required" },
];

function FeatureCard({
    icon: Icon,
    title,
    summary,
    enabled,
    saving,
    loading,
    onToggle,
    policy,
    onPolicy,
    policyHint,
    enrolledLabel,
    enrolledCount,
    enrolledPct,
    totalUsers,
}: {
    icon: typeof Fingerprint;
    title: string;
    summary: string;
    enabled: boolean;
    saving: boolean;
    loading: boolean;
    onToggle: () => void;
    policy: Policy;
    onPolicy: (p: Policy) => void;
    policyHint: string;
    enrolledLabel: string;
    enrolledCount: number | null;
    enrolledPct: number | null;
    totalUsers: number | null;
}) {
    return (
        <section className="card overflow-hidden flex flex-col">
            <div className="p-5 flex items-start gap-3.5">
                <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                        background: enabled ? "var(--brand-soft)" : "var(--color-surface-soft)",
                        border: `1px solid ${enabled ? "var(--brand-border)" : "var(--color-hairline)"}`,
                        color: enabled ? "var(--accent)" : "var(--color-muted)",
                    }}
                >
                    <Icon size={18} />
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <h2 className="text-sm" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                            {title}
                        </h2>
                        {!loading && <Status tone={enabled ? "lime" : "gray"}>{enabled ? "On" : "Off"}</Status>}
                    </div>
                    <p className="text-xs mt-1" style={{ color: "var(--color-muted)", lineHeight: 1.6 }}>
                        {summary}
                    </p>
                </div>
                {!loading && (
                    <Switch
                        checked={enabled}
                        onChange={onToggle}
                        disabled={saving}
                        label={`${enabled ? "Disable" : "Enable"} ${title}`}
                    />
                )}
            </div>

            <div
                className="px-5 py-4 flex items-center justify-between gap-4"
                style={{ borderTop: "1px solid var(--color-hairline)", opacity: enabled ? 1 : 0.45 }}
            >
                <div className="min-w-0">
                    <div className="text-xs" style={{ color: "var(--color-body)", fontWeight: 500 }}>
                        Policy
                    </div>
                    <div className="text-[11.5px] mt-0.5" style={{ color: "var(--color-muted)" }}>
                        {policyHint}
                    </div>
                </div>
                <Segmented value={policy} options={POLICY_OPTIONS} onChange={onPolicy} disabled={!enabled || saving} />
            </div>

            <div
                className="px-5 py-4 mt-auto"
                style={{ borderTop: "1px solid var(--color-hairline)", background: "var(--color-surface-soft)" }}
            >
                {enrolledCount === null ? (
                    <div className="h-8 rounded animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ) : enabled ? (
                    <>
                        <div className="flex items-baseline justify-between mb-2">
                            <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                                {enrolledLabel}
                            </span>
                            <span className="mono text-xs" style={{ color: "var(--color-ink)" }}>
                                {enrolledCount}
                                {totalUsers !== null ? ` / ${totalUsers}` : ""} · {enrolledPct}%
                            </span>
                        </div>
                        <Meter pct={enrolledPct ?? 0} />
                    </>
                ) : (
                    // The raw enrollment count would otherwise read as adoption this application caused,
                    // when it's really each user's own AuthCore account status. Labelled as pre-existing.
                    <div className="flex items-center gap-2 text-xs" style={{ color: "var(--color-muted)" }}>
                        <Lock size={12} className="shrink-0" />
                        <span>
                            Turn on {title.toLowerCase()} to see adoption.
                            {enrolledCount > 0 &&
                                ` ${enrolledCount} user${enrolledCount !== 1 ? "s" : ""} already ${enrolledCount !== 1 ? "have" : "has"} it on their AuthCore account.`}
                        </span>
                    </div>
                )}
            </div>
        </section>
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

    const ready = !loading && !!application;

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="MFA & passkeys"
                    description="Let this application's users add a second factor, or sign in with a passkey instead of a password. Turning a feature on never enrols anyone automatically; it only changes what they're asked at their next sign-in. Applies to every OAuth client in this application."
                />

                {stats && (
                    <div className="flex items-center gap-2 text-xs mb-4" style={{ color: "var(--color-muted)" }}>
                        <Users size={13} /> {stats.totalUsers} user{stats.totalUsers === 1 ? "" : "s"} in this
                        application
                    </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <FeatureCard
                        icon={Fingerprint}
                        title="Multi-factor authentication"
                        summary={
                            ready && application!.mfaEnabled
                                ? application!.mfaPolicy === "REQUIRED"
                                    ? "Users must verify with a second factor to sign in."
                                    : "Users are prompted to set up a second factor, but may skip it."
                                : "Not enabled for this application's users."
                        }
                        enabled={!!application?.mfaEnabled}
                        saving={mfaSaving}
                        loading={!ready}
                        onToggle={toggleMfa}
                        policy={application?.mfaPolicy ?? "OPTIONAL"}
                        onPolicy={setMfaPolicy}
                        policyHint="Optional lets users skip; Required blocks sign-in until they enrol."
                        enrolledLabel="Users with MFA enrolled"
                        enrolledCount={stats ? stats.mfaEnrolledCount : null}
                        enrolledPct={stats ? stats.mfaEnrolledPct : null}
                        totalUsers={stats ? stats.totalUsers : null}
                    />
                    <FeatureCard
                        icon={KeyRound}
                        title="Passkeys"
                        summary={
                            ready && application!.passkeysEnabled
                                ? application!.passkeysPolicy === "REQUIRED"
                                    ? "Users must verify with a passkey to sign in."
                                    : "Users are prompted to set up a passkey, but may skip it."
                                : "Not enabled for this application's users."
                        }
                        enabled={!!application?.passkeysEnabled}
                        saving={passkeysSaving}
                        loading={!ready}
                        onToggle={togglePasskeys}
                        policy={application?.passkeysPolicy ?? "OPTIONAL"}
                        onPolicy={setPasskeysPolicy}
                        policyHint="A passkey also satisfies this application's MFA requirement."
                        enrolledLabel="Users with a passkey"
                        enrolledCount={stats ? stats.passkeyEnrolledCount : null}
                        enrolledPct={stats ? stats.passkeyEnrolledPct : null}
                        totalUsers={stats ? stats.totalUsers : null}
                    />
                </div>
            </Page>
        </AuthGuard>
    );
}

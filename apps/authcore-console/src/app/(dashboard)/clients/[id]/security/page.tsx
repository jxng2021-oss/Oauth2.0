"use client"

import { useEffect, useState } from "react"
import { useParams } from "next/navigation"
import { ShieldCheck, Fingerprint, KeyRound } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"

function storageKey(clientId: string, feature: "mfa" | "passkeys"): string {
    return `authcore_${feature}_enabled_${clientId}`;
}

export default function ClientSecurityPage() {

    const params = useParams();
    const clientId = params.id as string;

    const [mfaEnabled, setMfaEnabled] = useState(false);
    const [passkeysEnabled, setPasskeysEnabled] = useState(false);
    const [hydrated, setHydrated] = useState(false);

    // No backend wiring yet — persist locally per application so the toggles survive a
    // refresh instead of resetting every time.
    useEffect(() => {
        setMfaEnabled(localStorage.getItem(storageKey(clientId, "mfa")) === "true");
        setPasskeysEnabled(localStorage.getItem(storageKey(clientId, "passkeys")) === "true");
        setHydrated(true);
    }, [clientId]);

    const toggleMfa = () => {
        const next = !mfaEnabled;
        setMfaEnabled(next);
        localStorage.setItem(storageKey(clientId, "mfa"), String(next));
    };

    const togglePasskeys = () => {
        const next = !passkeysEnabled;
        setPasskeysEnabled(next);
        localStorage.setItem(storageKey(clientId, "passkeys"), String(next));
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up">
            {/* Header */}
            <div className="mb-6">
                <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                    MFA & Passkeys
                </h1>
                <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                    Let this application's users add a second factor or sign in with a passkey instead of a password.
                </p>
            </div>

            {/* Box */}
            <div className="card overflow-hidden">
                <div className="p-5 flex items-center justify-between gap-3" style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                    <div>
                        <h2 className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                            Authentication methods
                        </h2>
                        <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                            Enable each method below to make it available to your users.
                        </p>
                    </div>

                    {hydrated && (
                        <div className="flex items-center gap-2 shrink-0">
                            <button
                                onClick={toggleMfa}
                                className={mfaEnabled ? "btn-secondary" : "btn-primary"}
                                style={{ padding: "7px 14px", fontSize: "12px" }}
                            >
                                {mfaEnabled ? (
                                    <>
                                        <ShieldCheck size={13} />
                                        MFA enabled
                                    </>
                                ) : (
                                    "Enable MFA"
                                )}
                            </button>
                            <button
                                onClick={togglePasskeys}
                                className={passkeysEnabled ? "btn-secondary" : "btn-primary"}
                                style={{ padding: "7px 14px", fontSize: "12px" }}
                            >
                                {passkeysEnabled ? (
                                    <>
                                        <ShieldCheck size={13} />
                                        Passkeys enabled
                                    </>
                                ) : (
                                    "Enable Passkeys"
                                )}
                            </button>
                        </div>
                    )}
                </div>

                <div className="grid grid-cols-2">
                    <div className="p-6 text-center" style={{ borderRight: "1px solid var(--color-hairline)" }}>
                        <Fingerprint size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            Multi-factor authentication
                        </p>
                        <p className="text-xs max-w-xs mx-auto" style={{ color: "var(--text-tertiary)" }}>
                            {mfaEnabled
                                ? "Users can add TOTP as a second factor when signing in."
                                : "Not enabled yet for this application's users."}
                        </p>
                    </div>

                    <div className="p-6 text-center">
                        <KeyRound size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                        <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                            Passkeys
                        </p>
                        <p className="text-xs max-w-xs mx-auto" style={{ color: "var(--text-tertiary)" }}>
                            {passkeysEnabled
                                ? "Users can sign in with a passkey instead of a password."
                                : "Not enabled yet for this application's users."}
                        </p>
                    </div>
                </div>
            </div>
        </div>
        </AuthGuard>
    );
}

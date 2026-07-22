"use client"

import { useState, useEffect } from "react"
import { useParams } from "next/navigation"
import { KeySquare, Copy, Check, RefreshCw, ShieldCheck } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { Modal } from "@/components/ui/modal"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"
import axios from "axios"

interface SigningKey {
    kid: string;
    status: "active" | "deprecated" | "expired" | "inactive";
    createdAt: string;
    activeUntil: string | null;
    expiresAt: string | null;
    client: { id: string; name: string; platform: string };
}

function formatDate(date: string): string {
    return new Date(date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// "in 3 days" / "3 days ago" / "today", relative to now.
function relativeCountdown(date: string): string {

    const diffMs = new Date(date).getTime() - Date.now();
    const days = Math.round(Math.abs(diffMs) / 86400000);

    if (days === 0) return "today";
    return diffMs > 0 ? `in ${days} day${days === 1 ? "" : "s"}` : `${days} day${days === 1 ? "" : "s"} ago`;
}

function statusBadge(status: SigningKey["status"]) {

    if (status === "active") return <span className="badge badge-green">Active</span>;
    if (status === "deprecated") return <span className="badge" style={{ background: "var(--warning-bg)", color: "var(--warning)", border: "1px solid var(--warning)" }}>Deprecated</span>;
    if (status === "expired") return <span className="badge badge-red">Expired</span>;
    return <span className="badge badge-gray">Inactive</span>;
}

export default function ApplicationSigningKeysPage() {

    const params = useParams();
    const { user } = useAuth();
    const api = useApi();

    const applicationId = params.id as string;

    const [keys, setKeys] = useState<SigningKey[]>([]);
    const [loading, setLoading] = useState(true);
    const [copied, setCopied] = useState<string | null>(null);
    // Self-service rotation (POST /clients/:id/keys/rotate) already existed on the backend,
    // gated by client ownership — nothing in the console UI ever called it, so a developer had
    // no way to rotate their own client's signing key without going through AuthCore staff.
    const [rotatingClientId, setRotatingClientId] = useState<string | null>(null);
    const [rotateError, setRotateError] = useState("");
    // Set once a rotation succeeds, to drive the confirmation modal — carries the just-deprecated
    // key's own activeUntil date so the modal states the real grace-period cutoff for THIS
    // rotation, not a hardcoded number (a key rotated shortly after its predecessor was created
    // has less of its 10-day active-overlap window left than one rotated near the end of it).
    const [rotateSuccess, setRotateSuccess] = useState<{ clientName: string; previousKeyActiveUntil: string | null } | null>(null);

    const loadKeys = async () => {
        const res = await api.get<{ keys: SigningKey[] }>(`/applications/${applicationId}/signing-keys`);
        setKeys(res.data.keys);
        return res.data.keys;
    };

    useEffect(() => {

        if (!user) return;

        loadKeys().finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user, applicationId]);

    const copy = async (text: string) => {
        await navigator.clipboard.writeText(text);
        setCopied(text);
        setTimeout(() => setCopied(null), 2000);
    };

    const rotateKey = async (clientId: string, clientName: string) => {

        if (!confirm(`Rotate the signing key for "${clientName}"? The old key keeps working for its normal deprecation window, so this won't break existing sessions.`)) {
            return;
        }

        setRotatingClientId(clientId);
        setRotateError("");

        try {
            await api.post(`/clients/${clientId}/keys/rotate`);
            const freshKeys = await loadKeys();

            // The key that was active a moment ago is now this client's most-recently-created
            // "deprecated" row — a client that's been rotated before may have older deprecated
            // keys too, so pick by newest createdAt to get the one THIS rotation just retired.
            const previous = freshKeys
                .filter((k) => k.client.id === clientId && k.status === "deprecated")
                .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];

            setRotateSuccess({ clientName, previousKeyActiveUntil: previous?.activeUntil ?? null });
        } catch (err: unknown) {
            setRotateError(axios.isAxiosError(err) ? (err.response?.data?.message ?? "Failed to rotate key") : "Failed to rotate key");
        } finally {
            setRotatingClientId(null);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-4 md:p-7 fade-up">
            {/* Header */}
            <div className="mb-7">
            <h1 className="text-lg font-semibold mb-0.5" style={{ color: "var(--text-primary)" }}>
                Signing Keys
            </h1>
            <p className="text-xs max-w-xl" style={{ color: "var(--text-secondary)" }}>
                The RSA keys AuthCore uses to sign and verify tokens for each OAuth client under this application,
                exposed publicly via each client&apos;s JWKS endpoint.
            </p>
            </div>

            {rotateError && <div className="error-msg mb-4">{rotateError}</div>}

            {loading ? (
            <div className="space-y-2">
                {[1, 2].map((i) => (
                <div key={i} className="h-16 rounded-xl animate-pulse" style={{ background: "var(--color-surface-card)" }} />
                ))}
            </div>
            ) : keys.length === 0 ? (
            <div className="card p-14 text-center">
                <KeySquare size={28} className="mx-auto mb-3" style={{ color: "var(--color-hairline)" }} />
                <p className="text-sm font-medium mb-1" style={{ color: "var(--text-secondary)" }}>
                No signing keys yet
                </p>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                This application has no users yet. A signing key is created automatically the first
                time someone signs in through one of its OAuth clients.
                </p>
            </div>
            ) : (
            <div className="space-y-2">
                {keys.map((key) => (
                <div key={key.kid} className="card p-4">
                    <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                        <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-surface-card)", color: "var(--accent)" }}
                        >
                        <KeySquare size={15} />
                        </div>
                        <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                            <code className="mono text-xs truncate" style={{ color: "var(--text-primary)" }}>
                            {key.kid}
                            </code>
                            {statusBadge(key.status)}
                            <span className="badge badge-gray">{key.client.name}</span>
                        </div>
                        <button onClick={() => copy(key.kid)} className="flex items-center gap-1 text-xs" style={{ color: "var(--text-tertiary)" }}>
                            {copied === key.kid
                                ? <><Check size={11} style={{ color: "var(--success)" }} /> Copied</>
                                : <><Copy size={11} /> Copy key ID</>}
                        </button>
                        </div>
                    </div>
                    {key.status === "active" && (
                        <button
                        onClick={() => rotateKey(key.client.id, key.client.name)}
                        disabled={rotatingClientId === key.client.id}
                        className="btn-secondary flex items-center gap-1.5 shrink-0"
                        style={{ padding: "6px 12px", fontSize: "12px" }}
                        >
                        <RefreshCw size={12} className={rotatingClientId === key.client.id ? "animate-spin" : ""} />
                        {rotatingClientId === key.client.id ? "Rotating..." : "Rotate"}
                        </button>
                    )}
                    </div>

                    <div className="flex items-center gap-4 mt-3 pt-3 text-xs" style={{ borderTop: "1px solid var(--color-hairline-soft)", color: "var(--text-tertiary)" }}>
                    <span>Created {formatDate(key.createdAt)}</span>
                    <span>
                        {key.activeUntil
                            ? `${key.status === "active" ? "Deprecates" : "Deprecated"} ${relativeCountdown(key.activeUntil)}`
                            : "No deprecation window"}
                    </span>
                    <span>
                        {key.expiresAt
                            ? `${key.status === "expired" ? "Expired" : "Expires"} ${relativeCountdown(key.expiresAt)}`
                            : "No expiry set"}
                    </span>
                    </div>
                </div>
                ))}
            </div>
            )}
        </div>

        {rotateSuccess && (
            <Modal onClose={() => setRotateSuccess(null)}>
                <div className="flex justify-center mb-4">
                    <div
                        className="w-11 h-11 rounded-full flex items-center justify-center"
                        style={{ background: "var(--success-bg, var(--color-surface-card))", color: "var(--success)" }}
                    >
                        <ShieldCheck size={20} />
                    </div>
                </div>
                <h2 className="text-sm font-semibold text-center mb-2" style={{ color: "var(--text-primary)" }}>
                    Signing key rotated
                </h2>
                <p className="text-xs text-center mb-5" style={{ color: "var(--text-secondary)" }}>
                    {"\"" + rotateSuccess.clientName + "\""} now signs new tokens with its new key.{" "}
                    {rotateSuccess.previousKeyActiveUntil ? (
                        <>
                        Its previous key will still be accepted for verification &mdash; existing access and
                        refresh tokens already signed with it keep working &mdash; until{" "}
                        <strong style={{ color: "var(--text-primary)" }}>
                            {formatDate(rotateSuccess.previousKeyActiveUntil)}
                        </strong>{" "}
                        ({relativeCountdown(rotateSuccess.previousKeyActiveUntil)}), after which it stops
                        being valid.
                        </>
                    ) : (
                        "There was no previous key to deprecate."
                    )}
                </p>
                <button onClick={() => setRotateSuccess(null)} className="btn-primary w-full">
                    Got it
                </button>
            </Modal>
        )}
        </AuthGuard>
    );
}

"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { KeySquare, Copy, Check, RefreshCw, ShieldCheck } from "lucide-react";
import { AuthGuard } from "@/components/auth-guard";
import { Modal } from "@/components/ui/modal";
import { Page, PageHeader, Section, EmptyState, TableCard, Status, SkeletonList } from "@/components/ui/page";
import { Badge } from "@/components/ui/badge";
import { docs } from "@/lib/links";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import axios from "axios";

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
    if (status === "active") return <Status tone="lime">Active</Status>;
    if (status === "deprecated") return <Status tone="amber">Deprecated</Status>;
    if (status === "expired") return <Status tone="red">Expired</Status>;
    return <Status tone="gray">Inactive</Status>;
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
    const [rotateSuccess, setRotateSuccess] = useState<{
        clientName: string;
        previousKeyActiveUntil: string | null;
    } | null>(null);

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
        if (
            !confirm(
                `Rotate the signing key for "${clientName}"? The old key keeps working for its normal deprecation window, so this won't break existing sessions.`
            )
        ) {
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
            setRotateError(
                axios.isAxiosError(err)
                    ? (err.response?.data?.message ?? "Failed to rotate key")
                    : "Failed to rotate key"
            );
        } finally {
            setRotatingClientId(null);
        }
    };

    return (
        <AuthGuard>
            <Page>
                <PageHeader
                    title="Signing keys"
                    description="The RS256 keys that sign each OAuth client's tokens. Their public halves are published on each client's JWKS endpoint so your API can verify tokens."
                    actions={
                        <a
                            href={docs("/concepts/signing-keys")}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-secondary"
                        >
                            How rotation works ↗
                        </a>
                    }
                />

                {rotateError && <div className="error-msg mb-4">{rotateError}</div>}

                {loading ? (
                    <SkeletonList rows={2} height={56} />
                ) : keys.length === 0 ? (
                    <Section>
                        <EmptyState
                            icon={KeySquare}
                            title="No signing keys yet"
                            description="A key is created automatically the first time someone signs in through one of this application's OAuth clients."
                        />
                    </Section>
                ) : (
                    <TableCard footer="Rotating issues a new key at once. The previous key keeps verifying existing tokens until its deprecation date.">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Key ID</th>
                                    <th>Client</th>
                                    <th>Status</th>
                                    <th className="hidden md:table-cell">Created</th>
                                    <th className="hidden lg:table-cell">Lifecycle</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {keys.map((key) => (
                                    <tr key={key.kid}>
                                        <td>
                                            <button
                                                type="button"
                                                onClick={() => copy(key.kid)}
                                                title="Copy key ID"
                                                className="group inline-flex items-center gap-1.5 mono text-xs max-w-[220px]"
                                                style={{ color: "var(--color-ink)" }}
                                            >
                                                <span className="truncate">{key.kid}</span>
                                                {copied === key.kid ? (
                                                    <Check size={12} style={{ color: "var(--color-success)" }} />
                                                ) : (
                                                    <Copy
                                                        size={12}
                                                        className="opacity-40 group-hover:opacity-100"
                                                        style={{ color: "var(--color-muted)" }}
                                                    />
                                                )}
                                            </button>
                                        </td>
                                        <td>
                                            <Badge>{key.client.name}</Badge>
                                        </td>
                                        <td>{statusBadge(key.status)}</td>
                                        <td
                                            className="hidden md:table-cell text-xs"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            {formatDate(key.createdAt)}
                                        </td>
                                        <td
                                            className="hidden lg:table-cell text-xs"
                                            style={{ color: "var(--color-muted)" }}
                                        >
                                            <div>
                                                {key.activeUntil
                                                    ? `${key.status === "active" ? "Deprecates" : "Deprecated"} ${relativeCountdown(key.activeUntil)}`
                                                    : "No deprecation window"}
                                            </div>
                                            <div>
                                                {key.expiresAt
                                                    ? `${key.status === "expired" ? "Expired" : "Expires"} ${relativeCountdown(key.expiresAt)}`
                                                    : "No expiry set"}
                                            </div>
                                        </td>
                                        <td className="text-right">
                                            {key.status === "active" && (
                                                <button
                                                    type="button"
                                                    onClick={() => rotateKey(key.client.id, key.client.name)}
                                                    disabled={rotatingClientId === key.client.id}
                                                    className="btn-secondary btn-sm"
                                                >
                                                    <RefreshCw
                                                        size={13}
                                                        className={
                                                            rotatingClientId === key.client.id ? "animate-spin" : ""
                                                        }
                                                    />
                                                    {rotatingClientId === key.client.id ? "Rotating…" : "Rotate"}
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableCard>
                )}
            </Page>

            {rotateSuccess && (
                <Modal onClose={() => setRotateSuccess(null)}>
                    <div
                        className="w-11 h-11 rounded-xl flex items-center justify-center mb-4"
                        style={{
                            background: "var(--brand-soft)",
                            border: "1px solid var(--brand-border)",
                            color: "var(--accent)",
                        }}
                    >
                        <ShieldCheck size={20} />
                    </div>
                    <h2 className="text-[15px] mb-2" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                        Signing key rotated
                    </h2>
                    <p className="text-[13px] mb-6" style={{ color: "var(--color-body)", lineHeight: 1.6 }}>
                        {'"' + rotateSuccess.clientName + '"'} now signs new tokens with its new key.{" "}
                        {rotateSuccess.previousKeyActiveUntil ? (
                            <>
                                Its previous key is still accepted for verification, so existing access and refresh
                                tokens keep working, until{" "}
                                <strong style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                                    {formatDate(rotateSuccess.previousKeyActiveUntil)}
                                </strong>{" "}
                                ({relativeCountdown(rotateSuccess.previousKeyActiveUntil)}).
                            </>
                        ) : (
                            "There was no previous key to deprecate."
                        )}
                    </p>
                    <button type="button" onClick={() => setRotateSuccess(null)} className="btn-primary w-full">
                        Got it
                    </button>
                </Modal>
            )}
        </AuthGuard>
    );
}

"use client"

import { useState, useEffect, Key } from "react"
import { Key as KeyIcon, RefreshCw, Loader2, Shield, Clock } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useApi } from "@/hooks/use-api"
import { useAuth } from "@/hooks/use-auth"
import axios from "axios"

interface KeyHealth {
    status: string;
    activeKid: string;
    createdAt: string;
    algorithm: string;
}

interface JwksKey {
    kid: string;
    kty: string;
    use: string;
    alg: string;
    n?: string;
}

function timeAgo(date: string) {

    const diff = Date.now() - new Date(date).getTime();
    const hours = Math.floor(diff / 3600000);

    if (hours < 1) return "Less than 1 hour ago";
    if (hours < 24) return `${hours} hours ago`;

    const days = Math.floor(hours / 24);

    return `${days} day${days > 1 ? "s" : ""} ago`;
}

export default function keyPage() {

    const { user } = useAuth();
    const api = useApi();

    const [health, setHealth] = useState<KeyHealth | null>(null);
    const [jwks, setJwks] = useState<JwksKey[]>([]);
    const [loading, setloading] = useState(true);
    const [rotating, setRotating] = useState(false);
    const [error, setError] = useState("");
    const [confirmRotate, setConfirmRotate] = useState(false);

    const load = async () => {

        try {

            const [healthRes, jwksRes] = await Promise.all([
                api.get<KeyHealth>("/keys/health"),
                api.get<{ keys: JwksKey[] }>("/keys/.well-known/jwks.json"),
            ]);

            setHealth(healthRes.data);
            setJwks(jwksRes.data.keys);
        } catch {
            setError("Failed to load key information.");
        } finally {
            setloading(false);
        }
    };

    useEffect(() => {
        if (user) load();
    }, [user]);

    const rotateKey = async () => {

        setRotating(true);
        setError("");

        try {

            await api.post("/keys/rotate");

            setConfirmRotate(false);
            await load();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Rotation failed");
            }
        } finally {
            setRotating(false);
        }
    };

    return (
        <AuthGuard>
        <div className="flex-1 p-7 fade-up max-w-2xl">
            <div className="mb-7">
            <h1
                className="text-lg font-semibold mb-0.5"
                style={{ color: "var(--text-primary)" }}
            >
                Signing Keys
            </h1>
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                RSA key pairs used to sign JWTs. Clients verify tokens using the public JWKS endpoint.
            </p>
            </div>

            {error && <div className="error-msg mb-4">{error}</div>}

            {loading ? (
            <div
                className="h-32 rounded-xl animate-pulse"
                style={{ background: "rgba(255,255,255,0.03)" }}
            />
            ) : (
            <>
                {/* Active key */}
                <div className="card p-5 mb-4">
                <div className="flex items-center justify-between mb-4">
                    <h2
                    className="text-xs font-medium"
                    style={{ color: "var(--text-secondary)" }}
                    >
                    Active signing key
                    </h2>
                    <span className="badge badge-green">
                    <span
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ background: "var(--success)" }}
                    />
                    Active
                    </span>
                </div>

                {health && (
                    <div className="space-y-3">
                    <div
                        className="flex items-center justify-between py-2"
                        style={{ borderBottom: "1px solid var(--border)" }}
                    >
                        <div className="flex items-center gap-2">
                        <KeyIcon size={12} style={{ color: "var(--text-tertiary)" }} />
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Key ID (kid)
                        </span>
                        </div>
                        <code
                        className="mono"
                        style={{ color: "var(--text-primary)" }}
                        >
                        {health.activeKid.slice(0, 8)}...{health.activeKid.slice(-4)}
                        </code>
                    </div>
                    <div
                        className="flex items-center justify-between py-2"
                        style={{ borderBottom: "1px solid var(--border)" }}
                    >
                        <div className="flex items-center gap-2">
                        <Shield size={12} style={{ color: "var(--text-tertiary)" }} />
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Algorithm
                        </span>
                        </div>
                        <span className="badge badge-purple">{health.algorithm}</span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                        <div className="flex items-center gap-2">
                        <Clock size={12} style={{ color: "var(--text-tertiary)" }} />
                        <span className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Created
                        </span>
                        </div>
                        <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        {timeAgo(health.createdAt)}
                        </span>
                    </div>
                    </div>
                )}
                </div>

                {/* JWKS endpoint info */}
                <div className="card p-5 mb-4">
                <h2
                    className="text-xs font-medium mb-3"
                    style={{ color: "var(--text-secondary)" }}
                >
                    JWKS endpoint
                </h2>
                <div
                    className="flex items-center justify-between px-3 py-2 rounded-lg mb-2"
                    style={{ background: "rgba(255,255,255,0.03)", border: "1px solid var(--border)" }}
                >
                    <code className="mono" style={{ color: "var(--accent)" }}>
                    GET {process.env.NEXT_PUBLIC_API_URL}/keys/.well-known/jwks.json
                    </code>
                </div>
                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                    {jwks.length} public key{jwks.length !== 1 ? "s" : ""} currently exposed ·
                    Clients should cache and refresh based on the kid header in JWTs
                </p>
                </div>

                {/* Key rotation */}
                {user?.role === "ADMIN" && (
                <div
                    className="card p-5"
                    style={{ borderColor: "var(--danger-border)" }}
                >
                    <h2
                    className="text-xs font-medium mb-3"
                    style={{ color: "var(--danger)" }}
                    >
                    Key rotation
                    </h2>
                    {confirmRotate ? (
                    <div>
                        <p className="text-xs mb-3" style={{ color: "var(--text-secondary)" }}>
                        This will generate a new key pair. Existing tokens remain valid
                        until they expire since old keys are kept for verification.
                        New tokens will use the new key.
                        </p>
                        <div className="flex gap-2">
                        <button
                            onClick={rotateKey}
                            disabled={rotating}
                            className="btn-danger"
                        >
                            {rotating && <Loader2 size={12} className="animate-spin" />}
                            <RefreshCw size={12} />
                            Rotate now
                        </button>
                        <button
                            onClick={() => setConfirmRotate(false)}
                            className="btn-secondary"
                        >
                            Cancel
                        </button>
                        </div>
                    </div>
                    ) : (
                    <div className="flex items-center justify-between">
                        <div>
                        <p
                            className="text-xs font-medium mb-0.5"
                            style={{ color: "var(--text-primary)" }}
                        >
                            Rotate signing key
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                            Generate a new RSA key pair for signing tokens
                        </p>
                        </div>
                        <button
                        onClick={() => setConfirmRotate(true)}
                        className="btn-secondary flex items-center gap-1.5"
                        >
                        <RefreshCw size={12} />
                        Rotate key
                        </button>
                    </div>
                    )}
                </div>
                )}
            </>
            )}
        </div>
        </AuthGuard>
    );
}
"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, Smartphone, Monitor, Tablet, Compass, Globe, LogOut, Loader2 } from "lucide-react";

export interface SessionDetail {
    id: string;
    device: {
        browser: string;
        os: string;
        deviceType: string;
        deviceName: string;
    };
    ipAddress: string;
    lastActive: string;
    isCurrent: boolean;
    createdAt: string;
}

function getDeviceIcon(deviceType: string) {
    switch (deviceType) {
        case "mobile":
            return <Smartphone size={20} />;
        case "tablet":
            return <Tablet size={20} />;
        default:
            return <Monitor size={20} />;
    }
}

function getBrowserIcon(browser: string) {
    const name = browser.toLowerCase();
    if (name.includes("safari")) return <Compass size={13} />;
    return <Globe size={13} />;
}

function formatFull(date: string): string {
    return new Date(date).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
    });
}

export function SessionDetailModal({
    session,
    onClose,
    onRevoke,
}: {
    session: SessionDetail | null;
    onClose: () => void;
    onRevoke: (sessionId: string) => Promise<void>;
}) {
    const [confirming, setConfirming] = useState(false);
    const [revoking, setRevoking] = useState(false);

    useEffect(() => {
        setConfirming(false);
        setRevoking(false);
    }, [session]);

    useEffect(() => {
        if (!session) return;
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        document.addEventListener("keydown", handleKey);
        return () => document.removeEventListener("keydown", handleKey);
    }, [session, onClose]);

    if (!session || typeof document === "undefined") return null;

    const handleRevoke = async () => {
        setRevoking(true);
        try {
            await onRevoke(session.id);
            onClose();
        } finally {
            setRevoking(false);
        }
    };

    return createPortal(
        <div
            onClick={onClose}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 200,
                background: "rgba(17,17,17,0.4)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 16,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="glass-card"
                style={{ width: "100%", maxWidth: 420, padding: 24 }}
            >
                <div className="flex items-start justify-between mb-5">
                    <div className="flex items-center gap-3">
                        <div
                            className="w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
                            style={{ background: "var(--color-surface-card)", color: "var(--color-ink)" }}
                        >
                            {getDeviceIcon(session.device.deviceType)}
                        </div>
                        <div>
                            <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                                {session.device.deviceName}
                            </p>
                            {session.isCurrent && (
                                <span className="badge-pill badge-green" style={{ marginTop: 4 }}>
                                    Current session
                                </span>
                            )}
                        </div>
                    </div>
                    <button
                        onClick={onClose}
                        aria-label="Close"
                        className="btn-icon-circular"
                        style={{ width: 28, height: 28 }}
                    >
                        <X size={14} />
                    </button>
                </div>

                <div className="space-y-3 mb-5">
                    <DetailRow
                        label="Browser"
                        value={
                            <span className="flex items-center gap-1.5">
                                {getBrowserIcon(session.device.browser)}
                                {session.device.browser}
                            </span>
                        }
                    />
                    <DetailRow label="Operating system" value={session.device.os} />
                    <DetailRow label="IP address" value={session.ipAddress} mono />
                    <DetailRow label="Last active" value={formatFull(session.lastActive)} />
                    <DetailRow label="Signed in" value={formatFull(session.createdAt)} />
                </div>

                {session.isCurrent ? (
                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        This is the session you&apos;re using right now — use &quot;Revoke all sessions&quot; on the
                        sessions page if you need to sign it out too.
                    </p>
                ) : confirming ? (
                    <div className="space-y-2">
                        <p className="text-xs" style={{ color: "var(--color-error)" }}>
                            Sign out this device? It will need to sign in again.
                        </p>
                        <div className="flex gap-2">
                            <button
                                onClick={handleRevoke}
                                disabled={revoking}
                                className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                                style={{
                                    background: "var(--color-error-bg)",
                                    border: "1px solid #fecaca",
                                    color: "var(--color-error)",
                                }}
                            >
                                {revoking && <Loader2 size={13} className="animate-spin" />}
                                Yes, sign out device
                            </button>
                            <button
                                onClick={() => setConfirming(false)}
                                className="px-4 py-2 rounded-lg text-sm"
                                style={{ color: "var(--text-secondary)" }}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                ) : (
                    <button
                        onClick={() => setConfirming(true)}
                        className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm transition-colors"
                        style={{ border: "1px solid var(--color-hairline)", color: "var(--color-error)" }}
                    >
                        <LogOut size={14} />
                        Revoke this session
                    </button>
                )}
            </div>
        </div>,
        document.body
    );
}

function DetailRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
    return (
        <div className="flex items-center justify-between">
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                {label}
            </p>
            <p className={`text-xs${mono ? " mono" : ""}`} style={{ color: "var(--text-primary)" }}>
                {value}
            </p>
        </div>
    );
}

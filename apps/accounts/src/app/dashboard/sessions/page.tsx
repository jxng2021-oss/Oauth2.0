// apps/accounts/src/app/dashboard/sessions/page.tsx
"use client";

import { useState, useEffect } from "react";
import { useApi } from "@/hooks/use-api";
import { Laptop, Smartphone, Monitor, Tablet, Compass, Globe, LogOut } from "lucide-react";
import { AuthGuard } from "@/components/dashboard/auth-guard";

interface Session {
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
        case "mobile": return <Smartphone size={16} />;
        case "tablet": return <Tablet size={16} />;
        default: return <Monitor size={16} />;
    }
}

function getBrowserIcon(browser: string) {
    const name = browser.toLowerCase();
    // Use 'Compass' for Safari, 'Globe' for everything else
    if (name.includes("safari")) return <Compass size={14} />;
    return <Globe size={14} />;
}

function formatRelativeTime(date: string): string {
    const diff = Date.now() - new Date(date).getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes} minute${minutes > 1 ? "s" : ""} ago`;
    if (hours < 24) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
    return `${days} day${days > 1 ? "s" : ""} ago`;
}

export default function SessionsPage() {
    const api = useApi();
    const [sessions, setSessions] = useState<Session[]>([]);
    const [loading, setLoading] = useState(true);
    
    useEffect(() => {
        fetchSessions();
    }, []);
    
    const fetchSessions = async () => {
        try {
            const res = await api.get("/sessions");
            setSessions(res.data);
        } catch (error) {
            console.error("Failed to fetch sessions", error);
        } finally {
            setLoading(false);
        }
    };
    
    const revokeSession = async (sessionId: string) => {
        await api.delete(`/sessions/${sessionId}`);
        fetchSessions();
    };
    
    const revokeAllOtherSessions = async () => {
        await api.delete("/sessions/others");
        fetchSessions();
    };
    
    if (loading) {
        return <div className="p-8">Loading sessions...</div>;
    }
    
    return (
        <AuthGuard>
        <div className="p-8 max-w-3xl">
            <div className="mb-6">
                <h1 className="text-2xl font-semibold mb-2">Active sessions</h1>
                <p className="text-sm text-gray-400">
                    Manage where you're signed in across all your devices
                </p>
            </div>
            
            {sessions.length > 1 && (
                <button
                    onClick={revokeAllOtherSessions}
                    className="mb-4 text-sm text-red-400 hover:text-red-300 transition"
                >
                    Sign out all other devices
                </button>
            )}
            
            <div className="space-y-3">
                {sessions.map((session) => (
                    <div
                        key={session.id}
                        className={`p-4 rounded-xl border ${
                            session.isCurrent
                                ? "border-indigo-500/30 bg-indigo-500/5"
                                : "border-white/10 bg-white/5"
                        }`}
                    >
                        <div className="flex items-start justify-between">
                            <div className="flex items-start gap-3">
                                <div className="mt-1">
                                    {getDeviceIcon(session.device.deviceType)}
                                </div>
                                <div>
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className="font-medium">
                                            {session.device.deviceName}
                                        </span>
                                        {session.isCurrent && (
                                            <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-400">
                                                Current session
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-3 text-xs text-gray-400">
                                        <span className="flex items-center gap-1">
                                            {getBrowserIcon(session.device.browser)}
                                            {session.device.browser}
                                        </span>
                                        <span>{session.device.os}</span>
                                        <span>{session.ipAddress}</span>
                                    </div>
                                    <div className="text-xs text-gray-500 mt-1">
                                        Last active: {formatRelativeTime(session.lastActive)}
                                    </div>
                                </div>
                            </div>
                            
                            {!session.isCurrent && (
                                <button
                                    onClick={() => revokeSession(session.id)}
                                    className="p-1.5 rounded-lg hover:bg-red-500/10 text-gray-400 hover:text-red-400 transition"
                                    title="Sign out this device"
                                >
                                    <LogOut size={14} />
                                </button>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            
            {sessions.length === 0 && (
                <div className="text-center py-12 text-gray-500">
                    No active sessions found
                </div>
            )}
        </div>
        </AuthGuard>
    );
}
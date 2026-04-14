"use client"

import { useState, useEffect } from "react"
import { Search, Filter, Loader2, X, ChevronLeft, ChevronRight, User, Shield, AppWindow, Settings, Eye, KeyIcon } from "lucide-react"
import { AuthGuard } from "@/components/auth-guard"
import { useAuth } from "@/hooks/use-auth"
import { useApi } from "@/hooks/use-api"

interface AuditLog {
    id: string;
    action: string;
    status: string;
    ip: string | null;
    userAgent: string | null;
    createdAt: string;
    details: Record<string, unknown> | null;
    user: { email: string; username: string } | null;
    client: { name: string; id: string } | null;
}

const ACTION_LABELS: Record<string, string> = {
    LOGIN: "Sign in",
    FAILED_LOGIN: "Failed sign-in",
    TOKEN_ISSUED: "Token issued",
    TOKEN_REFRESHED: "Token refreshed",
    TOKEN_REVOKED: "Token revoked",
    AUTH_CODE_GENERATED: "Auth code generated",
    CONSENT_GRANTED: "Consent granted",
    CONSENT_REVOKED: "Consent revoked",
    MFA_SETUP: "MFA setup",
    MFA_ENABLED: "MFA enabled",
    MFA_DISABLED: "MFA disabled",
    MFA_VERIFIED: "MFA verified",
    MFA_FAILED: "MFA failed",
    CLIENT_REGISTERED: "Client registered",
    CLIENT_UPDATED: "Client updated",
    CLIENT_SECRET_ROTATED: "Secret rotated",
    PASSWORD_CHANGED: "Password changed",
    PASSWORD_RESET_REQUESTED: "Password reset requested",
    PASSWORD_RESET_COMPLETED: "Password reset completed",
    KEY_ROTATED: "Key rotated",
    RATE_LIMIT_EXCEEDED: "Rate limit exceeded",
    ACCOUNT_LOCKED: "Account locked",
    ACCOUNT_UNLOCKED: "Account unlocked",
};

function timeAgo(date: string) {
    const diff = Date.now() - new Date(date).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}

type SectionType = "account" | "session" | "client" | null;

export default function AuditLogsPage() {
    const { user } = useAuth();
    const api = useApi();

    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [allLogs, setAllLogs] = useState<AuditLog[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [modalSection, setModalSection] = useState<SectionType>(null);
    const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"all" | "success" | "failure">("all");
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 20;

    useEffect(() => {
        if (!user) return;

        api.get<AuditLog[]>("/audit/mine", { params: { limit: 500 } })
            .then((res) => {
                setAllLogs(res.data);
                setLogs(res.data.slice(0, 10));
            })
            .finally(() => setLoading(false));
    }, [user]);

    // Filter logs by section
    const accountLogs = allLogs.filter(log => 
        log.action === "LOGIN" || 
        log.action === "FAILED_LOGIN" ||
        log.action === "PASSWORD_CHANGED" ||
        log.action === "PASSWORD_RESET_REQUESTED" ||
        log.action === "PASSWORD_RESET_COMPLETED" ||
        log.action === "MFA_SETUP" ||
        log.action === "MFA_ENABLED" ||
        log.action === "MFA_DISABLED" ||
        log.action === "MFA_VERIFIED" ||
        log.action === "MFA_FAILED"
    );

    const sessionLogs = allLogs.filter(log =>
        log.action === "TOKEN_REFRESHED" &&
        log.client?.name === "system"
    );

    // Group client logs by client
    const clientLogsMap = new Map<string, { name: string; logs: AuditLog[] }>();
    allLogs.forEach(log => {
        if (log.client && log.client.name !== "system" && 
            (log.action === "TOKEN_ISSUED" || log.action === "CONSENT_GRANTED" || log.action === "CONSENT_REVOKED")) {
            if (!clientLogsMap.has(log.client.id)) {
                clientLogsMap.set(log.client.id, { name: log.client.name, logs: [] });
            }
            clientLogsMap.get(log.client.id)!.logs.push(log);
        }
    });

    // Get logs for modal based on section
    const getModalLogs = () => {
        if (modalSection === "account") return accountLogs;
        if (modalSection === "session") return sessionLogs;
        if (modalSection === "client" && selectedClientId) {
            return clientLogsMap.get(selectedClientId)?.logs || [];
        }
        return [];
    };

    const modalLogs = getModalLogs();
    
    const filteredModalLogs = modalLogs.filter(log => {
        const matchSearch = search === "" ||
            log.action.toLowerCase().includes(search.toLowerCase()) ||
            log.user?.email.toLowerCase().includes(search.toLowerCase()) ||
            log.client?.name.toLowerCase().includes(search.toLowerCase());
        const matchStatus = statusFilter === "all" || log.status === statusFilter;
        return matchSearch && matchStatus;
    });

    const totalPages = Math.ceil(filteredModalLogs.length / itemsPerPage);
    const paginatedLogs = filteredModalLogs.slice(
        (currentPage - 1) * itemsPerPage,
        currentPage * itemsPerPage
    );

    const openModal = (section: SectionType, clientId?: string) => {
        setModalSection(section);
        setSelectedClientId(clientId || null);
        setSearch("");
        setStatusFilter("all");
        setCurrentPage(1);
        setModalOpen(true);
    };

    const getModalTitle = () => {
        if (modalSection === "account") return "Account Security Logs";
        if (modalSection === "session") return "Session Activity Logs";
        if (modalSection === "client" && selectedClientId) {
            return `${clientLogsMap.get(selectedClientId)?.name} - Activity Logs`;
        }
        return "Audit Logs";
    };

    const getActionIcon = (action: string) => {
        if (action === "LOGIN" || action === "FAILED_LOGIN") return <User size={12} />;
        if (action.includes("MFA") || action.includes("PASSWORD")) return <Shield size={12} />;
        if (action.includes("TOKEN") || action.includes("CONSENT")) return <AppWindow size={12} />;
        return <Settings size={12} />;
    };

    // Display logs (limited to 5 per section)
    const displayAccountLogs = accountLogs.slice(0, 5);
    const displaySessionLogs = sessionLogs.slice(0, 5);

    if (loading) {
        return (
            <AuthGuard>
                <div className="flex-1 flex items-center justify-center min-h-[400px]">
                    <Loader2 size={24} className="animate-spin" style={{ color: "var(--text-tertiary)" }} />
                </div>
            </AuthGuard>
        );
    }

    return (
        <AuthGuard>
            <div className="flex-1 p-7 fade-up">
                <div className="mb-8">
                    <h1 className="text-xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Audit Logs
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        Security events and activity for your account and applications
                    </p>
                </div>

                {/* Account Security Section */}
                <div className="mb-8">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <Shield size={14} style={{ color: "var(--accent)" }} />
                            <h2 className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                Account security
                            </h2>
                            <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: "rgba(99,102,241,0.1)", color: "var(--accent)" }}>
                                {accountLogs.length}
                            </span>
                        </div>
                        {accountLogs.length > 5 && (
                            <button 
                                onClick={() => openModal("account")}
                                className="text-xs text-indigo-400 hover:text-indigo-300 transition flex items-center gap-1"
                            >
                                <Eye size={12} />
                                See all
                            </button>
                        )}
                    </div>
                    
                    {displayAccountLogs.length === 0 ? (
                        <div className="rounded-xl p-4 text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No account security events</p>
                        </div>
                    ) : (
                        <div className="space-y-1">
                            {displayAccountLogs.map((log) => (
                                <div key={log.id} className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-white/5 transition">
                                    <div className="flex items-center gap-3">
                                        <div className="w-5 h-5 rounded-full flex items-center justify-center" style={{ 
                                            background: log.status === "success" ? "rgba(52,211,153,0.1)" : "rgba(248,113,113,0.1)",
                                            color: log.status === "success" ? "#34d399" : "#f87171"
                                        }}>
                                            {getActionIcon(log.action)}
                                        </div>
                                        <div>
                                            <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                                                {ACTION_LABELS[log.action] ?? log.action}
                                            </p>
                                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                {log.ip || "Unknown IP"} • {timeAgo(log.createdAt)}
                                            </p>
                                        </div>
                                    </div>
                                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                                        log.status === "success" ? "text-green-400 bg-green-400/10" : "text-red-400 bg-red-400/10"
                                    }`}>
                                        {log.status}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Session Activity Section */}
                <div className="mb-8">
                    <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                            <KeyIcon size={14} style={{ color: "var(--accent)" }} />
                            <h2 className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                Session activity
                            </h2>
                            <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: "rgba(99,102,241,0.1)", color: "var(--accent)" }}>
                                {sessionLogs.length}
                            </span>
                        </div>
                        {sessionLogs.length > 5 && (
                            <button 
                                onClick={() => openModal("session")}
                                className="text-xs text-indigo-400 hover:text-indigo-300 transition flex items-center gap-1"
                            >
                                <Eye size={12} />
                                See all
                            </button>
                        )}
                    </div>
                    
                    {displaySessionLogs.length === 0 ? (
                        <div className="rounded-xl p-4 text-center" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>No session activity</p>
                        </div>
                    ) : (
                        <div className="space-y-1">
                            {displaySessionLogs.map((log) => (
                                <div key={log.id} className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-white/5 transition">
                                    <div className="flex items-center gap-3">
                                        <div className="w-5 h-5 rounded-full flex items-center justify-center" style={{ background: "rgba(99,102,241,0.1)", color: "var(--accent)" }}>
                                            <KeyIcon size={12} />
                                        </div>
                                        <div>
                                            <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                                                Token refreshed
                                            </p>
                                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                {log.ip || "Unknown IP"} • {timeAgo(log.createdAt)}
                                            </p>
                                        </div>
                                    </div>
                                    <span className="text-xs text-green-400 bg-green-400/10 px-2 py-0.5 rounded-full">
                                        success
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Connected Apps Sections */}
                {clientLogsMap.size > 0 && (
                    <div className="mb-8">
                        <div className="flex items-center gap-2 mb-3">
                            <AppWindow size={14} style={{ color: "var(--accent)" }} />
                            <h2 className="text-sm font-medium" style={{ color: "var(--text-primary)" }}>
                                Connected apps
                            </h2>
                        </div>
                        
                        {Array.from(clientLogsMap.entries()).map(([clientId, { name, logs: clientLogsList }]) => (
                            <div key={clientId} className="mb-4 last:mb-0">
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2">
                                        <div className="w-1.5 h-1.5 rounded-full bg-indigo-500"></div>
                                        <h3 className="text-xs font-medium uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
                                            {name}
                                        </h3>
                                        <span className="text-xs px-1.5 py-0.5 rounded-full" style={{ background: "rgba(99,102,241,0.1)", color: "var(--accent)" }}>
                                            {clientLogsList.length}
                                        </span>
                                    </div>
                                    {clientLogsList.length > 5 && (
                                        <button 
                                            onClick={() => openModal("client", clientId)}
                                            className="text-xs text-indigo-400 hover:text-indigo-300 transition flex items-center gap-1"
                                        >
                                            <Eye size={12} />
                                            See all
                                        </button>
                                    )}
                                </div>
                                <div className="space-y-1 ml-3">
                                    {clientLogsList.slice(0, 5).map((log) => (
                                        <div key={log.id} className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-white/5 transition">
                                            <div className="flex items-center gap-3">
                                                <div className="w-5 h-5 rounded-full flex items-center justify-center" style={{ 
                                                    background: log.action === "CONSENT_GRANTED" ? "rgba(52,211,153,0.1)" : "rgba(99,102,241,0.1)",
                                                    color: log.action === "CONSENT_GRANTED" ? "#34d399" : "var(--accent)"
                                                }}>
                                                    {log.action === "CONSENT_GRANTED" ? "✓" : <AppWindow size={12} />}
                                                </div>
                                                <div>
                                                    <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                                                        {log.action === "CONSENT_GRANTED" ? "User authorized app" : "Token issued"}
                                                    </p>
                                                    <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                        {log.user?.email || "Unknown user"} • {timeAgo(log.createdAt)}
                                                    </p>
                                                </div>
                                            </div>
                                            <span className="text-xs text-green-400 bg-green-400/10 px-2 py-0.5 rounded-full">
                                                {log.status}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Modal for full section logs */}
            {modalOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.8)" }}>
                    <div className="rounded-xl w-full max-w-5xl max-h-[85vh] overflow-hidden flex flex-col" style={{ background: "var(--bg-surface)", border: "1px solid var(--border)" }}>
                        {/* Modal Header */}
                        <div className="flex items-center justify-between p-4 border-b" style={{ borderColor: "var(--border)" }}>
                            <h2 className="text-lg font-semibold" style={{ color: "var(--text-primary)" }}>
                                {getModalTitle()}
                            </h2>
                            <button onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-white/5 transition">
                                <X size={18} style={{ color: "var(--text-tertiary)" }} />
                            </button>
                        </div>

                        {/* Modal Filters */}
                        <div className="flex gap-2 p-4 border-b" style={{ borderColor: "var(--border)" }}>
                            <div className="relative flex-1">
                                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-tertiary)" }} />
                                <input
                                    type="text"
                                    className="input-base pl-8"
                                    placeholder="Search events..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                />
                            </div>
                            <div className="flex gap-1">
                                {(["all", "success", "failure"] as const).map((s) => (
                                    <button
                                        key={s}
                                        onClick={() => setStatusFilter(s)}
                                        className="text-xs px-3 py-2 rounded-lg transition-colors capitalize"
                                        style={{
                                            background: statusFilter === s ? "rgba(99,102,241,0.1)" : "transparent",
                                            border: `1px solid ${statusFilter === s ? "rgba(99,102,241,0.3)" : "var(--border)"}`,
                                            color: statusFilter === s ? "var(--accent)" : "var(--text-secondary)",
                                        }}
                                    >
                                        {s}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Modal Table */}
                        <div className="flex-1 overflow-auto p-4">
                            {filteredModalLogs.length === 0 ? (
                                <div className="text-center py-12">
                                    <p className="text-sm" style={{ color: "var(--text-tertiary)" }}>No events found</p>
                                </div>
                            ) : (
                                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                    <thead className="sticky top-0" style={{ background: "var(--bg-surface)" }}>
                                        <tr style={{ borderBottom: "1px solid var(--border)" }}>
                                            {["Event", "Status", "User", "Client", "IP", "Time"].map((h) => (
                                                <th key={h} className="text-left px-3 py-2 text-xs font-medium" style={{ color: "var(--text-tertiary)" }}>
                                                    {h}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {paginatedLogs.map((log) => (
                                            <tr key={log.id} className="border-b border-white/5 hover:bg-white/5">
                                                <td className="px-3 py-2 text-xs" style={{ color: "var(--text-primary)" }}>
                                                    {ACTION_LABELS[log.action] ?? log.action}
                                                </td>
                                                <td className="px-3 py-2">
                                                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                                                        log.status === "success" ? "text-green-400 bg-green-400/10" : "text-red-400 bg-red-400/10"
                                                    }`}>
                                                        {log.status}
                                                    </span>
                                                </td>
                                                <td className="px-3 py-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                                                    {log.user?.email || "—"}
                                                </td>
                                                <td className="px-3 py-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                                                    {log.client?.name || "—"}
                                                </td>
                                                <td className="px-3 py-2 text-xs font-mono" style={{ color: "var(--text-tertiary)" }}>
                                                    {log.ip || "—"}
                                                </td>
                                                <td className="px-3 py-2 text-xs" style={{ color: "var(--text-tertiary)" }} title={new Date(log.createdAt).toLocaleString()}>
                                                    {timeAgo(log.createdAt)}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        {/* Modal Pagination */}
                        {filteredModalLogs.length > 0 && (
                            <div className="flex items-center justify-between p-4 border-t" style={{ borderColor: "var(--border)" }}>
                                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                    Showing {((currentPage - 1) * itemsPerPage) + 1} to {Math.min(currentPage * itemsPerPage, filteredModalLogs.length)} of {filteredModalLogs.length} entries
                                </p>
                                <div className="flex gap-1">
                                    <button
                                        onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                                        disabled={currentPage === 1}
                                        className="p-1.5 rounded-lg hover:bg-white/5 disabled:opacity-30 transition"
                                    >
                                        <ChevronLeft size={14} />
                                    </button>
                                    <span className="text-xs px-2 py-1.5" style={{ color: "var(--text-secondary)" }}>
                                        Page {currentPage} of {totalPages || 1}
                                    </span>
                                    <button
                                        onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                                        disabled={currentPage === totalPages || totalPages === 0}
                                        className="p-1.5 rounded-lg hover:bg-white/5 disabled:opacity-30 transition"
                                    >
                                        <ChevronRight size={14} />
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </AuthGuard>
    );
}
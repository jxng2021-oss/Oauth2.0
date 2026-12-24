"use client";

import { useEffect, useState } from "react";
import {
    LogIn,
    LogOut,
    ShieldAlert,
    ShieldCheck,
    KeyRound,
    AppWindow,
    Lock,
    Unlock,
    ScrollText,
    ChevronLeft,
    ChevronRight,
    Loader2,
} from "lucide-react";
import { AuthGuard } from "@/components/dashboard/auth-guard";
import { useAuth } from "@/hooks/use-auth";
import { useApi } from "@/hooks/use-api";
import { describeActivity, filterUserFacingActivity, type ActivityLogEntry } from "@/lib/activity-log";

const ITEMS_PER_PAGE = 10;
const FETCH_BATCH_SIZE = 100;

const ACTIVITY_ICONS: Record<string, React.ReactNode> = {
    LOGIN: <LogIn size={14} />,
    FAILED_LOGIN: <ShieldAlert size={14} />,
    PASSWORD_CHANGED: <KeyRound size={14} />,
    PASSWORD_RESET_COMPLETED: <KeyRound size={14} />,
    MFA_ENABLED: <ShieldCheck size={14} />,
    MFA_DISABLED: <ShieldAlert size={14} />,
    CONSENT_GRANTED: <AppWindow size={14} />,
    CONSENT_REVOKED: <AppWindow size={14} />,
    CONSENT_SUSPENDED: <ShieldAlert size={14} />,
    CONSENT_UNSUSPENDED: <ShieldCheck size={14} />,
    CONSENT_DELETED: <AppWindow size={14} />,
    ACCOUNT_LOCKED: <Lock size={14} />,
    ACCOUNT_UNLOCKED: <Unlock size={14} />,
    TOKEN_REUSE_DETECTED: <ShieldAlert size={14} />,
    SESSION_REVOKED: <LogOut size={14} />,
};

function formatDate(date: string): string {
    const d = new Date(date);
    return d.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

export default function ActivityLogPage() {
    const { user } = useAuth();
    const api = useApi();

    const [entries, setEntries] = useState<ActivityLogEntry[]>([]);
    const [offset, setOffset] = useState(0);
    const [hasMoreOnServer, setHasMoreOnServer] = useState(true);
    const [loading, setLoading] = useState(true);
    const [fetchingMore, setFetchingMore] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);

    const fetchNextBatch = async (nextOffset: number) => {
        const res = await api.get<ActivityLogEntry[]>("/audit/mine", {
            params: { limit: FETCH_BATCH_SIZE, offset: nextOffset },
        });

        setEntries((prev) => (nextOffset === 0 ? res.data : [...prev, ...res.data]));
        setHasMoreOnServer(res.data.length === FETCH_BATCH_SIZE);
        setOffset(nextOffset + FETCH_BATCH_SIZE);
    };

    useEffect(() => {
        if (!user) return;

        fetchNextBatch(0).finally(() => setLoading(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user]);

    const visible = filterUserFacingActivity(entries);
    const loadedPages = Math.max(1, Math.ceil(visible.length / ITEMS_PER_PAGE));
    const paginated = visible.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

    const goToPage = async (page: number) => {
        if (page < 1) return;

        // Need more data from the server to reach this page
        if (page > loadedPages && hasMoreOnServer) {
            setFetchingMore(true);
            try {
                await fetchNextBatch(offset);
            } finally {
                setFetchingMore(false);
            }
        }

        setCurrentPage(page);
    };

    const isLastPage = currentPage >= loadedPages && !hasMoreOnServer;
    const rangeStart = visible.length === 0 ? 0 : (currentPage - 1) * ITEMS_PER_PAGE + 1;
    const rangeEnd = Math.min(currentPage * ITEMS_PER_PAGE, visible.length);

    return (
        <AuthGuard>
            <div className="p-8 max-w-3xl animate-fade-up">
                <div className="mb-6">
                    <h1 className="text-2xl font-semibold mb-1" style={{ color: "var(--text-primary)" }}>
                        Activity log
                    </h1>
                    <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                        A history of important actions taken on your account.
                    </p>
                </div>

                {loading ? (
                    <div className="space-y-2">
                        {[1, 2, 3, 4].map((i) => (
                            <div
                                key={i}
                                className="h-14 rounded-xl animate-pulse"
                                style={{ background: "var(--color-hairline-soft)" }}
                            />
                        ))}
                    </div>
                ) : visible.length === 0 ? (
                    <div className="card-mockup p-8 text-center">
                        <ScrollText size={20} className="mx-auto mb-2" style={{ color: "var(--text-tertiary)" }} />
                        <p className="text-sm" style={{ color: "var(--text-tertiary)" }}>
                            No activity to show yet
                        </p>
                    </div>
                ) : (
                    <>
                        <div className="space-y-1">
                            {paginated.map((log) => (
                                <div
                                    key={log.id}
                                    className="flex items-center justify-between py-3 px-3 rounded-lg transition-colors"
                                    style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}
                                >
                                    <div className="flex items-center gap-3">
                                        <div
                                            className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                                            style={{
                                                background:
                                                    log.status === "SUCCESS"
                                                        ? "var(--color-surface-card)"
                                                        : "var(--color-error-bg)",
                                                color:
                                                    log.status === "SUCCESS"
                                                        ? "var(--color-ink)"
                                                        : "var(--color-error)",
                                            }}
                                        >
                                            {ACTIVITY_ICONS[log.action] ?? <ScrollText size={14} />}
                                        </div>
                                        <div>
                                            <p className="text-sm" style={{ color: "var(--text-primary)" }}>
                                                {describeActivity(log)}
                                            </p>
                                            {log.ip && (
                                                <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                                    {log.ip}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <span className="text-xs shrink-0" style={{ color: "var(--text-tertiary)" }}>
                                        {formatDate(log.createdAt)}
                                    </span>
                                </div>
                            ))}
                        </div>

                        <div className="flex items-center justify-between mt-4">
                            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                Showing {rangeStart} to {rangeEnd} of {visible.length}
                                {hasMoreOnServer ? "+" : ""} entries
                            </p>
                            <div className="flex items-center gap-1">
                                <button
                                    onClick={() => goToPage(currentPage - 1)}
                                    disabled={currentPage === 1 || fetchingMore}
                                    className="btn-icon-circular disabled:opacity-30"
                                    aria-label="Previous page"
                                >
                                    <ChevronLeft size={14} />
                                </button>
                                <span
                                    className="text-xs px-2 flex items-center gap-1.5"
                                    style={{ color: "var(--text-secondary)" }}
                                >
                                    {fetchingMore && <Loader2 size={11} className="animate-spin" />}
                                    Page {currentPage}
                                </span>
                                <button
                                    onClick={() => goToPage(currentPage + 1)}
                                    disabled={isLastPage || fetchingMore}
                                    className="btn-icon-circular disabled:opacity-30"
                                    aria-label="Next page"
                                >
                                    <ChevronRight size={14} />
                                </button>
                            </div>
                        </div>
                    </>
                )}
            </div>
        </AuthGuard>
    );
}

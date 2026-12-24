"use client";

import { useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { PageHeader } from "@/components/page-header";

interface EmailLogRow {
    id: string;
    action: string;
    actor: { id: string; email: string } | null;
    createdAt: string;
}

export default function EmailsPage() {
    const api = useApi();
    const [logs, setLogs] = useState<EmailLogRow[]>([]);
    const [userId, setUserId] = useState("");
    const [subject, setSubject] = useState("");
    const [message, setMessage] = useState("");
    const [sending, setSending] = useState(false);
    const [status, setStatus] = useState("");

    useEffect(() => {
        api.get("/internal-admin/emails")
            .then((res) => setLogs(res.data.logs))
            .catch(() => {});
    }, [api]);

    const send = async (e: React.FormEvent) => {
        e.preventDefault();
        setSending(true);
        setStatus("");
        try {
            await api.post("/internal-admin/emails/send", { userId, subject, message });
            setStatus("Email sent");
            setUserId("");
            setSubject("");
            setMessage("");
        } catch {
            setStatus("Failed to send email");
        } finally {
            setSending(false);
        }
    };

    return (
        <div className="p-7 fade-up max-w-2xl">
            <PageHeader
                title="Emails"
                description="Send a manual email to a user, and see recent email-triggering activity."
            />

            <div className="card p-5 mb-6">
                <h3 className="text-xs font-semibold mb-3" style={{ color: "var(--text-primary)" }}>
                    Send an email
                </h3>
                {status && (
                    <div className={status === "Email sent" ? "success-msg mb-3" : "error-msg mb-3"}>{status}</div>
                )}
                <form onSubmit={send} className="space-y-3">
                    <input
                        className="input-base"
                        placeholder="User ID"
                        value={userId}
                        onChange={(e) => setUserId(e.target.value)}
                        required
                    />
                    <input
                        className="input-base"
                        placeholder="Subject"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        required
                    />
                    <textarea
                        className="input-base"
                        placeholder="Message"
                        rows={4}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        required
                    />
                    <button type="submit" className="btn-primary" disabled={sending}>
                        {sending ? "Sending…" : "Send Email"}
                    </button>
                </form>
            </div>

            <div className="card overflow-hidden">
                <table className="w-full text-xs">
                    <thead>
                        <tr style={{ borderBottom: "1px solid var(--color-hairline)" }}>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                Activity
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                User
                            </th>
                            <th className="text-left p-3 font-medium" style={{ color: "var(--text-tertiary)" }}>
                                When
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {logs.map((l) => (
                            <tr key={l.id} style={{ borderBottom: "1px solid var(--color-hairline-soft)" }}>
                                <td className="p-3 mono" style={{ color: "var(--text-primary)" }}>
                                    {l.action}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-secondary)" }}>
                                    {l.actor?.email ?? "—"}
                                </td>
                                <td className="p-3" style={{ color: "var(--text-tertiary)" }}>
                                    {new Date(l.createdAt).toLocaleString()}
                                </td>
                            </tr>
                        ))}
                        {logs.length === 0 && (
                            <tr>
                                <td colSpan={3} className="p-6 text-center" style={{ color: "var(--text-tertiary)" }}>
                                    No recent activity.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

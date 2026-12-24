"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { X, Loader2 } from "lucide-react";
import axios from "axios";
import { useWorkspace, type WorkspaceSummary, type WorkspaceStage } from "@/context/workspace-context";

const STAGE_OPTIONS: { value: WorkspaceStage; label: string }[] = [
    { value: "dev", label: "Dev" },
    { value: "staging", label: "Staging" },
    { value: "prod", label: "Prod" },
];

export function EditWorkspaceModal({ workspace, onClose }: { workspace: WorkspaceSummary; onClose: () => void }) {
    const { updateWorkspace } = useWorkspace();

    const [name, setName] = useState(workspace.name);
    const [logoUri, setLogoUri] = useState(workspace.logoUri ?? "");
    const [stage, setStage] = useState<WorkspaceStage>(workspace.stage);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!name.trim()) {
            setError("Workspace name is required");
            return;
        }

        setLoading(true);
        setError("");

        try {
            await updateWorkspace(workspace.id, {
                name: name.trim(),
                logoUri: logoUri.trim() || undefined,
                stage,
            });
            onClose();
        } catch (err: unknown) {
            if (axios.isAxiosError(err)) {
                setError(err.response?.data?.message ?? "Failed to update workspace.");
            }
            setLoading(false);
        }
    };

    return createPortal(
        <div
            onClick={onClose}
            style={{
                position: "fixed",
                inset: 0,
                zIndex: 200,
                background: "var(--overlay)",
                backdropFilter: "blur(3px)",
                WebkitBackdropFilter: "blur(3px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                padding: 16,
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="card"
                style={{ width: "100%", maxWidth: 420, padding: 20 }}
            >
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-[15px]" style={{ color: "var(--color-ink)", fontWeight: 500 }}>
                        Edit workspace
                    </h2>
                    <button onClick={onClose} style={{ color: "var(--color-muted)" }}>
                        <X size={16} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5">
                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                            Logo
                        </label>
                        <div className="flex items-center gap-3">
                            <div
                                className="w-10 h-10 rounded-lg shrink-0 flex items-center justify-center overflow-hidden"
                                style={{
                                    background: "var(--color-surface-card)",
                                    border: "1px solid var(--color-hairline)",
                                }}
                            >
                                {logoUri.trim() ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={logoUri.trim()} alt="" className="w-full h-full object-cover" />
                                ) : (
                                    <span className="text-xs" style={{ color: "var(--color-muted)" }}>
                                        —
                                    </span>
                                )}
                            </div>
                            <input
                                type="url"
                                className="input-base flex-1"
                                placeholder="https://yourapp.com/logo.png"
                                value={logoUri}
                                onChange={(e) => setLogoUri(e.target.value)}
                            />
                        </div>
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                            Workspace name
                        </label>
                        <input
                            type="text"
                            className="input-base"
                            placeholder="Acme Inc"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            autoFocus
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium mb-1.5" style={{ color: "var(--color-body)" }}>
                            Stage
                        </label>
                        <div className="flex gap-2">
                            {STAGE_OPTIONS.map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => setStage(opt.value)}
                                    className="flex-1 text-xs font-medium py-1.5 rounded-lg transition-colors"
                                    style={{
                                        border: `1px solid ${stage === opt.value ? "var(--accent)" : "var(--color-hairline)"}`,
                                        background: stage === opt.value ? "var(--color-surface-soft)" : "transparent",
                                        color: stage === opt.value ? "var(--color-ink)" : "var(--color-body)",
                                    }}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {error && <div className="error-msg">{error}</div>}

                    <div className="flex justify-end gap-2 pt-1">
                        <button type="button" onClick={onClose} className="btn-secondary">
                            Cancel
                        </button>
                        <button type="submit" disabled={loading} className="btn-primary flex items-center gap-1.5">
                            {loading && <Loader2 size={14} className="animate-spin" />}
                            Save changes
                        </button>
                    </div>
                </form>
            </div>
        </div>,
        document.body
    );
}
